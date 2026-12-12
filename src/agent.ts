import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { p, type ForgeConfig } from './config.ts';
import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import { closure, closureCeiling, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet } from './capabilities.ts';
import { totals, topupDue, incomeBySource } from './ledger.ts';
import { budgetBreakdown, sharesFrom } from './procurement.ts';
import { pendingScripts } from './media/milestone.ts';

/** Shared state every agent sees, written to workspace/context.json before each turn. */
export function buildContext(db: DB, cfg: ForgeConfig, printer: unknown, agent: string) {
  const caps = loadCapabilities(db);
  const benchmarks = loadBenchmarks();
  const bom = loadBom();
  const have = verifiedSet(caps);
  const role = cfg.agents[agent];
  return {
    now: new Date().toISOString(),
    you: { agent, may_propose: role.proposals, inbox: `inbox/${agent}/` },
    team: Object.fromEntries(Object.entries(cfg.agents).map(([k, v]) => [k, v.proposals])),
    scores: {
      benchmark_coverage: coverage(benchmarks, have),
      closure: closure(bom, have),
      closure_ceiling: closureCeiling(bom),
    },
    next_goals: rankGoals(caps, benchmarks, bom, cfg.weights).slice(0, 5),
    capabilities: caps,
    printer,
    jobs: db.prepare(`SELECT id, name, goal, status, started, finished, result FROM jobs ORDER BY id DESC LIMIT 20`).all(),
    open_needs: db.prepare(`SELECT id, ts, ref AS agent, data FROM events WHERE kind = 'need'
      AND id NOT IN (SELECT CAST(ref AS INTEGER) FROM events WHERE kind = 'need.resolved') ORDER BY id`).all(),
    orders: db.prepare(`SELECT id, created, vendor, category, total_cents, tier, status, reason FROM orders ORDER BY id DESC LIMIT 20`).all(),
    recent_events: db.prepare(`SELECT ts, kind, ref, data FROM events ORDER BY id DESC LIMIT 40`).all(),
    money: {
      ...totals(db),
      income_this_month_by_source: incomeBySource(db),
      topup_due_cents: topupDue(db, cfg.ledger.topup_share),
      available_budget: budgetBreakdown(db, cfg.procurement, new Date(), sharesFrom(cfg.ledger)),
      donations_note: 'Donor money (ledger source "donation") is spent only on parts and tools for the robot and factory.',
      currency: cfg.currency,
    },
    procurement_limits: cfg.procurement,
    episodes_needing_scripts: pendingScripts().map(d => path.relative(p('workspace'), d)),
  };
}

/** Run one headless Claude Code turn for one agent inside workspace/. */
export async function runAgentTurn(db: DB, cfg: ForgeConfig, printer: unknown, agent: string): Promise<{ ok: boolean; summary: string }> {
  const role = cfg.agents[agent];
  if (!role) throw new Error(`unknown agent ${agent}`);
  const ws = p('workspace');
  fs.mkdirSync(path.join(ws, 'inbox', agent), { recursive: true });
  fs.writeFileSync(path.join(ws, 'context.json'), JSON.stringify(buildContext(db, cfg, printer, agent), null, 2));
  const prompt = [
    fs.readFileSync(p('prompts', 'common.md'), 'utf8'),
    fs.readFileSync(p(role.prompt), 'utf8'),
  ].join('\n\n---\n\n');

  // The prompt goes in on stdin so no shell ever parses it.
  const args = [
    '-p',
    '--output-format', 'json',
    '--max-turns', String(cfg.agent.max_turns),
    '--allowedTools', [...cfg.agent.allowed_tools, ...role.extra_tools].join(','),
    '--disallowedTools', cfg.agent.disallowed_tools.join(','),
  ];

  logEvent(db, 'agent.start', agent);
  const command = cfg.agent.command.replace(/^~(?=[\\/])/, os.homedir());
  const out = await new Promise<{ code: number | null; stdout: string; stderr: string }>(resolve => {
    // Windows .cmd shims need a shell; quote every arg (none contain double quotes).
    const needsShell = process.platform === 'win32' && !/\.exe$/i.test(command);
    const child = needsShell
      ? spawn(`"${command}"`, args.map(a => `"${a}"`), { cwd: ws, shell: true })
      : spawn(command, args, { cwd: ws });
    child.stdin.end(prompt);
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', err => { stderr += String(err); });
    const timer = setTimeout(() => child.kill(), 45 * 60_000);
    child.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });

  let summary = out.stderr.slice(-500) || 'no output';
  try { summary = String(JSON.parse(out.stdout).result ?? '').slice(0, 4000); } catch { /* keep stderr */ }
  const ok = out.code === 0;
  logEvent(db, ok ? 'agent.summary' : 'agent.failed', agent, { summary });
  return { ok, summary };
}
