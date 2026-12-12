import fs from 'node:fs';
import path from 'node:path';
import { HALT_FILE, loadConfig, p } from './config.ts';
import { kvSet, logEvent, openDb } from './db.ts';
import { closure, closureCeiling, coverage, loadBenchmarks, loadBom, loadCapabilities, markCapability, rankGoals, verifiedSet } from './capabilities.ts';
import { decide } from './procurement.ts';
import { record, topupDue, totals } from './ledger.ts';
import { createMilestone } from './media/milestone.ts';
import { concatClips } from './media/timelapse.ts';
import { buildDigest } from './digest.ts';
import { currentPin } from './pin.ts';

const [cmd, ...args] = process.argv.slice(2);
const db = openDb(p('state', 'forge.db'));
const cfg = loadConfig();
const cents = (s: string | undefined) => {
  const n = Math.round(Number(s) * 100);
  if (!Number.isFinite(n) || n < 0) throw new Error(`bad amount: ${s}`);
  return n;
};

const HELP = `Bootstrapped forge

  status                     scores, printer queue, money
  goals                      ranked next capabilities to build
  run                        start the loop (needs .env printer settings)
  tick                       run one loop iteration and exit
  agent <name>               run one turn of engineer | quartermaster | producer | researcher now
  budget                     budget bank available right now
  metrics [days]             loop health: velocity, failures, agent usefulness, waits on you
  earnings                   income by source/month, per-1,000-views, self-funded share
  feedback [sync]            new YouTube comments + GitHub issues the analyst will review
  youtube auth               one-time sign-in so the loop can read channel analytics daily
  youtube sync [days]        pull analytics now
  youtube import <csv>       import YouTube Studio "Table data.csv" (adds impressions + CTR)
  youtube [summary]          what the analyst sees about the channel
  improvements               process changes the analyst proposed
  improvements done|reject <id>   record what you did with one
  site [build]               rebuild the public status page (site/dist/index.html)
  site deploy                rebuild and push to GitHub Pages now
  site drafts                list update posts the reporter drafted
  site approve <file>        publish a drafted update on the status page
  episode-add <url> "<title>" [date]   list a published video on the status page
  plate-clear                tell the loop the A1 plate is empty
  verify <cap> [json]        mark a capability verified (creates an episode brief)
  orders                     list orders
  approve <id> | deny <id>   decide an order
  placed <id>                you placed an approved order → records the expense
  donation <amount> [note]   record a donation (Ko-fi etc.) — 100% goes to the parts budget
  income <amount> <source> [memo]    e.g. income 42.10 youtube "Nov AdSense"
  expense <amount> <source> [memo]
  topup <amount>             you moved money to the factory card
  roughcut <episode-folder>  join the episode's time-lapses into roughcut.mp4
  digest                     print today's digest
  halt [reason] | resume     master stop switch
  pin                        print hash pin for policy.md + watchdog.yaml
  snapshot                   save one A1 camera frame to state/snapshot.jpg
`;

