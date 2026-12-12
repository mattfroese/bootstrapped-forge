import fs from 'node:fs';
import path from 'node:path';
import { p, type ForgeConfig } from './config.ts';
import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import { screenText } from './policy.ts';
import { submitIntent, type PurchaseIntent } from './procurement.ts';
import { slice } from './stations/slicer.ts';
import { notify, topicFrom } from './notify.ts';

const INBOX = () => p('workspace', 'inbox');

type Proposal =
  | { type: 'print_job'; goal?: string; name: string; inputs: string[]; notes?: string }
  | ({ type: 'purchase' } & PurchaseIntent)
  | { type: 'verify_request'; capability: string; evidence: string }
  | { type: 'question'; text: string }
  | { type: 'lesson'; text: string };

/** Resolve a workspace-relative path and refuse anything that escapes workspace/. */
function inWorkspace(rel: string): string {
  const ws = p('workspace');
  const full = path.resolve(ws, rel);
  if (!full.startsWith(ws + path.sep)) throw new Error(`path escapes workspace: ${rel}`);
  return full;
}

/** Validate and act on every proposal the agent left in workspace/inbox/. */
export async function processInbox(db: DB, cfg: ForgeConfig): Promise<string[]> {
  const dir = INBOX();
  const done = path.join(dir, 'processed');
  fs.mkdirSync(done, { recursive: true });
  const results: string[] = [];
  const topic = topicFrom(cfg);

  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
    const file = path.join(dir, f);
    let outcome: string;
    try {
      const prop = JSON.parse(fs.readFileSync(file, 'utf8')) as Proposal;
      const flagged = screenText(JSON.stringify(prop));
      if (flagged) throw new Error(`blocked by policy screen ("${flagged}")`);

      switch (prop.type) {
        case 'print_job': {
          if (!prop.name || !Array.isArray(prop.inputs) || !prop.inputs.length) throw new Error('print_job needs name + inputs');
          const queued = (db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'`).get() as { n: number }).n;
          if (queued >= cfg.loop.max_queued_jobs) throw new Error(`queue full (${queued})`);
          const sliced = await slice(cfg, prop.inputs.map(inWorkspace), prop.name);
          const r = db.prepare('INSERT INTO jobs(goal, name, station, file, result) VALUES (?, ?, ?, ?, ?)')
            .run(prop.goal ?? null, prop.name, 'a1', sliced, prop.notes ?? null);
          outcome = `queued job ${r.lastInsertRowid} (${prop.name})`;
          break;
        }
        case 'purchase': {
          const { id, tier, why } = submitIntent(db, prop, cfg.procurement);
          outcome = `order ${id}: ${tier} (${why})`;
          if (tier === 'approve' || tier === 'notify')
            await notify(topic, `Bootstrapped: order ${id} needs ${tier === 'approve' ? 'approval' : 'a look'}`,
              `${prop.vendor} · ${prop.items.map(i => `${i.qty}× ${i.desc}`).join(', ')}\n${prop.reason}\n\nnpm run forge -- approve ${id}`, 4);
          break;
        }
        case 'verify_request':
          logEvent(db, 'verify.requested', prop.capability, { evidence: prop.evidence });
          await notify(topic, `Bootstrapped: verify ${prop.capability}?`, `${prop.evidence}\n\nnpm run forge -- verify ${prop.capability}`, 3);
          outcome = `verify requested for ${prop.capability} (waiting on you)`;
          break;
        case 'question':
          logEvent(db, 'question', null, { text: prop.text });
          await notify(topic, 'Bootstrapped has a question', prop.text, 3);
          outcome = 'question sent';
          break;
        case 'lesson':
          logEvent(db, 'lesson', null, { text: prop.text });
          outcome = 'lesson logged';
          break;
        default:
          throw new Error(`unknown proposal type ${(prop as { type: string }).type}`);
      }
    } catch (e) {
      outcome = `rejected: ${(e as Error).message}`;
      logEvent(db, 'proposal.rejected', f, { error: (e as Error).message });
    }
    fs.renameSync(file, path.join(done, `${Date.now()}-${f}`));
    results.push(`${f}: ${outcome}`);
  }
  return results;
}
