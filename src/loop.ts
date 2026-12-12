import fs from 'node:fs';
import { env, isHalted, loadConfig, p, type ForgeConfig } from './config.ts';
import { kvGet, kvSet, logEvent, openDb, type DB } from './db.ts';
import { BambuA1 } from './stations/bambu-a1.ts';
import { processInbox } from './inbox.ts';
import { releaseVetoed } from './procurement.ts';
import { runAgentTurn } from './agent.ts';
import { renderTimelapse, saveFrame } from './media/timelapse.ts';
import { writeDigest, buildDigest } from './digest.ts';
import { notify, topicFrom } from './notify.ts';
import { buildSite } from './site/build.ts';
import { deploySite } from './site/deploy.ts';
import { syncYoutube, youtubeConfigured } from './youtube.ts';
import { syncGithubIssues, syncYoutubeComments } from './comments.ts';

interface Job { id: number; name: string; file: string; status: string }

export function makePrinter(cfg: ForgeConfig): BambuA1 {
  const st = cfg.stations.a1;
  return new BambuA1({
    host: env(st.host_env), serial: env(st.serial_env), accessCode: env(st.access_code_env),
    sdcardUrlPrefix: st.sdcard_url_prefix, useAms: st.use_ams, bedLevelling: st.bed_levelling,
  });
}

export class Orchestrator {
  db: DB = openDb(p('state', 'forge.db'));
  cfg: ForgeConfig = loadConfig();
  a1: BambuA1 = makePrinter(this.cfg);
  private agentBusy = false;
  private log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

  async start(): Promise<void> {
    await this.a1.connect().catch(e => this.log('A1 not reachable yet:', e.message));
  }

  private running(): Job | undefined {
    return this.db.prepare(`SELECT id, name, file, status FROM jobs WHERE status = 'running' LIMIT 1`).get() as Job | undefined;
  }

