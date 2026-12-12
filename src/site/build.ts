// Builds the public status page: one self-contained site/dist/index.html (+ latest.jpg).
// Every number comes from the database/config. The only prose is updates Matt approved
// into workspace/site/updates/ and episode links he added with `forge episode-add`.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { p, type ForgeConfig } from '../config.ts';
import type { DB } from '../db.ts';
import { closure, closureCeiling, coverage, loadBenchmarks, loadBom, loadCapabilities, rankGoals, verifiedSet, type Capability } from '../capabilities.ts';
import { totals } from '../ledger.ts';
import { budgetBreakdown, sharesFrom } from '../procurement.ts';
import { jobMediaDir } from '../media/timelapse.ts';

export const DIST = () => p('site', 'dist');
export const UPDATES = () => p('workspace', 'site', 'updates');
export const DRAFTS = () => p('workspace', 'site', 'drafts');
export const EPISODES = () => p('workspace', 'channel', 'published.json');

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const money = (cents: number) => `$${(cents / 100).toLocaleString('en-CA', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Small, safe Markdown subset: headings, lists, paragraphs, bold, italic, code, http(s) links. */
export function markdown(src: string): string {
  const inline = (t: string) => esc(t)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" rel="noopener" target="_blank">$1</a>');
  const out: string[] = [];
  let list: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`);
    if (list.length) out.push(`<ul>${list.map(li => `<li>${inline(li)}</li>`).join('')}</ul>`);
    para = []; list = [];
  };
  for (const line of src.split(/\r?\n/)) {
    const h = line.match(/^(#{1,3})\s+(.*)/);
    const li = line.match(/^\s*[-*]\s+(.*)/);
    if (h) { flush(); out.push(`<h${h[1].length + 2}>${inline(h[2])}</h${h[1].length + 2}>`); }
    else if (li) { if (para.length) flush(); list.push(li[1]); }
    else if (!line.trim()) flush();
    else { if (list.length) flush(); para.push(line.trim()); }
  }
  flush();
  return out.join('\n');
}

interface Update { file: string; title: string; date: string; summary: string; body: string }

/** Updates are Markdown with an optional front matter block (title, date, summary). */
export function readUpdates(dir = UPDATES()): Update[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md')).map(file => {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    const meta: Record<string, string> = {};
    for (const l of (fm?.[1] ?? '').split(/\r?\n/)) {
      const m = l.match(/^(\w+):\s*(.*)$/);
      if (m) meta[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    return {
      file,
      title: meta.title ?? file.replace(/\.md$/, ''),
      date: meta.date ?? file.slice(0, 10),
      summary: meta.summary ?? '',
      body: fm ? raw.slice(fm[0].length) : raw,
    };
  }).sort((a, b) => b.date.localeCompare(a.date));
}

interface Episode { title: string; url: string; date: string; kind?: string }
const readEpisodes = (): Episode[] => {
  try { return (JSON.parse(fs.readFileSync(EPISODES(), 'utf8')) as Episode[]).filter(e => /^https:\/\//.test(e.url)); }
  catch { return []; }
};

/** Copy the newest time-lapse frame to dist/latest.jpg. Returns the job it came from. */
function latestFrame(db: DB): { job: { id: number; name: string; finished: string | null } } | null {
  const jobs = db.prepare(`SELECT id, name, finished FROM jobs WHERE status IN ('running','done','failed') ORDER BY id DESC LIMIT 10`)
    .all() as { id: number; name: string; finished: string | null }[];
  for (const job of jobs) {
    const dir = path.join(jobMediaDir(job.id), 'frames');
    if (!fs.existsSync(dir)) continue;
    const frames = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort();
    if (!frames.length) continue;
    fs.copyFileSync(path.join(dir, frames[frames.length - 1]), path.join(DIST(), 'latest.jpg'));
    return { job };
  }
  return null;
}

const GROUPS: Record<string, string> = {
  actuator: 'The actuator', body: 'The body', home: 'Home tasks', factory: 'Factory tasks', self: 'Builds itself',
};

const statusLabel = (c: Capability) => c.status === 'verified' ? 'done' : c.status === 'in_progress' ? 'now' : 'next';

export function renderPage(db: DB, cfg: ForgeConfig, opts: { hasPhoto?: { job: { id: number; name: string } } | null; now?: Date } = {}): string {
  const now = opts.now ?? new Date();
  const caps = loadCapabilities(db);
  const benchmarks = loadBenchmarks();
  const bom = loadBom();
  const have = verifiedSet(caps);
  const passed = benchmarks.filter(b => b.requires.every(r => have.has(r)));
  const goals = rankGoals(caps, benchmarks, bom, cfg.weights);
  const current = caps.filter(c => c.status === 'in_progress');
  const focus = current.length ? current : goals.slice(0, 1).map(g => caps.find(c => c.id === g.id)!);
  const day = Math.max(1, Math.floor((now.getTime() - new Date(`${cfg.site.start_date}T00:00:00`).getTime()) / 86_400_000) + 1);
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const all = totals(db);
  const month = totals(db, monthStart);
  const bank = budgetBreakdown(db, cfg.procurement, now, sharesFrom(cfg.ledger)).available;
  const donated = (since: string) => (db.prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS s FROM ledger
    WHERE kind = 'income' AND source = 'donation' AND ts >= ?`).get(since) as { s: number }).s;
  const supporters = (db.prepare(`SELECT COUNT(*) AS n FROM ledger WHERE kind = 'income' AND source = 'donation'`).get() as { n: number }).n;
  const donatedMonth = donated(monthStart);
  const donatedAll = donated('0000');
  const jobs = db.prepare(`SELECT id, name, status, started, finished FROM jobs ORDER BY id DESC LIMIT 8`).all() as
    { id: number; name: string; status: string; started: string | null; finished: string | null }[];
  const jobCounts = db.prepare(`SELECT status, COUNT(*) AS n FROM jobs GROUP BY status`).all() as { status: string; n: number }[];
  const count = (s: string) => jobCounts.find(j => j.status === s)?.n ?? 0;
  const updates = readUpdates();
  const episodes = readEpisodes().sort((a, b) => b.date.localeCompare(a.date));
  const stages = [...new Set(caps.map(c => c.stage ?? 0))].sort((a, b) => a - b);
  const channelShare = all.expense ? Math.min(1, all.income / all.expense) : 0;

  const stat = (value: string, label: string, sub: string) =>
    `<div class="stat"><div class="stat-value">${value}</div><div class="stat-label">${esc(label)}</div><div class="stat-sub">${esc(sub)}</div></div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bootstrapped — live progress</title>
<meta name="description" content="An AI is building a humanoid robot that can build itself, starting from one 3D printer and $100 a month. Live scoreboard, roadmap and spending.">
<meta property="og:title" content="Bootstrapped — day ${day}">
<meta property="og:description" content="${passed.length}/${benchmarks.length} tasks passed · ${pct(closure(bom, have))} self-made · ${have.size}/${caps.length} steps done">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;700&family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet">
<style>
:root {
  --bg: #0e0f0d; --panel: #171915; --panel-2: #1f221c; --line: #2b2f27;
  --text: #ecebe4; --muted: #9a9b90; --accent: #ff6b1a; --accent-soft: rgba(255,107,26,.14);
  --ok: #7ad17a; --ok-soft: rgba(122,209,122,.13); --now: #ffc23d;
  --radius: 14px;
}
@media (prefers-color-scheme: light) {
  :root:not([data-theme="dark"]) {
    --bg: #f4f2ec; --panel: #ffffff; --panel-2: #f0eee6; --line: #dedbd0;
    --text: #1b1c18; --muted: #66675d; --accent: #e0560c; --accent-soft: rgba(224,86,12,.10);
    --ok: #2f8f3a; --ok-soft: rgba(47,143,58,.10); --now: #b07800;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text); }
body { font: 16px/1.55 "Space Grotesk", system-ui, sans-serif; -webkit-font-smoothing: antialiased; }
a { color: var(--accent); }
.wrap { max-width: 1040px; margin: 0 auto; padding: 0 16px; }
.mono { font-family: "JetBrains Mono", ui-monospace, monospace; }
header { padding: 40px 0 24px; border-bottom: 1px solid var(--line); }
.top { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; }
.brand { font-weight: 700; letter-spacing: .22em; font-size: 14px; }
.brand span { color: var(--accent); }
.day { font-family: "JetBrains Mono", monospace; font-size: 13px; color: var(--muted); }
h1 { font-size: clamp(30px, 6vw, 54px); line-height: 1.05; margin: 28px 0 12px; letter-spacing: -.02em; max-width: 16ch; }
.lede { color: var(--muted); max-width: 60ch; margin: 0 0 22px; font-size: 18px; }
.btn { display: inline-flex; align-items: center; gap: 8px; background: var(--accent); color: #fff; text-decoration: none;
  padding: 11px 18px; border-radius: 999px; font-weight: 700; font-size: 15px; }
.btn.ghost { background: transparent; color: var(--text); border: 1px solid var(--line); }
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 28px 0 8px; }
.stat { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 16px; }
.stat-value { font: 700 34px/1 "JetBrains Mono", monospace; letter-spacing: -.03em; }
.stat-label { margin-top: 8px; font-weight: 700; font-size: 14px; }
.stat-sub { color: var(--muted); font-size: 13px; }
section { padding: 36px 0; border-bottom: 1px solid var(--line); }
h2 { font-size: 13px; letter-spacing: .2em; text-transform: uppercase; color: var(--muted); margin: 0 0 18px; font-weight: 500; }
.focus { background: var(--accent-soft); border: 1px solid var(--accent); border-radius: var(--radius); padding: 18px 20px; }
.focus .tag { font: 700 12px "JetBrains Mono", monospace; color: var(--accent); letter-spacing: .1em; }
.focus h3 { margin: 6px 0 4px; font-size: 22px; }
.focus p { margin: 0; color: var(--muted); }
.road { display: grid; gap: 10px; }
.stage { display: grid; grid-template-columns: 74px 1fr; gap: 12px; align-items: start; }
.stage-n { font: 700 12px "JetBrains Mono", monospace; color: var(--muted); padding-top: 9px; }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chip { border: 1px solid var(--line); background: var(--panel); border-radius: 10px; padding: 7px 11px; font-size: 14px; }
.chip.done { border-color: var(--ok); background: var(--ok-soft); }
.chip.now { border-color: var(--now); }
.chip b { font: 700 11px "JetBrains Mono", monospace; margin-right: 6px; color: var(--muted); }
.chip.done b { color: var(--ok); } .chip.now b { color: var(--now); }
.board { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; align-items: start; }
.group { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 14px 16px; }
.group h3 { margin: 0 0 8px; font-size: 15px; display: flex; justify-content: space-between; }
.group h3 span { font: 400 13px "JetBrains Mono", monospace; color: var(--muted); }
.task { display: flex; gap: 10px; padding: 6px 0; border-top: 1px dashed var(--line); font-size: 14px; }
.task:first-of-type { border-top: 0; }
.tick { width: 18px; height: 18px; flex: none; border-radius: 50%; border: 2px solid var(--line); margin-top: 2px; }
.task.pass .tick { background: var(--ok); border-color: var(--ok); }
.task small { display: block; color: var(--muted); font-size: 12px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px; }
.rows { display: grid; gap: 0; }
.row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-top: 1px solid var(--line); font-size: 15px; }
.row:first-child { border-top: 0; }
.row .mono { white-space: nowrap; }
.bar { height: 8px; background: var(--panel-2); border-radius: 99px; overflow: hidden; margin: 12px 0 4px; }
.bar i { display: block; height: 100%; background: var(--accent); border-radius: 99px; }
.photo { width: 100%; aspect-ratio: 16/9; object-fit: cover; border-radius: 10px; display: block; background: var(--panel-2); }
.empty { color: var(--muted); font-size: 14px; }
.pill { font: 700 11px "JetBrains Mono", monospace; padding: 2px 8px; border-radius: 99px; border: 1px solid var(--line); text-transform: uppercase; }
.pill.done { color: var(--ok); border-color: var(--ok); } .pill.failed { color: var(--accent); border-color: var(--accent); }
.pill.running { color: var(--now); border-color: var(--now); }
.update { padding: 18px 0; border-top: 1px solid var(--line); }
.update:first-of-type { border-top: 0; padding-top: 0; }
.update time { font: 12px "JetBrains Mono", monospace; color: var(--muted); }
.update h3 { margin: 4px 0 8px; font-size: 20px; }
.update h4, .update h5 { margin: 14px 0 6px; }
.update p, .update li { color: var(--text); }
.update code { font-family: "JetBrains Mono", monospace; font-size: .9em; background: var(--panel-2); padding: 1px 5px; border-radius: 5px; }
details summary { cursor: pointer; color: var(--accent); font-weight: 700; margin-top: 6px; }
footer { padding: 30px 0 50px; color: var(--muted); font-size: 13px; }
@media (max-width: 760px) {
  .stats { grid-template-columns: repeat(2, 1fr); }
  .two { grid-template-columns: 1fr; }
  .stage { grid-template-columns: 1fr; gap: 6px; }
  .stage-n { padding-top: 0; }
  .stat-value { font-size: 28px; }
}
</style>
</head>
<body>
<header>
  <div class="wrap">
    <div class="top">
      <div class="brand">BOOT<span>STRAPPED</span></div>
      <div class="day">DAY ${day} · UPDATED ${esc(now.toISOString().slice(0, 16).replace('T', ' '))} UTC</div>
    </div>
    <h1>An AI is building a robot that can build itself.</h1>
    <p class="lede">It started with one 3D printer and $100 a month. The goal: a walking humanoid with a language-model brain that does real tasks at home and in the workshop, and builds the next robot itself. This page updates itself from the factory's database.</p>
    <div class="top" style="justify-content:flex-start">
      ${cfg.site.youtube_url ? `<a class="btn" href="${esc(cfg.site.youtube_url)}" target="_blank" rel="noopener">▶ Watch on YouTube</a>` : `<span class="btn ghost">YouTube channel coming soon</span>`}
      ${cfg.site.donate_url ? `<a class="btn ghost" href="${esc(cfg.site.donate_url)}" target="_blank" rel="noopener">♥ Back the build</a>` : ''}
    </div>
    <div class="stats">
      ${stat(`${passed.length}<span style="color:var(--muted);font-size:.55em">/${benchmarks.length}</span>`, 'Tasks passed', 'stand, walk, dishes, laundry, build robot #2…')}
      ${stat(pct(closure(bom, have)), 'Self-made', `of its own parts (max ${pct(closureCeiling(bom))})`)}
      ${stat(`${have.size}<span style="color:var(--muted);font-size:.55em">/${caps.length}</span>`, 'Steps done', 'on the road to robot #2')}
      ${stat(money(all.expense), 'Spent so far', `${pct(channelShare)} paid back by the channel`)}
    </div>
  </div>
</header>

<main class="wrap">
  <section>
    <h2>Working on now</h2>
    ${focus.map(c => `<div class="focus"><div class="tag">STEP ${c.stage ?? 0} · ${c.status === 'in_progress' ? 'IN PROGRESS' : 'UP NEXT'}</div><h3>${esc(c.name)}</h3>${c.test_article ? `<p>Done when: ${esc(c.test_article)}</p>` : ''}</div>`).join('')}
  </section>

  <section>
    <h2>The scoreboard</h2>
    <div class="board">
      ${Object.entries(GROUPS).map(([g, label]) => {
        const items = benchmarks.filter(b => (b.group ?? 'body') === g);
        if (!items.length) return '';
        const ok = items.filter(b => b.requires.every(r => have.has(r))).length;
        return `<div class="group"><h3>${esc(label)} <span>${ok}/${items.length}</span></h3>${items.map(b => {
          const pass = b.requires.every(r => have.has(r));
          return `<div class="task${pass ? ' pass' : ''}"><div class="tick" aria-label="${pass ? 'passed' : 'not yet'}"></div><div>${esc(b.name)}<small>${esc(b.spec)}</small></div></div>`;
        }).join('')}</div>`;
      }).join('')}
    </div>
  </section>

  <section>
    <h2>The road to robot #2</h2>
    <div class="road">
      ${stages.map(s => `<div class="stage"><div class="stage-n">STEP ${s}</div><div class="chips">${caps.filter(c => (c.stage ?? 0) === s).map(c =>
        `<span class="chip ${statusLabel(c)}"><b>${statusLabel(c).toUpperCase()}</b>${esc(c.name.split(' (')[0].split(' — ')[0])}</span>`).join('')}</div></div>`).join('')}
    </div>
  </section>

  <section>
    <div class="two">
      <div class="card">
        <h2>The workshop</h2>
        ${opts.hasPhoto ? `<img class="photo" src="latest.jpg?v=${now.getTime()}" alt="Latest printer camera frame: ${esc(opts.hasPhoto.job.name)}"><p class="empty">Latest camera frame · ${esc(opts.hasPhoto.job.name)}</p>` : `<p class="empty">Printer camera frames appear here once the first job runs.</p>`}
        <div class="rows" style="margin-top:10px">
          ${jobs.length ? jobs.map(j => `<div class="row"><span>${esc(j.name)}</span><span class="pill ${esc(j.status)}">${esc(j.status)}</span></div>`).join('') : `<p class="empty">No print jobs yet.</p>`}
        </div>
        <p class="empty mono">${count('done')} printed · ${count('failed')} failed · ${count('queued')} queued</p>
      </div>
      <div class="card">
        <h2>The money</h2>
        <div class="rows">
          <div class="row"><span>Base budget</span><span class="mono">${money(cfg.procurement.monthly_budget * 100)}/mo</span></div>
          <div class="row"><span>Backed by viewers this month</span><span class="mono">${money(donatedMonth)}</span></div>
          <div class="row"><span>Channel earned this month</span><span class="mono">${money(month.income - donatedMonth)}</span></div>
          <div class="row"><span>Spent this month</span><span class="mono">${money(month.expense)}</span></div>
          <div class="row"><span>Left to spend on parts</span><span class="mono">${money(Math.max(0, bank))}</span></div>
          <div class="row"><span>Spent all time</span><span class="mono">${money(all.expense)}</span></div>
          <div class="row"><span>Backed all time${supporters ? ` · ${supporters} ${supporters === 1 ? 'gift' : 'gifts'}` : ''}</span><span class="mono">${money(donatedAll)}</span></div>
        </div>
        <div class="bar"><i style="width:${Math.round(channelShare * 100)}%"></i></div>
        <p class="empty">Viewers and the channel have paid for ${pct(channelShare)} of the build. <strong>100% of support buys parts and tools</strong> for the robot and its factory, on top of the $${cfg.procurement.monthly_budget} base, and every dollar shows up here.</p>
        ${cfg.site.donate_url ? `<p><a class="btn" href="${esc(cfg.site.donate_url)}" target="_blank" rel="noopener">♥ Back the build</a></p>` : ''}
        <p class="empty" style="font-size:12px">A personal project, not a charity: support isn't tax-deductible.</p>
      </div>
    </div>
  </section>

  <section>
    <h2>Updates</h2>
    ${updates.length ? updates.slice(0, 12).map((u, i) => `<article class="update"><time>${esc(u.date)}</time><h3>${esc(u.title)}</h3>${
      i < 2 ? markdown(u.body) : `${u.summary ? `<p>${esc(u.summary)}</p>` : ''}<details><summary>Read</summary>${markdown(u.body)}</details>`}</article>`).join('')
      : `<p class="empty">The first update is coming soon.</p>`}
  </section>

  ${episodes.length ? `<section><h2>Episodes</h2><div class="rows">${episodes.map(e =>
    `<div class="row"><a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a><span class="mono empty">${esc(e.date)}</span></div>`).join('')}</div></section>` : ''}
</main>

<footer class="wrap">
  <p>Numbers on this page come straight from the factory's database: nothing is typed in by hand. An AI agent team designs and runs the factory; Matt builds, films and narrates. Safety rules: the robot gets no weapons, has hardware e-stops and force limits, and spending is capped and logged.</p>
  ${cfg.site.source_url ? `<p><strong>Spotted a flaw or have an idea?</strong> <a href="${esc(cfg.site.source_url)}/issues/new" target="_blank" rel="noopener">Suggest it on GitHub</a> or comment on a video. The AI team reads every comment each week and acts on the good ones.</p>` : ''}
  <p>${cfg.site.source_url ? `Everything is open: <a href="${esc(cfg.site.source_url)}" target="_blank" rel="noopener">code, designs and the agents' notes on GitHub</a> (code MIT, designs CC BY-SA 4.0). ` : ''}${cfg.site.contact_email ? `Contact: <a href="mailto:${esc(cfg.site.contact_email)}">${esc(cfg.site.contact_email)}</a>` : ''}</p>
</footer>
</body>
</html>
`;
}

/** Build site/dist. Returns whether the page changed since the last build. */
export function buildSite(db: DB, cfg: ForgeConfig): { file: string; changed: boolean } {
  fs.mkdirSync(DIST(), { recursive: true });
  const photo = latestFrame(db);
  const html = renderPage(db, cfg, { hasPhoto: photo });
  const file = path.join(DIST(), 'index.html');
  // Compare without the timestamp lines so "changed" means real content changed.
  const strip = (s: string) => s.replace(/UPDATED [^<]*UTC/, '').replace(/latest\.jpg\?v=\d+/, '');
  const hash = (s: string) => crypto.createHash('sha256').update(strip(s)).digest('hex');
  const before = fs.existsSync(file) ? hash(fs.readFileSync(file, 'utf8')) : '';
  fs.writeFileSync(file, html);
  return { file, changed: before !== hash(html) };
}
