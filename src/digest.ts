import fs from 'node:fs';
import { p, type ForgeConfig } from './config.ts';
import type { DB } from './db.ts';
import { closure, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet } from './capabilities.ts';
import { incomeBySource, totals, topupDue } from './ledger.ts';

const $ = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export function buildDigest(db: DB, cfg: ForgeConfig): string {
  const caps = loadCapabilities(db);
  const have = verifiedSet(caps);
  const goals = rankGoals(caps, loadBenchmarks(), loadBom(), cfg.weights).slice(0, 3);
  const jobs = db.prepare(`SELECT id, name, status FROM jobs WHERE created >= datetime('now','-1 day') ORDER BY id`).all() as { id: number; name: string; status: string }[];
  const pending = db.prepare(`SELECT id, vendor, total_cents, status FROM orders WHERE status IN ('pending_approval','pending_veto')`).all() as { id: number; vendor: string; total_cents: number; status: string }[];
  const questions = db.prepare(`SELECT data FROM events WHERE kind IN ('question','verify.requested') AND ts >= datetime('now','-1 day')`).all() as { data: string }[];
  const m = totals(db);
  const month = totals(db, new Date().toISOString().slice(0, 8) + '01');

  return [
    `# Bootstrapped daily — ${new Date().toISOString().slice(0, 10)}`,
    '',
    `**Benchmark coverage** ${pct(coverage(loadBenchmarks(), have))} · **Closure** ${pct(closure(loadBom(), have))} · **Verified** ${have.size}/${caps.length} capabilities`,
    '',
    '## Last 24 h jobs',
    jobs.length ? jobs.map(j => `- #${j.id} ${j.name}: ${j.status}`).join('\n') : '- none',
    '',
    '## Needs you',
    ...(pending.length ? pending.map(o => `- order #${o.id} ${o.vendor} ${$(o.total_cents)} (${o.status === 'pending_veto' ? 'goes through unless you deny' : 'needs approval'})`) : []),
    ...questions.map(q => `- ${JSON.parse(q.data).text ?? JSON.parse(q.data).evidence}`),
    ...(!pending.length && !questions.length ? ['- nothing'] : []),
    '',
    '## Money',
    `- This month: earned ${$(month.income)}, spent ${$(month.expense)}`,
    `- All time: earned ${$(m.income)}, spent ${$(m.expense)}, net ${$(m.net)}`,
    `- Top-up due to factory card: ${$(topupDue(db, cfg.ledger.topup_share))}`,
    ...incomeBySource(db).map(s => `  - ${s.source}: ${$(s.cents)}`),
    '',
    '## Next goals',
    ...goals.map((g, i) => `${i + 1}. **${g.name}** (score ${g.score.toFixed(2)}, ~$${g.cost.toFixed(0)} incl. risk)`),
  ].join('\n');
}

export function writeDigest(db: DB, cfg: ForgeConfig): string {
  fs.mkdirSync(p('reports'), { recursive: true });
  const file = p('reports', `${new Date().toISOString().slice(0, 10)}.md`);
  fs.writeFileSync(file, buildDigest(db, cfg));
  return file;
}
