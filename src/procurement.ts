import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import type { ProcurementConfig } from './config.ts';
import { screenText } from './policy.ts';

export type Tier = 'auto' | 'notify' | 'approve' | 'never';

export interface OrderItem { sku?: string; desc: string; qty: number; unit_cents: number; url?: string }
export interface PurchaseIntent { goal?: string; vendor: string; category: string; items: OrderItem[]; reason: string }

export const totalCents = (items: OrderItem[]) =>
  items.reduce((s, i) => s + Math.round(i.qty) * Math.round(i.unit_cents), 0);

/**
 * Decide how much human involvement a purchase needs. Pure function so it can be tested.
 * monthSpentCents = already approved/placed this calendar month.
 */
export function classify(intent: PurchaseIntent, cfg: ProcurementConfig, monthSpentCents: number): { tier: Tier; why: string } {
  const flagged = screenText([intent.reason, intent.category, ...intent.items.map(i => i.desc)].join(' '));
  if (flagged) return { tier: 'never', why: `policy screen: "${flagged}"` };
  if (!intent.items.length || intent.items.some(i => i.qty <= 0 || i.unit_cents < 0))
    return { tier: 'never', why: 'malformed items' };

  const total = totalCents(intent.items) / 100;
  const vendor = cfg.vendors.find(v => v.id === intent.vendor);
  if (!vendor) return { tier: 'approve', why: `vendor ${intent.vendor} not in config` };
  if (!vendor.allowlisted) return { tier: 'approve', why: `vendor ${vendor.name} not allowlisted` };
  if (!cfg.categories.includes(intent.category)) return { tier: 'approve', why: `new category ${intent.category}` };
  if (monthSpentCents / 100 + total > cfg.monthly_budget) return { tier: 'approve', why: 'over monthly budget' };
  if (total <= cfg.auto_max) return { tier: 'auto', why: `≤ auto limit ${cfg.auto_max}` };
  if (total <= cfg.notify_max) return { tier: 'notify', why: `≤ notify limit ${cfg.notify_max}` };
  return { tier: 'approve', why: `over notify limit ${cfg.notify_max}` };
}

export function monthSpentCents(db: DB): number {
  const row = db.prepare(`SELECT COALESCE(SUM(total_cents), 0) AS s FROM orders
    WHERE status IN ('approved','placed','pending_veto') AND created >= date('now','start of month')`).get() as { s: number };
  return row.s;
}

const STATUS_FOR: Record<Tier, string> = {
  auto: 'approved', notify: 'pending_veto', approve: 'pending_approval', never: 'rejected',
};

export function submitIntent(db: DB, intent: PurchaseIntent, cfg: ProcurementConfig): { id: number; tier: Tier; why: string } {
  const { tier, why } = classify(intent, cfg, monthSpentCents(db));
  const res = db.prepare(`INSERT INTO orders(goal, vendor, category, items, total_cents, tier, status, reason)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    intent.goal ?? null, intent.vendor, intent.category, JSON.stringify(intent.items),
    totalCents(intent.items), tier, STATUS_FOR[tier], `${intent.reason} [${why}]`);
  const id = Number(res.lastInsertRowid);
  logEvent(db, 'order.submitted', String(id), { tier, why, vendor: intent.vendor, total: totalCents(intent.items) });
  return { id, tier, why };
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
