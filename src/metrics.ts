// Loop health metrics: how fast is the loop moving toward the goal, and where does time go?
// Pure reads from the database, so the analyst agent and `forge metrics` see the same numbers.
import type { DB } from './db.ts';
import type { ForgeConfig } from './config.ts';
import { loadCapabilities } from './capabilities.ts';

const hoursBetween = (a: string, b: string) => (Date.parse(b + 'Z') - Date.parse(a + 'Z')) / 3_600_000;
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const round = (x: number | null, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

export function loopMetrics(db: DB, cfg: ForgeConfig, windowDays = 30) {
  const since = `datetime('now','-${Math.max(1, Math.floor(windowDays))} days')`;
  const caps = loadCapabilities(db);

  // ---- progress velocity ----
  const verified = db.prepare(`SELECT id, updated FROM capability_state WHERE status = 'verified' ORDER BY updated`).all() as { id: string; updated: string }[];
  const startedAt = `${cfg.site.start_date} 00:00:00`;
  const daysRunning = Math.max(1, hoursBetween(startedAt, new Date().toISOString().replace('T', ' ').slice(0, 19)) / 24);
  const remaining = caps.filter(c => c.status !== 'verified').length;
  const verifiedTotal = caps.length - remaining;           // includes steps verified in config at the start
  const stepsPerWeek = (verified.length / daysRunning) * 7; // pace counts only steps earned by the loop

  // ---- printing ----
  const jobs = db.prepare(`SELECT status, created, started, finished FROM jobs WHERE created >= ${since}`).all() as
    { status: string; created: string; started: string | null; finished: string | null }[];
  const finished = jobs.filter(j => j.status === 'done' || j.status === 'failed');
  const failRate = finished.length ? finished.filter(j => j.status === 'failed').length / finished.length : null;
  const queueWaitH = median(jobs.filter(j => j.started).map(j => hoursBetween(j.created, j.started!)));
  const printH = median(finished.filter(j => j.started && j.finished).map(j => hoursBetween(j.started!, j.finished!)));

  // ---- agents: turns, failures, duration, proposal acceptance ----
  const ev = db.prepare(`SELECT id, ts, kind, ref, data FROM events WHERE ts >= ${since} ORDER BY id`).all() as
    { id: number; ts: string; kind: string; ref: string | null; data: string | null }[];
  const agents: Record<string, { turns: number; failed: number; median_turn_min: number | null; accepted: number; rejected: number; rejections: string[] }> = {};
  const open = new Map<string, string>();
  const durations = new Map<string, number[]>();
  for (const name of Object.keys(cfg.agents)) agents[name] = { turns: 0, failed: 0, median_turn_min: null, accepted: 0, rejected: 0, rejections: [] };
  for (const e of ev) {
    const who = e.ref?.split('/')[0] ?? '';
    if (e.kind === 'agent.start' && e.ref) open.set(e.ref, e.ts);
    if ((e.kind === 'agent.summary' || e.kind === 'agent.failed') && e.ref && agents[e.ref]) {
      agents[e.ref].turns++;
      if (e.kind === 'agent.failed') agents[e.ref].failed++;
      const st = open.get(e.ref);
      if (st) durations.set(e.ref, [...(durations.get(e.ref) ?? []), hoursBetween(st, e.ts) * 60]);
    }
    if (e.kind === 'proposal.accepted' && agents[who]) agents[who].accepted++;
    if (e.kind === 'proposal.rejected' && agents[who]) {
      agents[who].rejected++;
      if (agents[who].rejections.length < 5) agents[who].rejections.push(JSON.parse(e.data ?? '{}').error ?? '?');
    }
  }
  for (const [name, d] of durations) if (agents[name]) agents[name].median_turn_min = round(median(d));

  // ---- waiting on Matt (the usual bottleneck) ----
  const firstTs = (kind: string, ref: string, after: string) =>
    (db.prepare(`SELECT ts FROM events WHERE kind = ? AND ref = ? AND ts >= ? ORDER BY id LIMIT 1`).get(kind, ref, after) as { ts: string } | undefined)?.ts;
  const verifyWaits = ev.filter(e => e.kind === 'verify.requested' && e.ref).map(e => {
    const done = firstTs('capability.verified', e.ref!, e.ts);
    return done ? hoursBetween(e.ts, done) : null;
  });
  const nowUtc = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const pendingOrders = db.prepare(`SELECT id, created FROM orders WHERE status = 'pending_approval'`).all() as { id: number; created: string }[];
  const decided = db.prepare(`SELECT created, decided FROM orders WHERE decided IS NOT NULL AND tier = 'approve' AND created >= ${since}`).all() as { created: string; decided: string }[];
  const openNeeds = db.prepare(`SELECT id, ts FROM events WHERE kind = 'need'
    AND id NOT IN (SELECT CAST(ref AS INTEGER) FROM events WHERE kind = 'need.resolved')`).all() as { id: number; ts: string }[];
  const plateWaits = db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'`).get() as { n: number };

  // ---- money per step ----
  const spent = (db.prepare(`SELECT COALESCE(SUM(amount_cents),0) AS s FROM ledger WHERE kind = 'expense'`).get() as { s: number }).s;

  return {
    window_days: windowDays,
    progress: {
      days_running: round(daysRunning),
      steps_verified: verifiedTotal,
      steps_verified_by_loop: verified.length,
      steps_remaining: remaining,
      steps_per_week: round(stepsPerWeek, 2),
      weeks_to_finish_at_current_pace: stepsPerWeek > 0 ? round(remaining / stepsPerWeek) : null,
      last_verified: verified.at(-1) ?? null,
    },
    printing: {
      jobs: jobs.length,
      finished: finished.length,
      failure_rate: round(failRate, 2),
      median_queue_wait_h: round(queueWaitH),
      median_print_h: round(printH),
      queued_now: plateWaits.n,
    },
    agents,
    waiting_on_matt: {
      median_verify_wait_h: round(median(verifyWaits.filter((x): x is number => x != null))),
      verify_requests_unanswered: verifyWaits.filter(x => x == null).length,
      orders_awaiting_approval: pendingOrders.length,
      oldest_order_wait_h: pendingOrders.length ? round(Math.max(...pendingOrders.map(o => hoursBetween(o.created, nowUtc)))) : null,
      median_approval_h: round(median(decided.map(o => hoursBetween(o.created, o.decided)))),
      questions_asked: ev.filter(e => e.kind === 'question').length,
    },
    supply: {
      open_needs: openNeeds.length,
      oldest_need_h: openNeeds.length ? round(Math.max(...openNeeds.map(n => hoursBetween(n.ts, nowUtc)))) : null,
    },
    money: {
      spent_cents: spent,
      spent_per_verified_step_cents: verified.length ? Math.round(spent / verified.length) : null,
    },
  };
}
