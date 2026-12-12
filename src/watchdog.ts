// Safety watchdog. Run it as its own process (ideally on its own small machine) and keep it
// simple: it imports no agent code, enforces hard limits, and holds the dead-man switch on the
// printer's smart plug. If this process dies, the plug switches itself off within
// plug.deadman_seconds.
import http from 'node:http';
import { env, halt, loadConfig, loadYaml, type WatchdogConfig } from './config.ts';
import { BambuA1 } from './stations/bambu-a1.ts';
import { ShellyGen2 } from './stations/shelly.ts';
import { notify, topicFrom } from './notify.ts';
import { checkPin } from './pin.ts';

const wd = loadYaml<WatchdogConfig>('config/watchdog.yaml');
const cfg = loadConfig();
const topic = topicFrom(cfg);
const st = cfg.stations.a1;

const plug = new ShellyGen2(env(wd.plug.host_env));
const a1 = new BambuA1({
  host: env(st.host_env), serial: env(st.serial_env), accessCode: env(st.access_code_env),
  sdcardUrlPrefix: st.sdcard_url_prefix, useAms: st.use_ams, bedLevelling: st.bed_levelling,
});

let powerCut = false;
let runningSince: number | null = null;
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

const lastAlert = new Map<string, number>();

async function trip(reason: string, cut: boolean): Promise<void> {
  // The same non-power condition repeats every poll; alert at most every 30 min for it.
  const seen = lastAlert.get(reason);
  if (!cut && seen && Date.now() - seen < 30 * 60_000) return;
  lastAlert.set(reason, Date.now());
  log('TRIP:', reason, cut ? '(cutting power)' : '(stopping print)');
  halt(`watchdog: ${reason}`);
  try { if (a1.status.connected) a1.stop(); } catch { /* best effort */ }
  if (cut && !powerCut) {
    powerCut = true;
    try { await plug.off(); } catch (e) { log('plug off FAILED:', (e as Error).message); }
  }
  await notify(topic, cut ? 'Bootstrapped: POWER CUT' : 'Bootstrapped: print stopped', reason, 5);
}

async function poll(): Promise<void> {
  const pinProblem = checkPin();
  if (pinProblem) return trip(pinProblem, false);   // stops new work; does not cut a healthy printer

  let plugOk = true;
  try {
    const ps = await plug.status();
    if (ps.watts > wd.plug.max_watts) return trip(`plug drawing ${ps.watts} W (limit ${wd.plug.max_watts})`, true);
    if (ps.tempC !== undefined && ps.tempC > wd.plug.max_plug_temp_c) return trip(`plug at ${ps.tempC} °C`, true);
  } catch (e) {
    plugOk = false;
    log('plug unreachable:', (e as Error).message);
  }

  const s = a1.status;
  const printing = s.gcodeState === 'RUNNING' || s.gcodeState === 'PREPARE' || s.gcodeState === 'PAUSE';
  if (printing) {
    runningSince ??= Date.now();
    const staleSec = (Date.now() - (s.updatedAt ?? 0)) / 1000;
    if (staleSec > wd.a1.stale_telemetry_seconds) return trip(`no printer telemetry for ${Math.round(staleSec)} s while printing`, true);
    if ((s.nozzleC ?? 0) > wd.a1.max_nozzle_c) return trip(`nozzle ${s.nozzleC} °C`, true);
    if ((s.bedC ?? 0) > wd.a1.max_bed_c) return trip(`bed ${s.bedC} °C`, true);
    if ((Date.now() - runningSince) / 3_600_000 > wd.a1.max_print_hours) return trip(`print running over ${wd.a1.max_print_hours} h`, false);
  } else {
    runningSince = null;
  }

  if (!plugOk) {
    // Can't enforce power limits → no new work until a human looks.
    return trip('smart plug unreachable — power cannot be cut', false);
  }
  if (!powerCut) await plug.armDeadman(wd.plug.deadman_seconds);
}

// Any sensor / Home Assistant automation can POST to /alarm to cut power immediately.
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url?.startsWith(wd.alarm_http.path)) {
    void trip(`external alarm: ${req.url}`, true);
    res.writeHead(200).end('tripped\n');
  } else {
    res.writeHead(404).end();
  }
}).listen(wd.alarm_http.port, () => log(`alarm endpoint on :${wd.alarm_http.port}${wd.alarm_http.path}`));

a1.connect().then(() => log('connected to A1'), e => log('A1 connect failed (will keep retrying):', e.message));

let busy = false;
setInterval(() => {
  if (busy) return;
  busy = true;
  poll().catch(e => log('poll error:', e.message)).finally(() => { busy = false; });
}, wd.poll_seconds * 1000);

log('watchdog running');
