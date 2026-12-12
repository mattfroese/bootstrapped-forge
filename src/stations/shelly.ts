// Shelly Gen2 / Plus / Gen3 smart plug over its local RPC API.
export interface PlugStatus { on: boolean; watts: number; tempC?: number }

export class ShellyGen2 {
  constructor(readonly host: string) {}

  private async rpc(method: string, params: Record<string, string | number | boolean>): Promise<any> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
    const res = await fetch(`http://${this.host}/rpc/${method}?${qs}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`Shelly ${method} → HTTP ${res.status}`);
    return res.json();
  }

  async status(): Promise<PlugStatus> {
    const s = await this.rpc('Switch.GetStatus', { id: 0 });
    return { on: !!s.output, watts: Number(s.apower ?? 0), tempC: s.temperature?.tC };
  }

  off() { return this.rpc('Switch.Set', { id: 0, on: false }); }

  /**
   * Turn on (or keep on) with an automatic switch-off after `seconds`. Calling this again
   * restarts the timer, so a healthy watchdog re-arming it every poll forms a dead-man switch.
   */
  armDeadman(seconds: number) { return this.rpc('Switch.Set', { id: 0, on: true, toggle_after: seconds }); }
}
