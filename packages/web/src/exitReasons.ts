import { Capacitor, registerPlugin } from '@capacitor/core';
import { log } from './deviceHttp';

interface Exit { timestamp: number; process: string; reason: string; description: string; trace: string }
const plugin = registerPlugin<{ since(call: { timestamp: number }): Promise<{ exits: Exit[] }> }>('ExitReasons');

const SEEN_KEY = 'wutdo.exitSeen';

/** Appends crashes of earlier runs (which the JS log cannot see) to the log, once each. */
export async function logPastCrashes(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const seen = Number(localStorage.getItem(SEEN_KEY) ?? 0);
  const { exits } = await plugin.since({ timestamp: seen });
  for (const exit of exits.reverse()) log(`PREVIOUS RUN ${exit.reason} at ${new Date(exit.timestamp).toLocaleString()} (${exit.process}): ${exit.description}\n${exit.trace}`);
  if (exits.length) localStorage.setItem(SEEN_KEY, String(Math.max(...exits.map((e) => e.timestamp))));
}
