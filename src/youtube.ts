// YouTube channel analytics for the analyst (and through it, the producer).
//
// Two ways in:
//  1. API sync (daily, automatic): YouTube Analytics + Data API, read-only, with a refresh token
//     from a one-time `forge youtube auth` sign-in. Needs YT_CLIENT_ID / YT_CLIENT_SECRET from a
//     Google Cloud OAuth client (Desktop app). Token stored in state/youtube-token.json.
//  2. CSV import: YouTube Studio → Analytics → Advanced mode → Export → "Table data.csv".
//     This also carries impressions and click-through rate, which the API does not expose.
import fs from 'node:fs';
import http from 'node:http';
import { p } from './config.ts';
import type { DB } from './db.ts';
import { logEvent } from './db.ts';

const TOKEN_FILE = () => p('state', 'youtube-token.json');
const REDIRECT_PORT = 8789;
const REDIRECT = `http://127.0.0.1:${REDIRECT_PORT}`;
const SCOPES = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/yt-analytics-monetary.readonly',   // revenue, once monetised
];

const client = () => {
  const id = process.env.YT_CLIENT_ID, secret = process.env.YT_CLIENT_SECRET;
  if (!id || !secret) throw new Error('Set YT_CLIENT_ID and YT_CLIENT_SECRET in .env (Google Cloud → Credentials → OAuth client, type Desktop app; enable YouTube Data API v3 and YouTube Analytics API)');
  return { id, secret };
};

export const youtubeConfigured = () => fs.existsSync(TOKEN_FILE()) && !!process.env.YT_CLIENT_ID;

/** One-time sign-in: prints a Google URL, catches the redirect on localhost, stores the refresh token. */
export async function authorize(): Promise<void> {
  const { id, secret } = client();
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: id, redirect_uri: REDIRECT, response_type: 'code', scope: SCOPES.join(' '),
    access_type: 'offline', prompt: 'consent',
  });
  console.log(`Open this URL, sign in with the account that owns the Bootstrapped channel, and pick the channel:\n\n${url}\n`);
  const code = await new Promise<string>((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const q = new URL(req.url ?? '/', REDIRECT).searchParams;
      res.writeHead(200, { 'Content-Type': 'text/plain' }).end(q.get('code') ? 'Bootstrapped: YouTube connected. You can close this tab.' : `Error: ${q.get('error')}`);
      server.close();
      q.get('code') ? resolve(q.get('code')!) : reject(new Error(q.get('error') ?? 'no code'));
    }).listen(REDIRECT_PORT, '127.0.0.1');
    setTimeout(() => { server.close(); reject(new Error('timed out after 5 minutes')); }, 5 * 60_000);
  });
  const tok = await tokenRequest({ code, client_id: id, client_secret: secret, redirect_uri: REDIRECT, grant_type: 'authorization_code' });
  if (!tok.refresh_token) throw new Error('Google returned no refresh token; remove the app at myaccount.google.com/permissions and retry');
  fs.writeFileSync(TOKEN_FILE(), JSON.stringify({ refresh_token: tok.refresh_token, created: new Date().toISOString() }, null, 2));
  console.log('Connected. Stored the refresh token in state/youtube-token.json (never committed).');
}

async function tokenRequest(body: Record<string, string>): Promise<{ access_token: string; refresh_token?: string }> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Google token request failed: HTTP ${res.status} ${await res.text()}`);
  return res.json() as Promise<{ access_token: string; refresh_token?: string }>;
}

export async function accessToken(): Promise<string> {
  const { id, secret } = client();
  const { refresh_token } = JSON.parse(fs.readFileSync(TOKEN_FILE(), 'utf8'));
  return (await tokenRequest({ refresh_token, client_id: id, client_secret: secret, grant_type: 'refresh_token' })).access_token;
}

interface Report { columnHeaders: { name: string }[]; rows?: (string | number)[][] }

async function get<T>(token: string, url: string): Promise<T> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`YouTube API ${new URL(url).pathname}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json() as Promise<T>;
}

const report = (token: string, q: Record<string, string>) =>
  get<Report>(token, 'https://youtubeanalytics.googleapis.com/v2/reports?' + new URLSearchParams({ ids: 'channel==MINE', ...q }));

