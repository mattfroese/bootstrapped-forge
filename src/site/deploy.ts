// Publish site/dist to the GitHub Pages repo. Keeps its own clone in state/site-repo and
// pushes only when the page content changed. Uses the machine's git credentials (HTTPS).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { p } from '../config.ts';
import { DIST } from './build.ts';

const run = promisify(execFile);
const REPO_DIR = () => p('state', 'site-repo');

async function git(args: string[], cwd = REPO_DIR()): Promise<string> {
  const { stdout } = await run('git', args, { cwd, timeout: 120_000 });
  return stdout.trim();
}

const README = `# Bootstrapped — live progress

An AI agent team is building a walking humanoid robot that can do real-world tasks and build
itself, starting from one 3D printer and $100 a month. This repo is the public status page,
regenerated automatically from the factory's database.

**Page:** https://mattfroese.github.io/bootstrapped/
`;

/** Returns the pushed commit, or null if nothing changed. */
export async function deploySite(repoUrl: string): Promise<string | null> {
  if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\.git$/.test(repoUrl)) throw new Error(`site.repo_url must be an https GitHub .git URL, got ${repoUrl}`);
  const dir = REPO_DIR();
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(dir, { recursive: true });
    await git(['init', '-b', 'main']);
    await git(['remote', 'add', 'origin', repoUrl]);
    // Pick up whatever is already published (empty on the very first deploy).
    try { await git(['pull', 'origin', 'main']); } catch { /* empty remote */ }
  }

  for (const f of ['index.html', 'latest.jpg']) {
    const src = path.join(DIST(), f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, '.nojekyll'), '');
  fs.writeFileSync(path.join(dir, 'README.md'), README);

  await git(['add', '-A']);
  // Ignore a change that is only the "updated" timestamp / image cache-buster.
  const diff = await git(['diff', '--cached', '-U0', '--', 'index.html']);
  const meaningful = diff.split('\n').filter(l => /^[+-](?![+-])/.test(l))
    .some(l => !/UPDATED [^<]*UTC|latest\.jpg\?v=\d+/.test(l));
  const others = (await git(['diff', '--cached', '--name-only'])).split('\n').filter(f => f && f !== 'index.html');
  if (!meaningful && !others.length) {
    await git(['reset', '-q']);
    await git(['checkout', '--', '.']).catch(() => {});
    return null;
  }
  await git(['commit', '-q', '-m', `Status update ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`]);
  await git(['push', '-q', '-u', 'origin', 'main']);
  return git(['rev-parse', '--short', 'HEAD']);
}