  async tick(): Promise<void> {
    this.cfg = loadConfig();   // pick up human edits without a restart
    const topic = topicFrom(this.cfg);

    const released = releaseVetoed(this.db, this.cfg.procurement);
    if (released) this.log(`${released} notify-tier order(s) passed their veto window`);

    for (const r of await processInbox(this.db, this.cfg)) this.log('inbox', r);

    // ---- job runner ----
    const s = this.a1.status;
    const job = this.running();
    if (job) {
      if (s.gcodeState === 'RUNNING' || s.gcodeState === 'PREPARE') kvSet(this.db, `job_seen_running:${job.id}`, '1');
      const seen = kvGet(this.db, `job_seen_running:${job.id}`) === '1';
      if (seen && (s.gcodeState === 'FINISH' || s.gcodeState === 'FAILED')) {
        const ok = s.gcodeState === 'FINISH';
        this.db.prepare(`UPDATE jobs SET status = ?, finished = datetime('now'), result = COALESCE(result,'') || ? WHERE id = ?`)
          .run(ok ? 'done' : 'failed', ok ? '' : ` [printer error ${s.printError ?? '?'}]`, job.id);
        logEvent(this.db, ok ? 'job.done' : 'job.failed', String(job.id), { printError: s.printError });
        kvSet(this.db, 'plate_clear', '0');
        renderTimelapse(job.id, this.cfg.media.ffmpeg, this.cfg.media.fps)
          .then(f => f && this.log('timelapse', f))
          .catch(e => this.log('timelapse failed:', e.message));
        await notify(topic, `Bootstrapped: ${job.name} ${ok ? 'finished' : 'FAILED'}`,
          ok ? 'Clear the plate, then: npm run forge -- plate-clear' : `Printer error ${s.printError}. Check the camera.`, ok ? 3 : 4);
      }
    } else if (!isHalted(this.cfg) && s.connected && this.a1.isIdle()) {
      const next = this.db.prepare(`SELECT id, name, file, status FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1`).get() as Job | undefined;
      const plateOk = !this.cfg.stations.a1.require_plate_clear_ack || kvGet(this.db, 'plate_clear') === '1';
      if (next && plateOk) {
        try {
          const remote = await this.a1.upload(next.file);
          this.a1.startPrint(remote);
          kvSet(this.db, 'plate_clear', '0');
          this.db.prepare(`UPDATE jobs SET status = 'running', started = datetime('now') WHERE id = ?`).run(next.id);
          logEvent(this.db, 'job.started', String(next.id));
          this.log('started job', next.id, next.name);
        } catch (e) {
          this.db.prepare(`UPDATE jobs SET status = 'failed', result = ? WHERE id = ?`).run(`start failed: ${(e as Error).message}`, next.id);
          logEvent(this.db, 'job.failed', String(next.id), { error: (e as Error).message });
        }
      } else if (next && !plateOk && kvGet(this.db, 'plate_nag') !== next.id.toString()) {
        kvSet(this.db, 'plate_nag', String(next.id));
        await notify(topic, 'Bootstrapped: ready to print', `${next.name} is waiting. Clear the plate, then: npm run forge -- plate-clear`);
      }
    }

    // ---- agent team: one turn at a time, most overdue first (in the background so the
    // job runner keeps ticking). Serial turns mean no two agents edit workspace/ at once.
    const next = !this.agentBusy && !isHalted(this.cfg) ? this.nextAgent() : null;
    if (next) {
      this.agentBusy = true;
      kvSet(this.db, `agent_last:${next}`, String(Date.now()));
      runAgentTurn(this.db, this.cfg, this.a1.status, next)
        .then(r => this.log(`${next} turn`, r.ok ? 'ok' : 'FAILED', '\n' + r.summary))
        .catch(e => this.log(`${next} error:`, e.message))
        .finally(() => { this.agentBusy = false; });
    }

    // ---- public status page ----
    const lastSite = Number(kvGet(this.db, 'site_last') ?? 0);
    if (Date.now() - lastSite > this.cfg.site.rebuild_minutes * 60_000) {
      kvSet(this.db, 'site_last', String(Date.now()));
      try {
        const { changed } = buildSite(this.db, this.cfg);
        if (changed && this.cfg.site.repo_url) {
          const commit = await deploySite(this.cfg.site.repo_url);
          if (commit) logEvent(this.db, 'site.deployed', commit);
        }
      } catch (e) {
        this.log('site build/deploy failed:', (e as Error).message);
      }
    }

    // ---- YouTube analytics (daily, once the channel is connected) ----
    const ytDay = new Date().toISOString().slice(0, 10);
    if (kvGet(this.db, 'youtube_sync_day') !== ytDay) {
      kvSet(this.db, 'youtube_sync_day', ytDay);
      if (youtubeConfigured()) {
        syncYoutube(this.db).then(r => this.log('youtube sync', r)).catch(e => this.log('youtube sync failed:', e.message));
        syncYoutubeComments(this.db).then(n => this.log('youtube comments', n)).catch(e => this.log('youtube comments failed:', e.message));
      }
      const repo = this.cfg.site.source_url.match(/github\.com\/([\w.-]+\/[\w.-]+)/)?.[1];
      if (repo) syncGithubIssues(this.db, repo).then(n => this.log('github issues', n)).catch(e => this.log('github issues failed:', e.message));
    }

    // ---- daily digest ----
    const today = new Date().toISOString().slice(0, 10);
    if (kvGet(this.db, 'digest_day') !== today && new Date().getHours() >= 7) {
      kvSet(this.db, 'digest_day', today);
      const file = writeDigest(this.db, this.cfg);
      await notify(topic, 'Bootstrapped daily', buildDigest(this.db, this.cfg).slice(0, 3500), 2);
      this.log('digest', file);
    }
  }

  /** The agent furthest past its interval, or null if none is due. */
  nextAgent(now = Date.now()): string | null {
    const queued = (this.db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'`).get() as { n: number }).n;
    let best: string | null = null;
    let bestOverdue = 0;
    for (const [name, role] of Object.entries(this.cfg.agents)) {
      if (role.skip_when_queue_full && queued >= this.cfg.loop.max_queued_jobs) continue;
      const last = Number(kvGet(this.db, `agent_last:${name}`) ?? 0);
      const overdue = (now - last) / (role.interval_minutes * 60_000);   // ≥1 means due
      if (overdue >= 1 && overdue > bestOverdue) { best = name; bestOverdue = overdue; }
    }
    return best;
  }

  /** Capture a camera frame for the running job (time-lapse material). */
  async captureFrame(): Promise<void> {
    const job = this.running();
    if (!job || !this.a1.status.connected) return;
    try { saveFrame(job.id, await this.a1.snapshot()); }
    catch (e) { this.log('frame failed:', (e as Error).message); }
  }

  async run(): Promise<never> {
    await this.start();
    fs.mkdirSync(p('media'), { recursive: true });
    this.log('Bootstrapped forge loop running');
    let ticking = false;
    setInterval(() => {
      if (ticking) return;
      ticking = true;
      this.tick().catch(e => this.log('tick error:', e.message)).finally(() => { ticking = false; });
    }, this.cfg.loop.tick_seconds * 1000);
    setInterval(() => void this.captureFrame(), this.cfg.media.frame_interval_seconds * 1000);
    return new Promise<never>(() => {});
  }
}