/** Rows as objects keyed by column name. */
const rowsOf = (r: Report) => (r.rows ?? []).map(row => Object.fromEntries(r.columnHeaders.map((h, i) => [h.name, row[i]])));

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Pull the last `days` days of channel analytics into the database. */
export async function syncYoutube(db: DB, days = 90): Promise<{ days: number; videos: number; revenue: boolean }> {
  const token = await accessToken();
  const end = new Date(Date.now() - 86_400_000);             // analytics lag ~1 day
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const range = { startDate: ymd(start), endDate: ymd(end) };
  const core = 'views,estimatedMinutesWatched,averageViewPercentage,subscribersGained,subscribersLost,likes,comments,shares';

  // Revenue only exists for monetised channels; try it, fall back without.
  let revenue = true;
  let daily: Record<string, string | number>[];
  try { daily = rowsOf(await report(token, { ...range, dimensions: 'day', metrics: `${core},estimatedRevenue`, sort: 'day' })); }
  catch { revenue = false; daily = rowsOf(await report(token, { ...range, dimensions: 'day', metrics: core, sort: 'day' })); }

  const upDay = db.prepare(`INSERT INTO yt_daily(date, views, watch_minutes, avg_view_pct, subs_gained, subs_lost, likes, comments, shares, revenue_cents, fetched)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now')) ON CONFLICT(date) DO UPDATE SET views=excluded.views, watch_minutes=excluded.watch_minutes,
    avg_view_pct=excluded.avg_view_pct, subs_gained=excluded.subs_gained, subs_lost=excluded.subs_lost, likes=excluded.likes,
    comments=excluded.comments, shares=excluded.shares, revenue_cents=excluded.revenue_cents, fetched=excluded.fetched`);
  for (const d of daily) upDay.run(String(d.day), Number(d.views), Number(d.estimatedMinutesWatched), Number(d.averageViewPercentage),
    Number(d.subscribersGained), Number(d.subscribersLost), Number(d.likes), Number(d.comments), Number(d.shares),
    revenue ? Math.round(Number(d.estimatedRevenue ?? 0) * 100) : null);

  // Per-video totals over the window (top 50 by views), then titles/publish dates from the Data API.
  const vids = rowsOf(await report(token, { ...range, dimensions: 'video', sort: '-views', maxResults: '50',
    metrics: `views,estimatedMinutesWatched,averageViewPercentage,subscribersGained,likes,comments${revenue ? ',estimatedRevenue' : ''}` }));
  const meta = new Map<string, { title: string; published: string; seconds: number }>();
  for (let i = 0; i < vids.length; i += 50) {
    const ids = vids.slice(i, i + 50).map(v => String(v.video)).join(',');
    const r = await get<{ items: { id: string; snippet: { title: string; publishedAt: string }; contentDetails: { duration: string } }[] }>(
      token, `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${ids}`);
    for (const it of r.items ?? []) meta.set(it.id, { title: it.snippet.title, published: it.snippet.publishedAt, seconds: isoSeconds(it.contentDetails.duration) });
  }
  const upVid = db.prepare(`INSERT INTO yt_videos(video_id, title, published, is_short, views, watch_minutes, avg_view_pct, subs_gained, likes, comments, revenue_cents, source, fetched)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'api', datetime('now')) ON CONFLICT(video_id) DO UPDATE SET title=excluded.title, published=excluded.published,
    is_short=excluded.is_short, views=excluded.views, watch_minutes=excluded.watch_minutes, avg_view_pct=excluded.avg_view_pct,
    subs_gained=excluded.subs_gained, likes=excluded.likes, comments=excluded.comments, revenue_cents=excluded.revenue_cents, source='api', fetched=excluded.fetched`);
  for (const v of vids) {
    const m = meta.get(String(v.video));
    upVid.run(String(v.video), m?.title ?? null, m?.published ?? null, m ? (m.seconds <= 180 ? 1 : 0) : null,
      Number(v.views), Number(v.estimatedMinutesWatched), Number(v.averageViewPercentage), Number(v.subscribersGained),
      Number(v.likes), Number(v.comments), revenue ? Math.round(Number(v.estimatedRevenue ?? 0) * 100) : null);
  }

  // Where views come from (last 28 days).
  const t28 = { startDate: ymd(new Date(end.getTime() - 27 * 86_400_000)), endDate: ymd(end) };
  const traffic = rowsOf(await report(token, { ...t28, dimensions: 'insightTrafficSourceType', metrics: 'views,estimatedMinutesWatched', sort: '-views' }));
  const upT = db.prepare(`INSERT INTO yt_traffic(period_end, source_type, views, watch_minutes) VALUES (?, ?, ?, ?)
    ON CONFLICT(period_end, source_type) DO UPDATE SET views=excluded.views, watch_minutes=excluded.watch_minutes`);
  for (const t of traffic) upT.run(t28.endDate, String(t.insightTrafficSourceType), Number(t.views), Number(t.estimatedMinutesWatched));

  logEvent(db, 'youtube.synced', null, { days: daily.length, videos: vids.length, revenue });
  return { days: daily.length, videos: vids.length, revenue };
}

/** ISO 8601 duration (PT1M30S) → seconds. Shorts are ≤ 3 minutes. */
export function isoSeconds(d: string): number {
  const m = d.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (Number(m[1] ?? 0) * 86400) + (Number(m[2] ?? 0) * 3600) + (Number(m[3] ?? 0) * 60) + Number(m[4] ?? 0);
}

/** Minimal CSV parser (quoted fields, commas, newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') q = false;
      else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(f => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(f => f !== '')) rows.push(row);
  return rows;
}

/**
 * Import YouTube Studio's "Table data.csv" (Content dimension). Column names vary by the
 * metrics chosen in Studio, so they are matched loosely. Returns rows imported.
 */
