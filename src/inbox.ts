import fs from 'node:fs';
import path from 'node:path';
import { p, type ForgeConfig, type ProposalType } from './config.ts';
import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import { screenText } from './policy.ts';
import { submitIntent, sharesFrom, type PurchaseIntent } from './procurement.ts';
import { slice } from './stations/slicer.ts';
import { notify, topicFrom } from './notify.ts';

type Proposal =
  | { type: 'print_job'; goal?: string; name: string; inputs: string[]; notes?: string }
  | ({ type: 'purchase'; resolves_need?: number } & PurchaseIntent)
  | { type: 'verify_request'; capability: string; evidence: string }
  | { type: 'need'; goal?: string; what: string; spec: string; qty: number; by_when?: string; why_not_make: string }
  | { type: 'publish_request'; kind: 'video' | 'short' | 'community_post' | 'makerworld' | 'blog'; folder: string; title: string; notes?: string }
  | { type: 'process_change'; target: string; summary: string; rationale: string; expected_effect: string; details_file: string }
  | { type: 'question'; text: string }
  | { type: 'lesson'; text: string };

// Safety files are never changed through a process proposal; raise them with Matt as a question.
const PROTECTED_TARGETS = /policy\.md|watchdog\.yaml|src[\\/]watchdog|src[\\/]pin/i;

/** Resolve a workspace-relative path and refuse anything that escapes workspace/. */
function inWorkspace(rel: string): string {
  const ws = p('workspace');
  const full = path.resolve(ws, rel);
  if (!full.startsWith(ws + path.sep)) throw new Error(`path escapes workspace: ${rel}`);
  return full;
}

async function handle(db: DB, cfg: ForgeConfig, agent: string, prop: Proposal): Promise<string> {
  const topic = topicFrom(cfg);
  switch (prop.type) {
    case 'print_job': {
      if (!prop.name || !Array.isArray(prop.inputs) || !prop.inputs.length) throw new Error('print_job needs name + inputs');
      const queued = (db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'`).get() as { n: number }).n;
      if (queued >= cfg.loop.max_queued_jobs) throw new Error(`queue full (${queued})`);
      const sliced = await slice(cfg, prop.inputs.map(inWorkspace), prop.name);
      const r = db.prepare('INSERT INTO jobs(goal, name, station, file, result) VALUES (?, ?, ?, ?, ?)')
        .run(prop.goal ?? null, prop.name, 'a1', sliced, prop.notes ?? null);
      return `queued job ${r.lastInsertRowid} (${prop.name})`;
    }
    case 'purchase': {
      const { id, tier, why, total } = submitIntent(db, prop, cfg.procurement, sharesFrom(cfg.ledger));
      if (prop.resolves_need && tier !== 'never') logEvent(db, 'need.resolved', String(prop.resolves_need), { order: id });
      if (tier === 'approve' || tier === 'notify')
        await notify(topic, `Bootstrapped: order ${id} ${tier === 'approve' ? 'needs approval' : 'goes through in ' + cfg.procurement.notify_veto_hours + 'h'}`,
          `${prop.vendor} · $${(total / 100).toFixed(2)} incl. shipping + tax\n${prop.items.map(i => `${i.qty}× ${i.desc}`).join(', ')}\n${prop.reason}\n\n` +
          (tier === 'approve' ? `npm run forge -- approve ${id}` : `To stop it: npm run forge -- deny ${id}`), 4);
      return `order ${id}: ${tier} (${why})`;
    }
    case 'verify_request':
      logEvent(db, 'verify.requested', prop.capability, { evidence: prop.evidence, agent });
      await notify(topic, `Bootstrapped: verify ${prop.capability}?`, `${prop.evidence}\n\nnpm run forge -- verify ${prop.capability}`, 3);
      return `verify requested for ${prop.capability} (waiting on you)`;
    case 'need':
      if (!prop.what || !prop.spec || !(prop.qty > 0)) throw new Error('need requires what, spec, qty');
      logEvent(db, 'need', agent, prop);
      return `need logged for the quartermaster: ${prop.qty}× ${prop.what}`;
    case 'publish_request': {
      const dir = inWorkspace(prop.folder);
      if (!fs.existsSync(dir)) throw new Error(`folder not found: ${prop.folder}`);
      logEvent(db, 'publish.requested', prop.kind, { ...prop, agent });
      await notify(topic, `Bootstrapped: ready to publish (${prop.kind})`, `${prop.title}\nworkspace/${prop.folder}\n${prop.notes ?? ''}\n\nNothing is published until you do it.`, 3);
      return `publish request queued for you: ${prop.title}`;
    }
    case 'process_change': {
      if (!prop.target || !prop.summary || !prop.details_file) throw new Error('process_change needs target, summary, details_file');
      if (PROTECTED_TARGETS.test(prop.target)) throw new Error(`${prop.target} is a safety file; ask Matt with a question instead`);
      if (!fs.existsSync(inWorkspace(prop.details_file))) throw new Error(`details_file not found: ${prop.details_file}`);
      logEvent(db, 'process_change', agent, prop);
      await notify(topic, `Bootstrapped: process improvement proposed`, `${prop.summary}\nTarget: ${prop.target}\nExpected: ${prop.expected_effect}\n\nnpm run forge -- improvements`, 3);
      return `process change proposed (waiting on Matt): ${prop.summary}`;
    }
    case 'question':
      logEvent(db, 'question', agent, { text: prop.text });
      await notify(topic, `Bootstrapped: ${agent} has a question`, prop.text, 3);
      return 'question sent';
    case 'lesson':
      logEvent(db, 'lesson', agent, { text: prop.text });
      return 'lesson logged';
    default:
      throw new Error(`unknown proposal type ${(prop as { type: string }).type}`);
  }
}

/**
 * Validate and act on every proposal in workspace/inbox/<agent>/. The folder decides who
 * filed it, so an agent can't claim another agent's permissions.
 */
export async function processInbox(db: DB, cfg: ForgeConfig): Promise<string[]> {
  const results: string[] = [];
  for (const [agent, role] of Object.entries(cfg.agents)) {
    const dir = p('workspace', 'inbox', agent);
    if (!fs.existsSync(dir)) continue;
    const done = p('workspace', 'inbox', 'processed', agent);
    fs.mkdirSync(done, { recursive: true });

    for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json'))) {
      const file = path.join(dir, f);
      let outcome: string;
      try {
        const prop = JSON.parse(fs.readFileSync(file, 'utf8')) as Proposal;
        if (!role.proposals.includes(prop.type as ProposalType)) throw new Error(`${agent} may not file ${prop.type}`);
        const flagged = screenText(JSON.stringify(prop));
        if (flagged) throw new Error(`blocked by policy screen ("${flagged}")`);
        outcome = await handle(db, cfg, agent, prop);
        logEvent(db, 'proposal.accepted', `${agent}/${f}`, { type: prop.type });
      } catch (e) {
        outcome = `rejected: ${(e as Error).message}`;
        logEvent(db, 'proposal.rejected', `${agent}/${f}`, { error: (e as Error).message });
      }
      fs.renameSync(file, path.join(done, `${Date.now()}-${f}`));
      results.push(`${agent}/${f}: ${outcome}`);
    }
  }
  return results;
}
