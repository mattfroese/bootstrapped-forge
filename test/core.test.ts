import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { closure, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet, type Capability } from '../src/capabilities.ts';
import { classify, submitIntent, releaseVetoed, availableBudgetCents, totalCents } from '../src/procurement.ts';
import { record, topupDue, totals } from '../src/ledger.ts';
import { screenText } from '../src/policy.ts';
import { loadConfig, type ProcurementConfig } from '../src/config.ts';

const W = { benchmark: 3, closure: 2, unlock: 1, revenue: 0.5, risk: 50 };

test('seed config is internally consistent', () => {
  const caps = loadCapabilities();
  const ids = new Set(caps.map(c => c.id));
  for (const c of caps) for (const r of c.requires) assert.ok(ids.has(r), `${c.id} requires unknown ${r}`);
  for (const b of loadBenchmarks()) for (const r of b.requires) assert.ok(ids.has(r), `benchmark ${b.id} requires unknown ${r}`);
  for (const i of loadBom()) for (const r of i.makeable_with ?? []) assert.ok(ids.has(r), `bom ${i.id} requires unknown ${r}`);
});

test('rankGoals only offers the frontier, and the A1 start ranks remote control first', () => {
  const caps = loadCapabilities();
  const ranked = rankGoals(caps, loadBenchmarks(), loadBom(), W);
  const have = verifiedSet(caps);
  for (const g of ranked) {
    const c = caps.find(x => x.id === g.id)!;
    assert.ok(c.requires.every(r => have.has(r)), `${g.id} is not on the frontier`);
  }
  assert.equal(ranked[0].id, 'remote_control');
});

test('coverage and closure rise as capabilities are verified', () => {
  const caps: Capability[] = loadCapabilities().map(c => ({ ...c, status: 'verified' as const }));
  const all = verifiedSet(caps);
  assert.equal(coverage(loadBenchmarks(), all), 1);
  const none = new Set<string>();
  assert.ok(closure(loadBom(), all) > closure(loadBom(), none));
  assert.ok(closure(loadBom(), all) < 1, 'buy-forever items keep closure below 100%');
});

const P: ProcurementConfig = {
  monthly_budget: 100, budget_start: '2026-12', rollover_cap: 300, tax_rate: 0.13,
  auto_max: 25, notify_max: 60, notify_veto_hours: 12,
  vendors: [{ id: 'digikey', name: 'DigiKey', api: true, allowlisted: true }, { id: 'amazon', name: 'Amazon', api: false, allowlisted: false }],
  categories: ['electronics', 'filament'],
};
const item = (unit_cents: number, qty = 1) => [{ desc: 'thing', qty, unit_cents }];
const BANK = 10_000;

test('totals include shipping and tax', () => {
  assert.equal(totalCents({ items: item(1000, 2), shipping_cents: 1000 }, 0.13), 3390);
});

test('procurement tiers (CAD incl. 13% tax)', () => {
  const c = (cents: number, extra: object = {}, bank = BANK) =>
    classify({ vendor: 'digikey', category: 'electronics', items: item(cents), reason: 'r', ...extra }, P, bank).tier;
  assert.equal(c(2000), 'auto');                          // 22.60
  assert.equal(c(2300), 'notify');                        // 25.99 → over auto
  assert.equal(c(2000, { shipping_cents: 1000 }), 'notify', 'shipping counts');
  assert.equal(c(5000), 'notify');                        // 56.50
  assert.equal(c(5500), 'approve');                       // 62.15
  assert.equal(c(2000, {}, 1500), 'approve', 'over the bank');
  assert.equal(classify({ vendor: 'amazon', category: 'electronics', items: item(100), reason: 'r' }, P, BANK).tier, 'approve');
  assert.equal(classify({ vendor: 'digikey', category: 'weird', items: item(100), reason: 'r' }, P, BANK).tier, 'approve');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: [{ desc: 'suppressor adapter', qty: 1, unit_cents: 100 }], reason: 'r' }, P, BANK).tier, 'never');
  assert.equal(c(100, { items: item(100, 0) }), 'never');
});

