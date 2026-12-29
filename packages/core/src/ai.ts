/** Generic OpenAI-compatible client (OpenAI, Ollama, llama.cpp, vLLM, LiteLLM, OpenRouter...). */
export interface AiConfig {
  /** e.g. https://api.openai.com/v1 or http://localhost:11434/v1 */
  baseUrl: string;
  apiKey?: string;
  model: string;
}

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

/** Extra request fields, e.g. `response_format`. */
export type ChatExtra = Record<string, unknown>;

/** No reply from the server, or from a proxy in front of a server that is down, as opposed to the server answering with an error. */
export class UnreachableError extends Error {}

async function post(endpoint: string, url: string, init: RequestInit, fetchImpl: typeof fetch) {
  const res = await fetchImpl(url, init).catch((e: Error) => { throw new UnreachableError(e.message); });
  if (res.ok) return res;
  const Failure = [502, 503, 504].includes(res.status) ? UnreachableError : Error;
  throw new Failure(`${endpoint} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

export function chatRequest(cfg: AiConfig, messages: ChatMessage[], stream: boolean, extra: ChatExtra = {}): { url: string; init: RequestInit } {
  return {
    url: `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`,
    init: {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
      body: JSON.stringify({ model: cfg.model, messages, stream, ...extra }),
    },
  };
}

export async function chat(cfg: AiConfig, messages: ChatMessage[], fetchImpl: typeof fetch = fetch, extra: ChatExtra = {}): Promise<string> {
  const { url, init } = chatRequest(cfg, messages, false, extra);
  const res = await post('AI endpoint', url, init, fetchImpl);
  const j = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? '';
}

/** One vector per input, in order. */
export async function embed(cfg: AiConfig, inputs: string[], fetchImpl: typeof fetch = fetch): Promise<number[][]> {
  const res = await post('Embedding endpoint', `${cfg.baseUrl.replace(/\/+$/, '')}/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cfg.apiKey ? { authorization: `Bearer ${cfg.apiKey}` } : {}) },
    body: JSON.stringify({ model: cfg.model, input: inputs }),
  }, fetchImpl);
  const { data: rows } = (await res.json()) as { data?: Array<{ index: number; embedding: number[] }> };
  if (rows?.length !== inputs.length || !rows.every((row) => row.embedding?.length)) throw new Error(`"${cfg.model}" did not return embeddings. Is it an embedding model?`);
  return rows.sort((a, b) => a.index - b.index).map((row) => row.embedding);
}

/** Stream tokens from an SSE chat completion. */
export async function* chatStream(cfg: AiConfig, messages: ChatMessage[], fetchImpl: typeof fetch = fetch): AsyncGenerator<string> {
  const { url, init } = chatRequest(cfg, messages, true);
  const res = await fetchImpl(url, init);
  if (!res.ok || !res.body) throw new Error(`AI endpoint HTTP ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const tok = JSON.parse(data).choices?.[0]?.delta?.content;
        if (tok) yield tok as string;
      } catch { /* partial or keepalive line */ }
    }
  }
}

/**
 * Map-reduce summary for guides bigger than the model context: summarize chunks, then summarize summaries.
 * chunkChars is a rough proxy for tokens (~4 chars/token); tune per model.
 */
export async function summarizeGuide(cfg: AiConfig, text: string, opts: { chunkChars?: number; fetchImpl?: typeof fetch } = {}): Promise<string> {
  const size = opts.chunkChars ?? 24000;
  const sys: ChatMessage = { role: 'system', content: 'You summarize video game guides for a player mid-game. Be concrete: keep item names, locations, boss tactics, and step order. No filler.' };
  if (text.length <= size) return chat(cfg, [sys, { role: 'user', content: `Summarize this guide:\n\n${text}` }], opts.fetchImpl);
  const parts: string[] = [];
  for (let i = 0; i < text.length; i += size) parts.push(text.slice(i, i + size));
  const partials: string[] = [];
  for (const [n, p] of parts.entries()) {
    partials.push(await chat(cfg, [sys, { role: 'user', content: `Summarize part ${n + 1}/${parts.length} of a guide:\n\n${p}` }], opts.fetchImpl));
  }
  return chat(cfg, [sys, { role: 'user', content: `Combine these part summaries into one organized guide summary:\n\n${partials.join('\n\n---\n\n')}` }], opts.fetchImpl);
}
