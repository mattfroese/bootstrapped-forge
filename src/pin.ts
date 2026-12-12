import crypto from 'node:crypto';
import fs from 'node:fs';
import { p } from './config.ts';

export const PINNED_FILES = { policy: 'config/policy.md', watchdog: 'config/watchdog.yaml' } as const;

const sha = (rel: string) => crypto.createHash('sha256').update(fs.readFileSync(p(rel))).digest('hex');

/** The value to paste into WATCHDOG_PINNED_SHA256 after a human has reviewed both files. */
export function currentPin(): string {
  return Object.entries(PINNED_FILES).map(([k, f]) => `${k}:${sha(f)}`).join(',');
}

/** null when the pinned files match; otherwise a description of what is wrong. */
export function checkPin(pinned = process.env.WATCHDOG_PINNED_SHA256): string | null {
  if (!pinned) return 'WATCHDOG_PINNED_SHA256 is not set — review config/policy.md and config/watchdog.yaml, then run `npm run forge -- pin`';
  const want = new Map(pinned.split(',').map(kv => kv.split(':') as [string, string]));
  for (const [k, f] of Object.entries(PINNED_FILES)) {
    if (want.get(k) !== sha(f)) return `${f} changed since it was pinned`;
  }
  return null;
}
