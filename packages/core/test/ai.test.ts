import { describe, expect, it } from 'vitest';
import { chat, chatRequest, chatStream, summarizeGuide } from '../src';

const cfg = { baseUrl: 'http://localhost:11434/v1/', model: 'llama3' };
const ok = (content: string) => async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }));

describe('ai', () => {
  it('builds an OpenAI-compatible request and omits auth when no key', () => {
    const { url, init } = chatRequest(cfg, [{ role: 'user', content: 'hi' }], false);
    expect(url).toBe('http://localhost:11434/v1/chat/completions');
    expect((init.headers as Record<string, string>).authorization).toBeUndefined();
  });
  it('merges extra fields such as response_format into the body', () => {
    const { init } = chatRequest(cfg, [], false, { response_format: { type: 'json_object' } });
    expect(JSON.parse(init.body as string).response_format).toEqual({ type: 'json_object' });
  });
  it('sends bearer when key set', () => {
    const { init } = chatRequest({ ...cfg, apiKey: 'k' }, [], false);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer k');
  });
  it('chat returns content', async () => {
    expect(await chat(cfg, [], ok('yo') as typeof fetch)).toBe('yo');
  });
  it('streams SSE tokens', async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"a"}}]}\n\ndata: {"choices":[{"delta":{"content":"b"}}]}\n\ndata: [DONE]\n\n';
    const f = (async () => new Response(sse)) as typeof fetch;
    let out = '';
    for await (const t of chatStream(cfg, [], f)) out += t;
    expect(out).toBe('ab');
  });
  it('map-reduces long guides', async () => {
    let calls = 0;
    const f = (async () => { calls++; return new Response(JSON.stringify({ choices: [{ message: { content: 's' } }] })); }) as typeof fetch;
    await summarizeGuide(cfg, 'x'.repeat(50), { chunkChars: 20, fetchImpl: f });
    expect(calls).toBe(4); // 3 chunks + 1 combine
  });
});