test('budget bank accrues monthly, rolls over, caps, and subtracts commitments', () => {
  const db = openDb(':memory:');
  assert.equal(availableBudgetCents(db, P, new Date(2026, 11, 15)), 10_000);   // Dec
  assert.equal(availableBudgetCents(db, P, new Date(2027, 1, 15)), 30_000);    // Feb: 3 months
  assert.equal(availableBudgetCents(db, P, new Date(2027, 5, 15)), 30_000);    // capped
  db.prepare(`INSERT INTO orders(vendor, category, items, total_cents, tier, status, created)
    VALUES ('digikey','electronics','[]', 4000, 'auto', 'approved', '2026-12-20 10:00:00')`).run();
  db.prepare(`INSERT INTO orders(vendor, category, items, total_cents, tier, status, created)
    VALUES ('digikey','electronics','[]', 9999, 'approve', 'denied', '2026-12-21 10:00:00')`).run();
  assert.equal(availableBudgetCents(db, P, new Date(2026, 11, 31)), 6_000, 'denied orders do not count');
  assert.equal(availableBudgetCents(db, P, new Date(2027, 0, 15)), 16_000);
});

test('donations add to a funded pool the rollover cap never touches', async () => {
  const { budgetBreakdown } = await import('../src/procurement.ts');
  const db = openDb(':memory:');
  db.prepare(`INSERT INTO ledger(kind, amount_cents, source, ts) VALUES ('income', 50000, 'donation', '2026-12-05 10:00:00')`).run();
  db.prepare(`INSERT INTO ledger(kind, amount_cents, source, ts) VALUES ('income', 10000, 'youtube', '2026-12-06 10:00:00')`).run();
  const shares = { donation: 1, other: 0.5 };
  // Dec: base 100 + donation 500 + half of 100 youtube = 650
  assert.deepEqual(budgetBreakdown(db, P, new Date(2026, 11, 20), shares), { base: 10_000, funded: 55_000, available: 65_000 });
  // Six months later the base is capped at 300 but the funded pool is intact
  assert.equal(budgetBreakdown(db, P, new Date(2027, 5, 20), shares).available, 85_000);
  // Spending comes out of the base first, then the funded pool
  db.prepare(`INSERT INTO orders(vendor, category, items, total_cents, tier, status, created)
    VALUES ('digikey','motors','[]', 25000, 'approve', 'placed', '2026-12-21 10:00:00')`).run();
  assert.deepEqual(budgetBreakdown(db, P, new Date(2026, 11, 31), shares), { base: 0, funded: 40_000, available: 40_000 });
});

test('loop metrics: agent acceptance, print failure rate, waits on Matt', async () => {
  const { loopMetrics } = await import('../src/metrics.ts');
  const cfg = loadConfig();
  const db = openDb(':memory:');
  const ev = (kind: string, ref: string | null, data: object | null = null, ago = '-1 hours') =>
    db.prepare(`INSERT INTO events(ts, kind, ref, data) VALUES (datetime('now', ?), ?, ?, ?)`).run(ago, kind, ref, data && JSON.stringify(data));
  ev('agent.start', 'engineer', null, '-3 hours');
  ev('agent.summary', 'engineer', { summary: 'x' }, '-2 hours');
  ev('proposal.accepted', 'engineer/a.json', { type: 'print_job' });
  ev('proposal.rejected', 'engineer/b.json', { error: 'queue full (3)' });
  ev('verify.requested', 'remote_control', { evidence: 'e' }, '-10 hours');
  ev('capability.verified', 'remote_control', null, '-4 hours');
  db.prepare(`INSERT INTO jobs(name, station, file, status, created, started, finished) VALUES
    ('a','a1','f','done', datetime('now','-5 hours'), datetime('now','-4 hours'), datetime('now','-2 hours')),
    ('b','a1','f','failed', datetime('now','-5 hours'), datetime('now','-3 hours'), datetime('now','-1 hours'))`).run();
  const m = loopMetrics(db, cfg, 7);
  assert.equal(m.agents.engineer.turns, 1);
  assert.equal(m.agents.engineer.median_turn_min, 60);
  assert.equal(m.agents.engineer.accepted, 1);
  assert.deepEqual(m.agents.engineer.rejections, ['queue full (3)']);
  assert.equal(m.printing.failure_rate, 0.5);
  assert.equal(m.waiting_on_matt.median_verify_wait_h, 6);
});

