import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const p = (...parts: string[]) => path.join(ROOT, ...parts);

if (fs.existsSync(p('.env'))) process.loadEnvFile(p('.env'));

export function loadYaml<T>(rel: string): T {
  return YAML.parse(fs.readFileSync(p(rel), 'utf8')) as T;
}

export function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var ${name} (see .env.example)`);
  return v;
}

export interface Vendor { id: string; name: string; country?: string; api: boolean; allowlisted: boolean }

export interface ProcurementConfig {
  monthly_budget: number;
  budget_start: string;    // "YYYY-MM"
  rollover_cap: number;
  tax_rate: number;
  auto_max: number;
  notify_max: number;
  notify_veto_hours: number;
  vendors: Vendor[];
  categories: string[];
}

export type ProposalType = 'print_job' | 'purchase' | 'verify_request' | 'need' | 'publish_request' | 'process_change' | 'question' | 'lesson';

export interface AgentRole {
  prompt: string;
  interval_minutes: number;
  proposals: ProposalType[];
  extra_tools: string[];
  skip_when_queue_full?: boolean;
}

export interface Weights { benchmark: number; closure: number; unlock: number; revenue: number; risk: number }

export interface A1StationConfig {
  type: 'bambu-a1';
  host_env: string;
  serial_env: string;
  access_code_env: string;
  sdcard_url_prefix: string;
  require_plate_clear_ack: boolean;
  use_ams: boolean;
  bed_levelling: boolean;
}

export interface ForgeConfig {
  currency: string;
  halt: boolean;
  loop: { tick_seconds: number; max_queued_jobs: number };
  agent: { command: string; max_turns: number; allowed_tools: string[]; disallowed_tools: string[] };
  agents: Record<string, AgentRole>;
  stations: { a1: A1StationConfig };
  slicer: { exe: string; machine_profile: string; process_profile: string; filament_profile: string };
  procurement: ProcurementConfig;
  ledger: { topup_share: number; donation_share: number };
  media: { frame_interval_seconds: number; ffmpeg: string; fps: number };
  notify: { ntfy_topic_env: string };
  site: { start_date: string; youtube_url: string; donate_url: string; source_url: string; contact_email: string; rebuild_minutes: number; repo_url: string; public_url: string };
  weights: Weights;
}

export interface WatchdogConfig {
  poll_seconds: number;
  a1: { max_nozzle_c: number; max_bed_c: number; stale_telemetry_seconds: number; max_print_hours: number };
  plug: { type: 'shelly-gen2'; host_env: string; max_watts: number; max_plug_temp_c: number; deadman_seconds: number };
  alarm_http: { port: number; path: string };
}

export const loadConfig = () => loadYaml<ForgeConfig>('config/forge.yaml');

export const STATE_DIR = p('state');
export const HALT_FILE = p('state', 'HALT');
fs.mkdirSync(STATE_DIR, { recursive: true });

export function isHalted(cfg: ForgeConfig): boolean {
  return cfg.halt || fs.existsSync(HALT_FILE);
}

export function halt(reason: string): void {
  fs.writeFileSync(HALT_FILE, `${new Date().toISOString()} ${reason}\n`, { flag: 'a' });
}
