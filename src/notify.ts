import type { ForgeConfig } from './config.ts';

/** Push to your phone through ntfy.sh. Silently does nothing when no topic is configured. */
export async function notify(topic: string | undefined, title: string, body: string, priority: 1 | 2 | 3 | 4 | 5 = 3): Promise<void> {
  if (!topic) return;
  try {
    await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
      method: 'POST', body,
      headers: { Title: title, Priority: String(priority), Tags: priority >= 5 ? 'rotating_light' : 'factory' },
      signal: AbortSignal.timeout(8000),
    });
  } catch (err) {
    console.error('notify failed:', (err as Error).message);
  }
}

export const topicFrom = (cfg: ForgeConfig) => process.env[cfg.notify.ntfy_topic_env];
