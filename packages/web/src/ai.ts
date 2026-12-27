import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { type AiConfig, type ChatExtra, type ChatMessage, chat } from '@wutdo/core';
import type { Settings } from './settings';

const LONG_MS = 5 * 60_000; // a local model can think for minutes; CapacitorHttp gives up after 10 s by default

/** A fetch for the app's WebView: the AI server sends no CORS headers (and may be plain http), so go through native HTTP. */
const nativeFetch: typeof fetch = async (url, init) => {
  const res = await CapacitorHttp.request({ url: String(url), method: init?.method, headers: init?.headers as Record<string, string>, data: JSON.parse(String(init?.body)), responseType: 'text', connectTimeout: LONG_MS, readTimeout: LONG_MS });
  // Capacitor parses a JSON reply whatever responseType says.
  return new Response(typeof res.data === 'string' ? res.data : JSON.stringify(res.data), { status: res.status });
};

export const aiConfig = (s: Settings): AiConfig => ({ baseUrl: s.ai.baseUrl, apiKey: s.ai.apiKey, model: s.ai.model });

/** The hub's own model, for the web app: the hub fills in the real key and model name, and the login cookie authorizes the call. */
export const hubAiConfig: Settings['ai'] = { baseUrl: '/api/v1/ai/hub', apiKey: 'session', model: 'hub' };

export interface AiRequest { messages: ChatMessage[]; trimmed: boolean; at: Date; ms?: number }
/** The latest request, shown on the AI prompts page so it is clear what the model was given. */
export let lastAiRequest: AiRequest | undefined;

export async function ask(cfg: AiConfig, messages: ChatMessage[], trimmed: boolean, extra?: ChatExtra): Promise<string> {
  const started = Date.now();
  lastAiRequest = { messages, trimmed, at: new Date() };
  const reply = await chat(cfg, messages, Capacitor.isNativePlatform() ? nativeFetch : undefined, extra);
  lastAiRequest.ms = Date.now() - started;
  return reply;
}
