import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { p, type ForgeConfig } from './config.ts';
import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import { closure, closureCeiling, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet } from './capabilities.ts';
import { totals, topupDue } from './ledger.ts';
import { pendingScripts } from './media/milestone.ts';

/** Everything the agent needs for one turn, written to workspace/context.json. */
export function buildContext(db: DB, cfg: ForgeConfig, printer: unknown) {
  const caps = loadCapabilities(db);
  const benchmarks = loadBenchmarks();
  const bom = loadBom();
  const have = verifiedSet(caps);
  return {
    now: new Date().toISOString(),
    scores: {
      benchmark_coverage: coverage(benchmarks, have),
      closure: closure(bom, have),
      closure_ceiling: closureCeiling(bom),
    },
    next_goals: rankGoals(caps, benchmarks, bom, cfg.weights).slice(0, 5),
    capabilities: caps,
    printer,
    jobs: db.prepare(`SELECT id, name, goal, status, started, finished, result FROM jobs ORDER BY id DESC LIMIT 20`).all(),
    orders: db.prepare(`SELECT id, vendor, category, total_cents, tier, status, reason FROM orders ORDER BY id DESC LIMIT 20`).all(),
    recent_events: db.prepare(`SELECT ts, kind, ref, data FROM events ORDER BY id DESC LIMIT 40`).all(),
    money: { ...totals(db), topup_due_cents: topupDue(db, cfg.ledger.topup_share), currency: cfg.currency },
    procurement_limits: cfg.procurement,
    episodes_needing_scripts: pendingScripts().map(d => path.relative(p('workspace'), d)),
  };
}

/** Run one headless Claude Code turn inside workspace/. It may only write files there. */
export async function runAgentTurn(db: DB, cfg: ForgeConfig, printer: unknown): Promise<{ ok: boolean; summary: string }> {
  const ws = p('workspace');
  fs.writeFileSync(path.join(ws, 'context.json'), JSON.stringify(buildContext(db, cfg, printer), null, 2));
  const prompt = fs.readFileSync(p('prompts', 'agent.md'), 'utf8');

  // The prompt goes in on stdin so no shell ever parses it.
  const args = [
    '-p',
    '--output-format', 'json',
    '--max-turns', String(cfg.agent.max_turns),
    '--allowedTools', cfg.agent.allowed_tools.join(','),
    '--disallowedTools', cfg.agent.disallowed_tools.join(','),
  ];

  logEvent(db, 'agent.start');
  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>(resolve => {
    // Windows .cmd shims need a shell; quote every arg (none contain double quotes).
    const needsShell = process.platform === 'win32' && !/\.exe$/i.test(cfg.agent.command);
    const child = needsShell
      ? spawn(`"${cfg.agent.command}"`, args.map(a => `"${a}"`), { cwd: ws, shell: true })
      : spawn(cfg.agent.command, args, { cwd: ws });
    child.stdin.end(prompt);
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    const timer = setTimeout(() => child.kill(), 45 * 60_000);
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });

  let summary = out.stderr.slice(-500) || 'no output';
  try { summary = String(JSON.parse(out.stdout).result ?? '').slice(0, 4000); } catch { /* keep stderr */ }
  const ok = out.code === 0;
  logEvent(db, ok ? 'agent.summary' : 'agent.failed', null, { summary });
  return { ok, summary };
}
