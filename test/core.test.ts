import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.ts';
import { closure, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet, type Capability } from '../src/capabilities.ts';
import { classify, submitIntent, releaseVetoed } from '../src/procurement.ts';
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
  monthly_budget: 300, auto_max: 30, notify_max: 100, notify_veto_hours: 12,
  vendors: [{ id: 'digikey', name: 'DigiKey', api: true, allowlisted: true }, { id: 'amazon', name: 'Amazon', api: false, allowlisted: false }],
  categories: ['electronics', 'filament'],
};
const item = (unit_cents: number, qty = 1) => [{ desc: 'thing', qty, unit_cents }];

test('procurement tiers', () => {
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(2000), reason: 'r' }, P, 0).tier, 'auto');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(5000), reason: 'r' }, P, 0).tier, 'notify');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(15000), reason: 'r' }, P, 0).tier, 'approve');
  assert.equal(classify({ vendor: 'amazon', category: 'electronics', items: item(100), reason: 'r' }, P, 0).tier, 'approve');
  assert.equal(classify({ vendor: 'digikey', category: 'weird', items: item(100), reason: 'r' }, P, 0).tier, 'approve');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(2000), reason: 'r' }, P, 29_000).tier, 'approve', 'budget');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: [{ desc: 'suppressor adapter', qty: 1, unit_cents: 100 }], reason: 'r' }, P, 0).tier, 'never');
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(100, 0), reason: 'r' }, P, 0).tier, 'never');
});

test('shipped config approves everything by hand until a budget is set', () => {
  const cfg = loadConfig();
  assert.equal(classify({ vendor: 'digikey', category: 'electronics', items: item(1), reason: 'r' }, cfg.procurement, 0).tier, 'approve');
});

test('policy screen avoids tooling false positives', () => {
  assert.equal(screenText('heat gun and glue gun for assembly'), null);
  assert.equal(screenText('nRF24 RF receiver module'), null);
  assert.equal(screenText('print a rifle stock'), 'rifle');
});

test('orders and ledger in sqlite', () => {
  const db = openDb(':memory:');
  const r = submitIntent(db, { vendor: 'digikey', category: 'electronics', items: item(5000), reason: 'steppers' }, P);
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
