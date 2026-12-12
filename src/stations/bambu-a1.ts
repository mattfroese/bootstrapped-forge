// Bambu Lab A1 over the local network. Requires LAN-only mode with Developer Mode enabled
// (printer screen → Settings → Network). Protocol details follow the community-documented
// LAN API used by ha-bambulab / OpenBambuAPI:
//   MQTT  mqtts://<ip>:8883  user "bblp", password = LAN access code
//         subscribe device/<serial>/report, publish device/<serial>/request
//   FTPS  implicit TLS on :990, same credentials, root = SD card
//   Camera (A1/P1) raw TLS on :6000, 80-byte auth packet, then [16-byte header + JPEG] frames
import mqtt, { type MqttClient } from 'mqtt';
import tls from 'node:tls';
import path from 'node:path';
import { Client as FtpClient } from 'basic-ftp';

export interface A1Options {
  host: string;
  serial: string;
  accessCode: string;
  sdcardUrlPrefix: string;
  useAms: boolean;
  bedLevelling: boolean;
}

export interface A1Status {
  connected: boolean;
  gcodeState?: string;      // IDLE | PREPARE | RUNNING | PAUSE | FINISH | FAILED
  percent?: number;
  remainingMin?: number;
  nozzleC?: number;
  bedC?: number;
  layer?: number;
  totalLayers?: number;
  printError?: number;
  hms?: unknown[];
  subtask?: string;
  updatedAt?: number;       // ms epoch of last report
}

const FIELD_MAP: Record<string, keyof A1Status> = {
  gcode_state: 'gcodeState', mc_percent: 'percent', mc_remaining_time: 'remainingMin',
  nozzle_temper: 'nozzleC', bed_temper: 'bedC', layer_num: 'layer', total_layer_num: 'totalLayers',
  print_error: 'printError', hms: 'hms', subtask_name: 'subtask',
};

export class BambuA1 {
  status: A1Status = { connected: false };
  private client?: MqttClient;
  private seq = 0;

  constructor(readonly opts: A1Options) {}

  connect(timeoutMs = 15000): Promise<void> {
    const { host, serial, accessCode } = this.opts;
    return new Promise((resolve, reject) => {
      const c = mqtt.connect(`mqtts://${host}:8883`, {
        username: 'bblp', password: accessCode,
        rejectUnauthorized: false,          // printer uses a self-signed certificate
        reconnectPeriod: 5000, connectTimeout: 10000,
      });
      this.client = c;
      const timer = setTimeout(() => reject(new Error(`A1 at ${host}: MQTT connect timed out`)), timeoutMs);
      c.on('connect', () => {
        clearTimeout(timer);
        this.status.connected = true;
        c.subscribe(`device/${serial}/report`);
        this.publish({ pushing: { command: 'pushall' } });   // ask for a full state dump
        resolve();
      });
      c.on('close', () => { this.status.connected = false; });
      c.on('error', err => { clearTimeout(timer); reject(err); });
      c.on('message', (_topic, buf) => {
        try {
          const msg = JSON.parse(buf.toString());
          if (msg.print) this.merge(msg.print);
        } catch { /* ignore non-JSON */ }
      });
    });
  }

  /** A1 sends partial reports; merge them into the running status. */
  private merge(p: Record<string, unknown>): void {
    for (const [k, field] of Object.entries(FIELD_MAP)) {
      if (p[k] !== undefined) (this.status as unknown as Record<string, unknown>)[field] = p[k];
    }
    this.status.updatedAt = Date.now();
  }

  private publish(payload: Record<string, Record<string, unknown>>): void {
    if (!this.client) throw new Error('A1 not connected');
    for (const v of Object.values(payload)) v.sequence_id = String(++this.seq);
    this.client.publish(`device/${this.opts.serial}/request`, JSON.stringify(payload));
  }

  isIdle(): boolean {
    return ['IDLE', 'FINISH', 'FAILED'].includes(this.status.gcodeState ?? '');
  }

  pause() { this.publish({ print: { command: 'pause' } }); }
  resume() { this.publish({ print: { command: 'resume' } }); }
  stop() { this.publish({ print: { command: 'stop' } }); }

  /** Upload a sliced .3mf to the printer's SD card. */
  async upload(localFile: string, remoteName = path.basename(localFile)): Promise<string> {
    const ftp = new FtpClient(30000);
    try {
      await ftp.access({
        host: this.opts.host, port: 990, user: 'bblp', password: this.opts.accessCode,
        secure: 'implicit', secureOptions: { rejectUnauthorized: false },
      });
      await ftp.uploadFrom(localFile, `/${remoteName}`);
      return remoteName;
    } finally {
      ftp.close();
    }
  }

  /** Start printing plate 1 of an uploaded .3mf. */
  startPrint(remoteName: string, plate = 1): void {
    this.publish({
      print: {
        command: 'project_file',
        param: `Metadata/plate_${plate}.gcode`,
        url: `${this.opts.sdcardUrlPrefix}${remoteName}`,
        subtask_name: remoteName.replace(/\.gcode\.3mf$|\.3mf$/, ''),
        project_id: '0', profile_id: '0', task_id: '0', subtask_id: '0', md5: '',
        timelapse: false, bed_type: 'auto', bed_levelling: this.opts.bedLevelling,
        flow_cali: false, vibration_cali: false, layer_inspect: false,
        use_ams: this.opts.useAms, ams_mapping: [0],
      },
    });
  }

  snapshot(timeoutMs = 10000): Promise<Buffer> {
    return grabFrame(this.opts.host, this.opts.accessCode, timeoutMs);
  }

  close(): void { this.client?.end(true); }
}

/** One JPEG from the A1's built-in camera (port 6000 protocol). */
export function grabFrame(host: string, accessCode: string, timeoutMs = 10000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const sock = tls.connect({ host, port: 6000, rejectUnauthorized: false }, () => {
      const auth = Buffer.alloc(80);
      auth.writeUInt32LE(0x40, 0);
      auth.writeUInt32LE(0x3000, 4);
      auth.write('bblp', 16, 'ascii');
      auth.write(accessCode, 48, 'ascii');
      sock.write(auth);
    });
    const finish = (err: Error | null, jpg?: Buffer) => {
      clearTimeout(timer);
      sock.destroy();
      err ? reject(err) : resolve(jpg!);
    };
    const timer = setTimeout(() => finish(new Error('camera frame timed out')), timeoutMs);
    sock.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (buf.length < 16) return;
      const size = buf.readUInt32LE(0);
      if (size <= 0 || size > 5_000_000) return finish(new Error(`bad frame size ${size}`));
      if (buf.length < 16 + size) return;
      const jpg = buf.subarray(16, 16 + size);
      if (jpg[0] !== 0xff || jpg[1] !== 0xd8) return finish(new Error('frame is not a JPEG'));
      finish(null, Buffer.from(jpg));
    });
    sock.on('error', err => finish(err));
  });
}
