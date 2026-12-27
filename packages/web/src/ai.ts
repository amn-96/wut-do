import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { type ChatExtra, type ChatMessage, chat } from '@wutdo/core';
import type { HubAddress } from './hubLink';
import type { Settings } from './settings';

const CONNECT_MS = 5_000;
const LONG_MS = 5 * 60_000; // a local model can think for minutes; CapacitorHttp gives up after 10 s by default

/** A fetch for the app's WebView: the AI server sends no CORS headers (and may be plain http), so go through native HTTP. */
const nativeFetch = (connectTimeout: number): typeof fetch => async (url, init) => {
  const res = await CapacitorHttp.request({ url: String(url), method: init?.method, headers: init?.headers as Record<string, string>, data: JSON.parse(String(init?.body)), responseType: 'text', connectTimeout, readTimeout: LONG_MS });
  // Capacitor parses a JSON reply whatever responseType says.
  return new Response(typeof res.data === 'string' ? res.data : JSON.stringify(res.data), { status: res.status });
};

/** The hub's own model: the hub fills in the real key and model name. The web app has no key and is let in by its login cookie, but `aiConfigured` wants one. */
export const hubAiConfig = ({ url, key }: HubAddress): Settings['ai'] => ({ baseUrl: `${url}/api/v1/ai/hub`, apiKey: key || 'session', model: 'hub' });

/** Whether the hub answers. A 5xx is the proxy in front of it speaking for a hub that is down. */
export const hubReached = ({ url, key }: HubAddress) =>
  fetch(`${url}/api/v1/health`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(CONNECT_MS) }).then((res) => res.status < 500, () => false);

/** `viaHub`: the request went through the hub, not from the device to the model. */
export interface AiRequest { messages: ChatMessage[]; trimmed: boolean; viaHub: boolean; at: Date; ms?: number }
/** The latest request, shown on the AI prompts page so it is clear what the model was given. */
export let lastAiRequest: AiRequest | undefined;

/** With `ai.hub` set, the hub is used while it answers. Once it has the request there is no second try, so a slow model is never asked twice. */
export async function ask({ hub, ...direct }: Settings['ai'], messages: ChatMessage[], trimmed: boolean, extra?: ChatExtra): Promise<string> {
  const started = Date.now();
  const viaHub = !!hub && (await hubReached(hub));
  const request: AiRequest = (lastAiRequest = { messages, trimmed, viaHub, at: new Date(started) });
  const cfg = viaHub ? hubAiConfig(hub) : direct;
  const reply = await chat(cfg, messages, Capacitor.isNativePlatform() ? nativeFetch(hub ? CONNECT_MS : LONG_MS) : undefined, extra);
  request.ms = Date.now() - started;
  return reply;
}
