// How the project is paying for itself: income by source over time, against spending and views.
import type { DB } from './db.ts';
import type { ForgeConfig } from './config.ts';
import { budgetBreakdown, sharesFrom } from './procurement.ts';

export function earningsSummary(db: DB, cfg: ForgeConfig) {
  const monthly = db.prepare(`SELECT strftime('%Y-%m', ts) AS month, kind, source, SUM(amount_cents) AS cents, COUNT(*) AS n
    FROM ledger WHERE ts >= date('now','start of month','-11 months') GROUP BY month, kind, source ORDER BY month`).all() as
    { month: string; kind: string; source: string; cents: number; n: number }[];
  const views = new Map((db.prepare(`SELECT strftime('%Y-%m', date) AS month, SUM(views) AS views, SUM(revenue_cents) AS rev
    FROM yt_daily GROUP BY month`).all() as { month: string; views: number; rev: number | null }[]).map(r => [r.month, r]));

  const months = [...new Set(monthly.map(r => r.month))].sort();
  const byMonth = months.map(month => {
    const rows = monthly.filter(r => r.month === month);
    const income = rows.filter(r => r.kind === 'income');
    const sum = (f: (r: typeof rows[number]) => boolean) => rows.filter(f).reduce((s, r) => s + r.cents, 0);
    const v = views.get(month);
    const youtubeCents = sum(r => r.kind === 'income' && r.source === 'youtube');
    return {
      month,
      income_by_source_cents: Object.fromEntries(income.map(r => [r.source, r.cents])),
      income_cents: sum(r => r.kind === 'income'),
      expense_cents: sum(r => r.kind === 'expense'),
      donations: income.filter(r => r.source === 'donation').reduce((s, r) => s + r.n, 0),
      youtube_views: v?.views ?? null,
      // Earnings per 1,000 views from everything the channel brings in (ads, sponsors, donations…)
      income_per_1000_views_cents: v?.views ? Math.round((sum(r => r.kind === 'income') / v.views) * 1000) : null,
      ad_rpm_cents: v?.views && youtubeCents ? Math.round((youtubeCents / v.views) * 1000) : null,
      youtube_estimated_revenue_cents: v?.rev ?? null,
    };
  });

  const all = db.prepare(`SELECT kind, SUM(amount_cents) AS s FROM ledger GROUP BY kind`).all() as { kind: string; s: number }[];
  const t = (k: string) => all.find(r => r.kind === k)?.s ?? 0;
  const donationStats = db.prepare(`SELECT COUNT(*) AS n, COALESCE(AVG(amount_cents),0) AS avg, COALESCE(MAX(amount_cents),0) AS max
    FROM ledger WHERE kind = 'income' AND source = 'donation'`).get() as { n: number; avg: number; max: number };
  const budget = budgetBreakdown(db, cfg.procurement, new Date(), sharesFrom(cfg.ledger));

  return {
    note: 'cents, CAD. Income sources come from `forge income <amount> <source>` / `forge donation`; record every payout so this stays true.',
    by_month: byMonth,
    totals: { income_cents: t('income'), expense_cents: t('expense'), self_funded_share: t('expense') ? Math.round((t('income') / t('expense')) * 100) / 100 : null },
    donations: { count: donationStats.n, avg_cents: Math.round(donationStats.avg), max_cents: donationStats.max },
    budget_now: budget,
    base_monthly_cents: cfg.procurement.monthly_budget * 100,
    links_live: { youtube: !!cfg.site.youtube_url, donate: !!cfg.site.donate_url },
    estimated_robot_cost_note: 'robot-bom.yaml totals ~CAD 9,150; at $100/month that is ~7.5 years, so every extra $100/month of income roughly halves the timeline.',
  };
}
