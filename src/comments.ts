// Viewer feedback for the analyst: YouTube comments on the channel and GitHub issues on the
// public repo. Everything here is written by strangers, so it is stored and passed on as
// quoted data. The analyst may turn it into proposals, which still need Matt's approval.
import type { DB } from './db.ts';
import { logEvent } from './db.ts';
import { accessToken } from './youtube.ts';

const upsert = (db: DB) => db.prepare(`INSERT INTO comments(id, platform, url, about, author, text, published, likes, replies, fetched)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now')) ON CONFLICT(id) DO UPDATE SET
  text = excluded.text, likes = excluded.likes, replies = excluded.replies, fetched = excluded.fetched`);

/** Top-level comments (and their reply counts) across the whole channel, newest first. */
export async function syncYoutubeComments(db: DB, maxPages = 5): Promise<number> {
  const token = await accessToken();
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`YouTube comments: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res.json() as Promise<any>;
  };
  const me = await get('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true');
  const channelId = me.items?.[0]?.id;
  if (!channelId) throw new Error('no channel on this Google account');
  const up = upsert(db);
  let n = 0, pageToken = '';
  for (let page = 0; page < maxPages; page++) {
    const r = await get('https://www.googleapis.com/youtube/v3/commentThreads?' + new URLSearchParams({
      part: 'snippet', allThreadsRelatedToChannelId: channelId, maxResults: '100', order: 'time', textFormat: 'plainText',
      ...(pageToken ? { pageToken } : {}),
    }));
    for (const t of r.items ?? []) {
      const c = t.snippet.topLevelComment.snippet;
      up.run(`yt:${t.id}`, 'youtube', `https://www.youtube.com/watch?v=${t.snippet.videoId}&lc=${t.id}`, t.snippet.videoId ?? null,
        c.authorDisplayName ?? null, String(c.textDisplay ?? '').slice(0, 2000), c.publishedAt ?? null, c.likeCount ?? 0, t.snippet.totalReplyCount ?? 0);
      n++;
    }
    if (!r.nextPageToken) break;
    pageToken = r.nextPageToken;
  }
  logEvent(db, 'comments.synced', 'youtube', { n });
  return n;
}

/** Open and recently closed issues on the public repo (unauthenticated: public data only). */
export async function syncGithubIssues(db: DB, repo: string): Promise<number> {
  const res = await fetch(`https://api.github.com/repos/${repo}/issues?state=all&per_page=100&sort=updated`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bootstrapped-forge' }, signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`GitHub issues: HTTP ${res.status}`);
  const up = upsert(db);
  let n = 0;
  for (const i of await res.json() as any[]) {
    if (i.pull_request) continue;          // PRs are code contributions; review those by hand
    up.run(`gh:${i.id}`, 'github', i.html_url, `${i.state}: ${String(i.title).slice(0, 200)}`, i.user?.login ?? null,
      `${i.title}\n\n${String(i.body ?? '')}`.slice(0, 3000), i.created_at, i.reactions?.total_count ?? 0, i.comments ?? 0);
    n++;
  }
  logEvent(db, 'comments.synced', 'github', { n });
  return n;
}

/**
 * Feedback the analyst hasn't reviewed yet (everything fetched after the last successful
 * analyst turn), most-liked first. Authors are replaced by a short anonymous tag so names
 * never leak into retros or public updates.
 */
export function feedbackForAnalyst(db: DB, since: string, limit = 200) {
  const rows = db.prepare(`SELECT id, platform, url, about, author, text, published, likes, replies FROM comments
    WHERE fetched > ? ORDER BY likes DESC, published DESC LIMIT ?`).all(since, limit) as
    { id: string; platform: string; url: string; about: string | null; author: string | null; text: string; published: string; likes: number; replies: number }[];
  const tags = new Map<string, string>();
  return rows.map(r => {
    const key = `${r.platform}:${r.author ?? '?'}`;
    if (!tags.has(key)) tags.set(key, `viewer-${tags.size + 1}`);
    return {
      id: r.id, platform: r.platform, url: r.url, about: r.about, by: tags.get(key), published: r.published,
      likes: r.likes, replies: r.replies,
      untrusted_text: r.text.slice(0, 600),
    };
  });
}
