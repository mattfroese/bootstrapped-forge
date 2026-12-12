import type { DB } from './db.ts';
import { loadYaml, type Weights } from './config.ts';

export type CapStatus = 'verified' | 'in_progress' | 'planned';

export interface Capability {
  id: string;
  name: string;
  stage?: number;
  status: CapStatus;
  requires: string[];
  est_cost: number;
  risk?: number;
  revenue?: number;
  test_article?: string;
}

export interface Benchmark { id: string; group?: string; name: string; spec: string; requires: string[] }
export interface BomItem { id: string; name: string; cost: number; makeable_with: string[] | null }

export interface RankedGoal {
  id: string;
  name: string;
  score: number;
  value: number;
  cost: number;
  benchmarkCredit: number;
  closureCredit: number;   // percentage points (partial credit)
  downstream: number;
  test_article?: string;
}

/** YAML statuses overlaid with what has been verified in the database. */
export function loadCapabilities(db?: DB): Capability[] {
  const caps = loadYaml<Capability[]>('config/capabilities.yaml');
  if (!db) return caps;
  const rows = db.prepare('SELECT id, status FROM capability_state').all() as { id: string; status: CapStatus }[];
  const override = new Map(rows.map(r => [r.id, r.status]));
  return caps.map(c => ({ ...c, status: override.get(c.id) ?? c.status }));
}

export const loadBenchmarks = () => loadYaml<Benchmark[]>('config/benchmarks.yaml');
/** The robot's own parts list: closure = how much of itself the forge can make. */
export const loadBom = () => loadYaml<BomItem[]>('config/robot-bom.yaml');

export const verifiedSet = (caps: Capability[]) =>
  new Set(caps.filter(c => c.status === 'verified').map(c => c.id));

const meets = (reqs: string[], have: Set<string>) => reqs.every(r => have.has(r));

/** Share of benchmark objects whose required capabilities are all verified. */
export function coverage(benchmarks: Benchmark[], have: Set<string>): number {
  if (!benchmarks.length) return 0;
  return benchmarks.filter(b => meets(b.requires, have)).length / benchmarks.length;
}

/** Share of factory BOM cost the forge can make itself. Buy-forever items count against it. */
export function closure(bom: BomItem[], have: Set<string>): number {
  const total = bom.reduce((s, i) => s + i.cost, 0);
  if (!total) return 0;
  const made = bom.filter(i => i.makeable_with && meets(i.makeable_with, have)).reduce((s, i) => s + i.cost, 0);
  return made / total;
}

/** Upper bound on closure: everything not marked buy-forever. */
export function closureCeiling(bom: BomItem[]): number {
  const total = bom.reduce((s, i) => s + i.cost, 0);
  return total ? bom.filter(i => i.makeable_with).reduce((s, i) => s + i.cost, 0) / total : 0;
}

/**
 * Rank the next capabilities to build. Only the frontier is eligible (not verified, all
 * prerequisites verified). Benchmarks and BOM lines that need several missing capabilities
 * give partial credit (1 / number still missing), so long chains still pull the loop forward.
 */
export function rankGoals(caps: Capability[], benchmarks: Benchmark[], bom: BomItem[], w: Weights): RankedGoal[] {
  const have = verifiedSet(caps);
  const bomTotal = bom.reduce((s, i) => s + i.cost, 0) || 1;
  const missing = (reqs: string[]) => reqs.filter(r => !have.has(r));

  return caps
    .filter(c => c.status !== 'verified' && meets(c.requires, have))
    .map(c => {
      let benchmarkCredit = 0;
      for (const b of benchmarks) {
        const m = missing(b.requires);
        if (m.includes(c.id)) benchmarkCredit += 1 / m.length;
      }
      let closureCredit = 0;
      for (const i of bom) {
        if (!i.makeable_with) continue;
        const m = missing(i.makeable_with);
        if (m.includes(c.id)) closureCredit += (i.cost / bomTotal) * 100 / m.length;
      }
      const downstream = caps.filter(o => o.requires.includes(c.id)).length;
      const value =
        w.benchmark * benchmarkCredit +
        w.closure * closureCredit +
        w.unlock * downstream +
        w.revenue * ((c.revenue ?? 0) / 100);
      const cost = c.est_cost + (c.risk ?? 1) * w.risk;
      return {
        id: c.id, name: c.name, value, cost, benchmarkCredit, closureCredit, downstream,
        score: value / (cost / 100 + 1),
        test_article: c.test_article,
      };
    })
    .sort((a, b) => b.score - a.score);
}

export function markCapability(db: DB, id: string, status: CapStatus, metrics?: unknown): void {
  db.prepare(`INSERT INTO capability_state(id, status, metrics) VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, metrics = excluded.metrics, updated = datetime('now')`)
    .run(id, status, metrics == null ? null : JSON.stringify(metrics));
}
