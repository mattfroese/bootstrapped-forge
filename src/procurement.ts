import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import type { ProcurementConfig } from './config.ts';
import { screenText } from './policy.ts';

export type Tier = 'auto' | 'notify' | 'approve' | 'never';

export interface OrderItem { sku?: string; desc: string; qty: number; unit_cents: number; url?: string }
export interface PurchaseIntent {
  goal?: string;
  vendor: string;
  category: string;
  items: OrderItem[];
  shipping_cents?: number;   // quoted shipping (+ duties/brokerage for non-Canadian vendors)
  reason: string;
}

const itemsCents = (items: OrderItem[]) =>
  items.reduce((s, i) => s + Math.round(i.qty) * Math.round(i.unit_cents), 0);

/** What the order really costs: items + shipping, plus sales tax on both. */
export function totalCents(intent: Pick<PurchaseIntent, 'items' | 'shipping_cents'>, taxRate: number): number {
  return Math.round((itemsCents(intent.items) + Math.max(0, Math.round(intent.shipping_cents ?? 0))) * (1 + taxRate));
}

/**
 * Decide how much human involvement a purchase needs. Pure function so it can be tested.
 * availableCents = budget bank right now (see availableBudgetCents).
 */
export function classify(intent: PurchaseIntent, cfg: ProcurementConfig, availableCents: number): { tier: Tier; why: string } {
  const flagged = screenText([intent.reason, intent.category, ...intent.items.map(i => i.desc)].join(' '));
  if (flagged) return { tier: 'never', why: `policy screen: "${flagged}"` };
  if (!intent.items.length || intent.items.some(i => i.qty <= 0 || i.unit_cents < 0))
    return { tier: 'never', why: 'malformed items' };

  const totalCad = totalCents(intent, cfg.tax_rate) / 100;
  const vendor = cfg.vendors.find(v => v.id === intent.vendor);
  if (!vendor) return { tier: 'approve', why: `vendor ${intent.vendor} not in config` };
  if (!vendor.allowlisted) return { tier: 'approve', why: `vendor ${vendor.name} not allowlisted` };
  if (!cfg.categories.includes(intent.category)) return { tier: 'approve', why: `new category ${intent.category}` };
  if (totalCad > availableCents / 100) return { tier: 'approve', why: `over available budget ($${(availableCents / 100).toFixed(2)})` };
  if (totalCad <= cfg.auto_max) return { tier: 'auto', why: `≤ auto limit $${cfg.auto_max}` };
  if (totalCad <= cfg.notify_max) return { tier: 'notify', why: `≤ notify limit $${cfg.notify_max}` };
  return { tier: 'approve', why: `over notify limit $${cfg.notify_max}` };
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export interface FundingShares { donation: number; other: number }

export interface BudgetBreakdown {
  base: number;      // what's left of the $X/month allowance (capped at rollover_cap)
  funded: number;    // what's left of money added by donations + channel income (never capped)
  available: number; // base + funded
}

/**
 * Budget bank, month by month from budget_start:
 *  - the base allowance accrues monthly_budget, but the base pool never exceeds rollover_cap;
 *  - income adds to a separate funded pool (donations × donation share, other income × topup
 *    share), which never expires, so donor money is never lost to the cap;
 *  - committed orders (approved, placed, or waiting out a veto) are paid from the base pool
 *    first, then from the funded pool.
 */
export function budgetBreakdown(db: DB, cfg: ProcurementConfig, now = new Date(),
  shares: FundingShares = { donation: 1, other: 0 }): BudgetBreakdown {
  const spent = new Map(
    (db.prepare(`SELECT strftime('%Y-%m', created) AS m, SUM(total_cents) AS s FROM orders
      WHERE status IN ('approved','placed','pending_veto') GROUP BY m`).all() as { m: string; s: number }[])
      .map(r => [r.m, r.s]));
  const credits = new Map<string, number>();
  for (const r of db.prepare(`SELECT strftime('%Y-%m', ts) AS m, source, SUM(amount_cents) AS s FROM ledger
      WHERE kind = 'income' GROUP BY m, source`).all() as { m: string; source: string; s: number }[]) {
    const share = r.source === 'donation' ? shares.donation : shares.other;
    credits.set(r.m, (credits.get(r.m) ?? 0) + Math.round(r.s * share));
  }

  const [y, m] = cfg.budget_start.split('-').map(Number);
  const cursor = new Date(y, m - 1, 1);
  const end = monthKey(now);
  const monthly = Math.round(cfg.monthly_budget * 100);
  const cap = Math.round(cfg.rollover_cap * 100);
  let base = 0;
  let funded = 0;
  for (let guard = 0; guard < 600; guard++) {
    const key = monthKey(cursor);
    base = Math.min(cap, base + monthly);
    funded += credits.get(key) ?? 0;
    const spend = spent.get(key) ?? 0;
    const fromBase = Math.min(Math.max(base, 0), spend);
    base -= fromBase;
    funded -= spend - fromBase;
    if (key >= end) break;
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return { base, funded, available: base + funded };
}

export function availableBudgetCents(db: DB, cfg: ProcurementConfig, now = new Date(), shares?: FundingShares): number {
  return budgetBreakdown(db, cfg, now, shares).available;
}

/** Funding shares from the ledger config. */
export const sharesFrom = (ledger: { topup_share: number; donation_share: number }): FundingShares =>
  ({ donation: ledger.donation_share, other: ledger.topup_share });

const STATUS_FOR: Record<Tier, string> = {
  auto: 'approved', notify: 'pending_veto', approve: 'pending_approval', never: 'rejected',
};

export function submitIntent(db: DB, intent: PurchaseIntent, cfg: ProcurementConfig, shares?: FundingShares): { id: number; tier: Tier; why: string; total: number } {
  const { tier, why } = classify(intent, cfg, availableBudgetCents(db, cfg, new Date(), shares));
  const total = totalCents(intent, cfg.tax_rate);
  const res = db.prepare(`INSERT INTO orders(goal, vendor, category, items, total_cents, tier, status, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    intent.goal ?? null, intent.vendor, intent.category,
    JSON.stringify({ items: intent.items, shipping_cents: intent.shipping_cents ?? 0 }),
    total, tier, STATUS_FOR[tier], `${intent.reason} [${why}]`);
  const id = Number(res.lastInsertRowid);
  logEvent(db, 'order.submitted', String(id), { tier, why, vendor: intent.vendor, total });
  return { id, tier, why, total };
}

/** Notify-tier orders become approved once the veto window passes without a "deny". */
export function releaseVetoed(db: DB, cfg: ProcurementConfig): number {
  const res = db.prepare(`UPDATE orders SET status = 'approved', decided = datetime('now')
    WHERE status = 'pending_veto' AND created <= datetime('now', ?)`).run(`-${cfg.notify_veto_hours} hours`);
  return Number(res.changes);
}

export function decide(db: DB, id: number, approve: boolean): void {
  db.prepare(`UPDATE orders SET status = ?, decided = datetime('now')
    WHERE id = ? AND status IN ('pending_approval','pending_veto')`).run(approve ? 'approved' : 'denied', id);
  logEvent(db, approve ? 'order.approved' : 'order.denied', String(id));
}
