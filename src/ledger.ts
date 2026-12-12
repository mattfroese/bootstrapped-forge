import type { DB } from './db.ts';
import { logEvent } from './db.ts';

export type LedgerKind = 'income' | 'expense' | 'topup';

export function record(db: DB, kind: LedgerKind, amountCents: number, source: string, memo = '', ref = ''): number {
  if (!Number.isInteger(amountCents) || amountCents < 0) throw new Error('amount must be a non-negative integer of cents');
  const res = db.prepare('INSERT INTO ledger(kind, amount_cents, source, memo, ref) VALUES (?, ?, ?, ?, ?)')
    .run(kind, amountCents, source, memo, ref);
  logEvent(db, `ledger.${kind}`, ref || null, { amountCents, source, memo });
  return Number(res.lastInsertRowid);
}

export interface Totals { income: number; expense: number; topup: number; net: number }

export function totals(db: DB, since?: string): Totals {
  const rows = db.prepare(`SELECT kind, COALESCE(SUM(amount_cents), 0) AS s FROM ledger
    WHERE ts >= COALESCE(?, '0000') GROUP BY kind`).all(since ?? null) as { kind: LedgerKind; s: number }[];
  const t: Totals = { income: 0, expense: 0, topup: 0, net: 0 };
  for (const r of rows) t[r.kind] = r.s;
  t.net = t.income - t.expense;
  return t;
}

/** Cents of income not yet moved to the factory card, given the configured share. */
export function topupDue(db: DB, share: number): number {
  const t = totals(db);
  return Math.max(0, Math.round(t.income * share) - t.topup);
}

/** Income by source this month — what the media side is actually earning. */
export function incomeBySource(db: DB): { source: string; cents: number }[] {
  return db.prepare(`SELECT source, SUM(amount_cents) AS cents FROM ledger
    WHERE kind = 'income' AND ts >= date('now','start of month') GROUP BY source ORDER BY cents DESC`)
    .all() as { source: string; cents: number }[];
}