test('analyst cannot target safety files with a process change', async () => {
  const fs = await import('node:fs');
  const { p } = await import('../src/config.ts');
  const { processInbox } = await import('../src/inbox.ts');
  const cfg = loadConfig();
  const db = openDb(':memory:');
  const dir = p('workspace', 'inbox', 'analyst');
  fs.mkdirSync(dir, { recursive: true });
  const file = `${dir}/zz-test-${Date.now()}.json`;
  fs.writeFileSync(file, JSON.stringify({ type: 'process_change', target: 'config/watchdog.yaml', summary: 's', rationale: 'r', expected_effect: 'e', details_file: 'board.md' }));
  const out = await processInbox(db, cfg);
  assert.ok(out.some(l => l.includes('safety file')), out.join('\n'));
  // tidy up the processed copy so the test leaves no trace
  const done = p('workspace', 'inbox', 'processed', 'analyst');
  for (const f of fs.readdirSync(done).filter(n => n.includes('zz-test-'))) fs.rmSync(`${done}/${f}`);
});

test('shipped config: $100/month CAD, Canadian vendors allowlisted, every agent has a prompt', async () => {
  const cfg = loadConfig();
  assert.equal(cfg.procurement.monthly_budget, 100);
  assert.equal(cfg.currency, 'CAD');
  assert.ok(cfg.procurement.vendors.find(v => v.id === 'robotshop')?.allowlisted);
  const fs = await import('node:fs');
  const { p } = await import('../src/config.ts');
  for (const [name, role] of Object.entries(cfg.agents)) {
    assert.ok(fs.existsSync(p(role.prompt)), `${name} prompt missing`);
    assert.ok(role.proposals.length, `${name} has no proposals`);
  }
  assert.ok(cfg.agents.quartermaster.proposals.includes('purchase'));
  assert.ok(!cfg.agents.engineer.proposals.includes('purchase'), 'only the quartermaster buys');
  assert.ok(!cfg.agents.producer.proposals.includes('purchase'));
});

test('policy screen avoids tooling false positives', () => {
  assert.equal(screenText('heat gun and glue gun for assembly'), null);
  assert.equal(screenText('nRF24 RF receiver module'), null);
  assert.equal(screenText('print a rifle stock'), 'rifle');
});

test('orders and ledger in sqlite', () => {
  const db = openDb(':memory:');
  const r = submitIntent(db, { vendor: 'digikey', category: 'electronics', items: item(4000), reason: 'steppers' }, P);
  assert.equal(r.tier, 'notify');
  assert.equal(releaseVetoed(db, P), 0, 'veto window not passed yet');
  db.prepare(`UPDATE orders SET created = datetime('now','-13 hours') WHERE id = ?`).run(r.id);
  assert.equal(releaseVetoed(db, P), 1);

  record(db, 'income', 10_000, 'youtube');
  record(db, 'expense', 2_500, 'digikey');
  assert.equal(topupDue(db, 0.5), 5_000);
  record(db, 'topup', 3_000, 'card');
  assert.equal(topupDue(db, 0.5), 2_000);
  assert.equal(totals(db).net, 7_500);
  assert.throws(() => record(db, 'income', -5, 'x'));
});