async function main() {
  switch (cmd) {
    case 'status': {
      const caps = loadCapabilities(db);
      const have = verifiedSet(caps);
      const t = totals(db);
      console.log(`Benchmark coverage ${(coverage(loadBenchmarks(), have) * 100).toFixed(1)}% · closure ${(closure(loadBom(), have) * 100).toFixed(1)}% (ceiling ${(closureCeiling(loadBom()) * 100).toFixed(0)}%)`);
      console.log(`Verified: ${[...have].join(', ') || 'none'}`);
      console.table(db.prepare(`SELECT id, name, status, started, finished FROM jobs ORDER BY id DESC LIMIT 10`).all());
      console.log(`Money: earned $${(t.income / 100).toFixed(2)}, spent $${(t.expense / 100).toFixed(2)}, top-up due $${(topupDue(db, cfg.ledger.topup_share) / 100).toFixed(2)}`);
      console.log(fs.existsSync(HALT_FILE) || cfg.halt ? 'HALTED' : 'running allowed');
      break;
    }
    case 'goals':
      console.table(rankGoals(loadCapabilities(db), loadBenchmarks(), loadBom(), cfg.weights).map(g => ({
        id: g.id, score: +g.score.toFixed(2), value: +g.value.toFixed(1), cost: g.cost,
        benchmarks: +g.benchmarkCredit.toFixed(2), closurePts: +g.closureCredit.toFixed(1), unlocks: g.downstream,
      })));
      break;
    case 'run': {
      const { Orchestrator } = await import('./loop.ts');
      await new Orchestrator().run();
      break;
    }
    case 'tick': {
      const { Orchestrator } = await import('./loop.ts');
      const o = new Orchestrator();
      await o.start();
      await new Promise(r => setTimeout(r, 3000));   // let the first printer report arrive
      await o.tick();
      o.a1.close();
      break;
    }
    case 'agent': {
      // Run one agent turn now. Works without the printer (e.g. the producer before hardware arrives).
      const name = args[0];
      if (!name || !cfg.agents[name]) throw new Error(`usage: agent <${Object.keys(cfg.agents).join('|')}>`);
      const { runAgentTurn } = await import('./agent.ts');
      const { processInbox } = await import('./inbox.ts');
      kvSet(db, `agent_last:${name}`, String(Date.now()));
      const r = await runAgentTurn(db, cfg, { connected: false, note: 'printer not connected in this run' }, name);
      console.log(r.ok ? r.summary : `FAILED: ${r.summary}`);
      for (const line of await processInbox(db, cfg)) console.log('inbox', line);
      break;
    }
    case 'plate-clear':
      kvSet(db, 'plate_clear', '1');
      logEvent(db, 'plate.cleared');
      console.log('Plate marked clear. The next queued job starts on the next tick.');
      break;
    case 'verify': {
      const id = args[0];
      const cap = loadCapabilities(db).find(c => c.id === id);
      if (!cap) throw new Error(`unknown capability ${id}`);
      markCapability(db, id, 'verified', args[1] ? JSON.parse(args[1]) : undefined);
      logEvent(db, 'capability.verified', id);
      console.log(`${cap.name} verified. Episode brief: ${createMilestone(db, id, cap.name)}`);
      break;
    }
    case 'site': {
      const s = await import('./site/build.ts');
      const sub = args[0] ?? 'build';
      if (sub === 'build') {
        const { file, changed } = s.buildSite(db, cfg);
        console.log(`${file}${changed ? '' : ' (no content change)'}`);
      } else if (sub === 'deploy') {
        s.buildSite(db, cfg);
        const { deploySite } = await import('./site/deploy.ts');
        const commit = await deploySite(cfg.site.repo_url);
        if (commit) logEvent(db, 'site.deployed', commit);
        console.log(commit ? `pushed ${commit} → ${cfg.site.public_url}` : 'nothing changed; not pushed');
      } else if (sub === 'drafts') {
        const drafts = s.readUpdates(s.DRAFTS());
        console.log(drafts.length ? drafts.map(d => `${d.file}  ${d.date}  ${d.title}`).join('\n') : 'no drafts');
      } else if (sub === 'approve') {
        const name = path.basename(args[1] ?? '');
        const from = path.join(s.DRAFTS(), name);
        if (!name || !fs.existsSync(from)) throw new Error('usage: site approve <draft file name> (see: site drafts)');
        fs.mkdirSync(s.UPDATES(), { recursive: true });
        fs.renameSync(from, path.join(s.UPDATES(), name));
        logEvent(db, 'site.update.approved', name);
        console.log(`published ${name}; ${s.buildSite(db, cfg).file} rebuilt`);
      } else throw new Error('usage: site [build|drafts|approve <file>]');
      break;
    }
    case 'episode-add': {
      const [url, title, date] = args;
      if (!/^https:\/\//.test(url ?? '') || !title) throw new Error('usage: episode-add <https url> "<title>" [YYYY-MM-DD]');
      const s = await import('./site/build.ts');
      const list = fs.existsSync(s.EPISODES()) ? JSON.parse(fs.readFileSync(s.EPISODES(), 'utf8')) : [];
      list.push({ url, title, date: date ?? new Date().toISOString().slice(0, 10) });
      fs.mkdirSync(path.dirname(s.EPISODES()), { recursive: true });
      fs.writeFileSync(s.EPISODES(), JSON.stringify(list, null, 2));
      console.log(`added; ${s.buildSite(db, cfg).file} rebuilt`);
      break;
    }
    case 'youtube': {
      const yt = await import('./youtube.ts');
      const sub = args[0];
      if (sub === 'auth') await yt.authorize();
      else if (sub === 'sync') console.log(await yt.syncYoutube(db, Number(args[1] ?? 90)));
      else if (sub === 'import') {
        if (!args[1] || !fs.existsSync(args[1])) throw new Error('usage: youtube import "<path to Table data.csv>"');
        console.log(`imported ${yt.importStudioCsv(db, args[1])} videos`);
      } else if (sub === 'summary' || !sub) console.log(JSON.stringify(yt.channelSummary(db), null, 2));
      else throw new Error('usage: youtube [summary|auth|sync [days]|import <csv>]');
      break;
    }
    case 'feedback': {
      const c = await import('./comments.ts');
      if (args[0] === 'sync') {
        const repo = cfg.site.source_url.match(/github\.com\/([\w.-]+\/[\w.-]+)/)?.[1];
        if (repo) console.log(`github issues: ${await c.syncGithubIssues(db, repo)}`);
        const yt = await import('./youtube.ts');
        if (yt.youtubeConfigured()) console.log(`youtube comments: ${await c.syncYoutubeComments(db)}`);
        else console.log('youtube comments: not connected (run: youtube auth)');
      }
      const { kvGet } = await import('./db.ts');
      const fb = c.feedbackForAnalyst(db, kvGet(db, 'feedback_reviewed_until') ?? '0000', 50);
      console.log(fb.length ? fb.map(f => `[${f.platform} ♥${f.likes}] ${f.untrusted_text.replace(/\s+/g, ' ').slice(0, 140)}`).join('\n') : 'no new feedback since the last analyst retro');
      break;
    }
    case 'earnings': {
      const { earningsSummary } = await import('./earnings.ts');
      console.log(JSON.stringify(earningsSummary(db, cfg), null, 2));
      break;
    }
    case 'metrics': {
      const { loopMetrics } = await import('./metrics.ts');
      console.log(JSON.stringify(loopMetrics(db, cfg, Number(args[0] ?? 30)), null, 2));
      break;
    }
    case 'improvements': {
      // Process changes the analyst proposed. done/reject records the outcome so the next
      // retro can check whether the change helped.
      const [sub, idArg] = args;
      if (sub === 'done' || sub === 'reject') {
        const id = Number(idArg);
        if (!db.prepare(`SELECT 1 FROM events WHERE id = ? AND kind = 'process_change'`).get(id)) throw new Error(`no process change #${idArg}`);
        logEvent(db, sub === 'done' ? 'process_change.done' : 'process_change.rejected', String(id));
        console.log(`process change #${id} marked ${sub === 'done' ? 'done' : 'rejected'}`);
        break;
      }
      const rows = db.prepare(`SELECT e.id, e.ts, e.data,
          (SELECT kind FROM events r WHERE r.ref = CAST(e.id AS TEXT) AND r.kind IN ('process_change.done','process_change.rejected') LIMIT 1) AS outcome
        FROM events e WHERE e.kind = 'process_change' ORDER BY e.id DESC LIMIT 20`).all() as { id: number; ts: string; data: string; outcome: string | null }[];
      if (!rows.length) console.log('no process changes proposed yet');
      for (const r of rows) {
        const d = JSON.parse(r.data);
        console.log(`#${r.id} [${r.outcome?.split('.')[1] ?? 'open'}] ${r.ts.slice(0, 10)} ${d.summary}\n    target: ${d.target} · expected: ${d.expected_effect}\n    details: workspace/${d.details_file}`);
      }
      break;
    }
    case 'budget': {
      const { budgetBreakdown, sharesFrom } = await import('./procurement.ts');
      const pc = cfg.procurement;
      const b = budgetBreakdown(db, pc, new Date(), sharesFrom(cfg.ledger));
      const d = (c: number) => `$${(c / 100).toFixed(2)}`;
      console.log(`Available: ${d(b.available)} CAD = base ${d(b.base)} ($${pc.monthly_budget}/month, cap $${pc.rollover_cap}) + funded ${d(b.funded)} (donations ×${cfg.ledger.donation_share}, other income ×${cfg.ledger.topup_share}, never expires)`);
      console.log(`Tiers: auto ≤ $${pc.auto_max}, veto window ≤ $${pc.notify_max}, totals incl. shipping + ${pc.tax_rate * 100}% tax`);
      break;
    }
    case 'donation': {
      // Record support received (Ko-fi, PayPal, YouTube Super Thanks…). Goes 100% to the parts budget.
      record(db, 'income', cents(args[0]), 'donation', args.slice(1).join(' ') || '');
      console.log(`donation recorded — it's in the parts budget now (run: budget)`);
      break;
    }
    case 'orders':
      console.table(db.prepare(`SELECT id, created, vendor, category, total_cents, tier, status, reason FROM orders ORDER BY id DESC LIMIT 30`).all());
      break;
    case 'approve': case 'deny':
      decide(db, Number(args[0]), cmd === 'approve');
      console.log(`order ${args[0]} ${cmd === 'approve' ? 'approved' : 'denied'}`);
      break;
    case 'placed': {
      const o = db.prepare(`SELECT id, vendor, total_cents, status FROM orders WHERE id = ?`).get(Number(args[0])) as
        { id: number; vendor: string; total_cents: number; status: string } | undefined;
      if (!o || o.status !== 'approved') throw new Error('order must exist and be approved');
      db.prepare(`UPDATE orders SET status = 'placed' WHERE id = ?`).run(o.id);
      record(db, 'expense', o.total_cents, o.vendor, `order ${o.id}`, String(o.id));
      console.log(`order ${o.id} placed, expense recorded`);
      break;
    }
    case 'income': case 'expense':
      record(db, cmd, cents(args[0]), args[1] ?? 'unknown', args[2] ?? '');
      console.log(`${cmd} recorded`);
      break;
    case 'topup':
      record(db, 'topup', cents(args[0]), 'card', 'factory card top-up');
      console.log('top-up recorded');
      break;
    case 'roughcut': {
      const dir = path.resolve(p('workspace', 'episodes'), args[0] ?? '');
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      const clips = (manifest.jobs as { timelapse: string | null }[]).map(j => j.timelapse).filter((x): x is string => !!x);
      if (!clips.length) throw new Error('no time-lapses in this episode yet');
      const outDir = p('media', 'episodes', path.basename(dir));
      fs.mkdirSync(outDir, { recursive: true });
      console.log(await concatClips(clips, path.join(outDir, 'roughcut.mp4'), cfg.media.ffmpeg));
      break;
    }
    case 'digest':
      console.log(buildDigest(db, cfg));
      break;
    case 'halt':
      fs.writeFileSync(HALT_FILE, `${new Date().toISOString()} manual: ${args.join(' ') || 'halt'}\n`, { flag: 'a' });
      console.log('HALTED. No new jobs, orders or agent turns until `resume`.');
      break;
    case 'resume':
      if (fs.existsSync(HALT_FILE)) {
        console.log(fs.readFileSync(HALT_FILE, 'utf8'));
        fs.rmSync(HALT_FILE);
      }
      console.log('Resumed.' + (cfg.halt ? ' (config/forge.yaml still has halt: true)' : ''));
      break;
    case 'pin':
      console.log(`Review config/policy.md and config/watchdog.yaml first. Then put this in .env:\n\nWATCHDOG_PINNED_SHA256=${currentPin()}`);
      break;
    case 'snapshot': {
      const { makePrinter } = await import('./loop.ts');
      const a1 = makePrinter(cfg);
      const out = p('state', 'snapshot.jpg');
      fs.writeFileSync(out, await a1.snapshot());
      console.log(out);
      break;
    }
    default:
      console.log(HELP);
  }
}

main().catch(e => { console.error(e.message); process.exit(1); });