export function importStudioCsv(db: DB, file: string): number {
  const [header, ...rows] = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const col = (...names: RegExp[]) => header.findIndex(h => names.some(n => n.test(h.trim())));
  const ix = {
    id: col(/^content$/i, /^video$/i), title: col(/video title/i), published: col(/publish time/i, /published/i),
    duration: col(/^duration$/i), views: col(/^views$/i), hours: col(/watch time \(hours\)/i), avgPct: col(/average percentage viewed/i),
    subs: col(/^subscribers$/i, /subscribers gained/i), likes: col(/^likes$/i), comments: col(/comments added/i, /^comments$/i),
    impressions: col(/^impressions$/i), ctr: col(/click-through rate/i), revenue: col(/estimated revenue/i, /your estimated revenue/i),
  };
  if (ix.id < 0 || ix.views < 0) throw new Error('CSV needs at least the Content and Views columns (Studio → Advanced mode → Content tab → Export → CSV)');
  const num = (r: string[], i: number) => (i < 0 || r[i] === '' || r[i] === undefined ? null : Number(String(r[i]).replace(/[,%$]/g, '')));
  const up = db.prepare(`INSERT INTO yt_videos(video_id, title, published, is_short, views, watch_minutes, avg_view_pct, subs_gained, likes, comments, impressions, ctr_pct, revenue_cents, source, fetched)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'csv', datetime('now')) ON CONFLICT(video_id) DO UPDATE SET
    title=COALESCE(excluded.title, yt_videos.title), published=COALESCE(excluded.published, yt_videos.published),
    is_short=COALESCE(excluded.is_short, yt_videos.is_short), views=excluded.views,
    watch_minutes=COALESCE(excluded.watch_minutes, yt_videos.watch_minutes), avg_view_pct=COALESCE(excluded.avg_view_pct, yt_videos.avg_view_pct),
    subs_gained=COALESCE(excluded.subs_gained, yt_videos.subs_gained), likes=COALESCE(excluded.likes, yt_videos.likes),
    comments=COALESCE(excluded.comments, yt_videos.comments), impressions=COALESCE(excluded.impressions, yt_videos.impressions),
    ctr_pct=COALESCE(excluded.ctr_pct, yt_videos.ctr_pct), revenue_cents=COALESCE(excluded.revenue_cents, yt_videos.revenue_cents), fetched=excluded.fetched`);
  let n = 0;
  for (const r of rows) {
    const id = r[ix.id]?.trim();
    if (!id || /^total$/i.test(id)) continue;
    const dur = num(r, ix.duration);
    const hours = num(r, ix.hours);
    const rev = num(r, ix.revenue);
    up.run(id, ix.title >= 0 ? r[ix.title] : null, ix.published >= 0 ? r[ix.published] : null, dur == null ? null : (dur <= 180 ? 1 : 0),
      num(r, ix.views), hours == null ? null : Math.round(hours * 60), num(r, ix.avgPct), num(r, ix.subs), num(r, ix.likes),
      num(r, ix.comments), num(r, ix.impressions), num(r, ix.ctr), rev == null ? null : Math.round(rev * 100));
    n++;
  }
  logEvent(db, 'youtube.csv_imported', null, { rows: n });
  return n;
}

/** Channel picture for the analyst: last 28 days vs the 28 before, top and bottom videos, traffic. */
export function channelSummary(db: DB) {
  const window = (fromDaysAgo: number, toDaysAgo: number) => db.prepare(`SELECT COUNT(*) AS days,
      COALESCE(SUM(views),0) AS views, COALESCE(SUM(watch_minutes),0) AS watch_minutes,
      COALESCE(SUM(subs_gained),0) - COALESCE(SUM(subs_lost),0) AS net_subs, ROUND(AVG(avg_view_pct),1) AS avg_view_pct,
      COALESCE(SUM(likes),0) AS likes, COALESCE(SUM(comments),0) AS comments, COALESCE(SUM(shares),0) AS shares,
      SUM(revenue_cents) AS revenue_cents
    FROM yt_daily WHERE date > date('now', ?) AND date <= date('now', ?)`).get(`-${fromDaysAgo} days`, `-${toDaysAgo} days`);
  const videos = db.prepare(`SELECT video_id, title, published, is_short, views, watch_minutes, avg_view_pct, subs_gained,
      impressions, ctr_pct, revenue_cents FROM yt_videos ORDER BY views DESC`).all() as Record<string, unknown>[];
  return {
    has_data: videos.length > 0 || (db.prepare(`SELECT COUNT(*) AS n FROM yt_daily`).get() as { n: number }).n > 0,
    last_28_days: window(28, 0),
    previous_28_days: window(56, 28),
    top_videos: videos.slice(0, 10),
    weakest_videos: videos.length > 10 ? videos.slice(-5) : [],
    shorts_vs_long: db.prepare(`SELECT is_short, COUNT(*) AS videos, SUM(views) AS views, ROUND(AVG(avg_view_pct),1) AS avg_view_pct,
      SUM(subs_gained) AS subs FROM yt_videos WHERE is_short IS NOT NULL GROUP BY is_short`).all(),
    traffic_sources_28d: db.prepare(`SELECT source_type, views, watch_minutes FROM yt_traffic
      WHERE period_end = (SELECT MAX(period_end) FROM yt_traffic) ORDER BY views DESC`).all(),
  };
}
