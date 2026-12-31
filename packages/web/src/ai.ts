import { CapacitorHttp, Capacitor } from '@capacitor/core';
import { type ChatExtra, type ChatMessage, chat, embed, fetchHub } from '@wutdo/core';
import type { HubAddress } from './hubLink';
import type { Settings } from './settings';

const CONNECT_MS = 5_000;
const LONG_MS = 5 * 60_000; // a local model can think for minutes; CapacitorHttp gives up after 10 s by default

/** A fetch for the app's WebView: the AI server sends no CORS headers (and may be plain http), so go through native HTTP. */
const nativeFetch: typeof fetch = async (url, init) => {
  const res = await CapacitorHttp.request({ url: String(url), method: init?.method, headers: init?.headers as Record<string, string>, data: JSON.parse(String(init?.body)), responseType: 'text', connectTimeout: CONNECT_MS, readTimeout: LONG_MS });
  // Capacitor parses a JSON reply whatever responseType says.
  return new Response(typeof res.data === 'string' ? res.data : JSON.stringify(res.data), { status: res.status });
};

/** The hub's own model: the hub fills in the real key and model name (`embeddingModel` is the real one, to tell whose vectors a guide has). The web app has no key and is let in by its login cookie, but `aiConfigured` wants one. */
export const hubAiConfig = ({ url, key }: HubAddress, embeddingModel?: string): Settings['ai'] => ({ baseUrl: `${url}/api/v1/ai/hub`, apiKey: key || 'session', model: 'hub', embeddingModel });

/** Whether the hub answers. A 5xx is the proxy in front of it speaking for a hub that is down. */
export const hubReached = ({ url, key }: HubAddress) =>
  fetchHub(`${url}/api/v1/health`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(CONNECT_MS) }).then((res) => res.status < 500, () => false);

/** `viaHub`: the request went through the hub, not from the device to the model. */
export interface AiRequest { messages: ChatMessage[]; trimmed: boolean; viaHub: boolean; at: Date; ms?: number }
/** The latest request, shown on the AI prompts page so it is clear what the model was given. */
export let lastAiRequest: AiRequest | undefined;

/** With `ai.hub` set, the hub is used while it answers. */
async function route({ hub, ...direct }: Settings['ai']) {
  const viaHub = !!hub && (await hubReached(hub));
  return {
    viaHub,
    cfg: viaHub ? hubAiConfig(hub, direct.embeddingModel) : direct,
    fetchImpl: Capacitor.isNativePlatform() ? nativeFetch : undefined,
  };
}

/** Once a server has the request there is no second try, so a slow model is never asked twice. */
export async function ask(ai: Settings['ai'], messages: ChatMessage[], trimmed: boolean, extra?: ChatExtra): Promise<string> {
  const started = Date.now();
  const { viaHub, cfg, fetchImpl } = await route(ai);
  const request: AiRequest = (lastAiRequest = { messages, trimmed, viaHub, at: new Date(started) });
  const reply = await chat(cfg, messages, fetchImpl, extra);
  request.ms = Date.now() - started;
  return reply;
}

/** Small enough for a CPU-only server to answer each request well inside the timeouts. */
const EMBED_BATCH = 16;

/** Embeds `inputs` a batch at a time. `onBatch` hears how many are done and stops the rest by returning false. */
export async function inBatches(inputs: string[], embedBatch: (batch: string[]) => Promise<number[][]>, onBatch: (done: number) => boolean = () => true): Promise<number[][]> {
  const vectors: number[][] = [];
  while (vectors.length < inputs.length && onBatch(vectors.length)) {
    vectors.push(...(await embedBatch(inputs.slice(vectors.length, vectors.length + EMBED_BATCH))));
  }
  return vectors;
}

/** One vector per input from `ai.embeddingModel`. */
export async function embedTexts(ai: Settings['ai'], inputs: string[], onBatch?: (done: number) => boolean): Promise<number[][]> {
  const { cfg, fetchImpl } = await route(ai);
  return inBatches(inputs, (batch) => embed({ ...cfg, model: ai.embeddingModel! }, batch, fetchImpl), onBatch);
}
