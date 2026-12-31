/** `wh`: the hub's guides from a shell on its host. A client of the running hub, using the admin key from its own settings. */
import { createInterface } from 'node:readline/promises';
import { loadConfig } from './config.js';
import type { CachedGuide } from './catalogue.js';
import type { PrecacheJob } from './precache.js';

const HELP = `ls [text]      guides in the cache, optionally filtered
build <name>   build that guide's archive from the cache
build --all    build every guide without a current archive
info <name>    missing pages and images, archive size and date
rm <name>      delete the archive; the cache is kept
jobs           what is building, queued, failed or missing images
exit`;

const config = loadConfig();

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  // Behind a TLS proxy the hub wants https vouched for; this request never leaves the machine.
  const res = await fetch(`http://127.0.0.1:${config.port}/api/v1${path}`, { method, headers: { 'x-forwarded-proto': 'https', authorization: `Bearer ${config.apiKeys[0]}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const answer = res.status === 204 ? undefined : await res.json();
  if (!res.ok) throw new Error((answer as { error: string }).error);
  return answer as T;
}

let names: string[] = [];
async function guides() {
  const found = await call<CachedGuide[]>('/hub/guides');
  names = found.map((guide) => guide.name);
  return found;
}
const named = async (name: string) => {
  const found = (await guides()).find((guide) => guide.name === name);
  if (!found) throw new Error(`No guide called ${name}; see ls.`);
  return found;
};
const size = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

const COMMANDS: Record<string, (arg: string) => Promise<void>> = {
  async ls(text) {
    const shown = (await guides()).filter((guide) => `${guide.name} ${guide.ref.title}`.toLowerCase().includes(text.toLowerCase()));
    const width = Math.max(0, ...shown.map((guide) => guide.name.length));
    for (const guide of shown) console.log(`${guide.name.padEnd(width)}  ${guide.state.padEnd(9)}  ${guide.ref.title}`);
    if (!shown.length) console.log('Nothing cached matches.');
  },
  async build(name) {
    if (!name) throw new Error('build <name> or build --all');
    const queued = await call<string[]>('/hub/build', 'POST', name === '--all' ? { all: true } : { name });
    console.log(queued.length ? `Queued ${queued.join(', ')}. See jobs.` : 'Everything is built.');
  },
  async info(name) {
    const { ref, state, archive, pages, images, missingImages, error } = await call<CachedGuide & { archive?: { bytes: number; uploadedAt: number }; pages?: number; images?: number; missingImages?: string[]; error?: string }>(`/hub/guides/info?name=${encodeURIComponent(name)}`);
    console.log(`${ref.title}\n${ref.url}\n${state}${archive ? `: ${size(archive.bytes)}, ${new Date(archive.uploadedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC` : ''}`);
    console.log(error ?? `${pages} pages and ${images} images cached, ${missingImages!.length} images missing`);
    for (const url of missingImages ?? []) console.log(`  ${url}`);
  },
  async rm(name) {
    const { ref } = await named(name);
    await call(`/archives?key=${encodeURIComponent(`${ref.provider}:${ref.id}`)}`, 'DELETE');
    console.log('Archive deleted.');
  },
  async jobs() {
    const found = (await call<PrecacheJob[]>('/jobs')).filter((job) => job.status !== 'done' || job.failed.length);
    for (const job of found) console.log(`${job.status.padEnd(7)}  ${job.ref.provider}  ${job.ref.title}${job.error ? `: ${job.error}` : job.status === 'running' ? ` ${job.done}/${job.total}` : job.failed.length ? `: ${job.failed.length} images missing` : ''}`);
    if (!found.length) console.log('Nothing building, queued, failed or missing images.');
  },
  async help() { console.log(HELP); },
};

async function run(line: string) {
  const [command = '', ...rest] = line.trim().split(/\s+/);
  if (!command) return;
  const action = COMMANDS[command];
  if (!action) return console.log(HELP);
  await action(rest.join(' ')).catch((e: Error) => console.log(e.message));
}

if (process.argv.length > 2) await run(process.argv.slice(2).join(' '));
else {
  await guides();
  const completer = (line: string): [string[], string] => {
    const words = line.split(' ');
    const last = words.at(-1)!;
    const choices = words.length === 1 ? [...Object.keys(COMMANDS), 'exit'].map((command) => `${command} `) : ['build', 'info', 'rm', 'ls'].includes(words[0]!) ? names : [];
    // A name is found by any part of it, so `build plat` finds `bulbapedia/pokemon-platinum`.
    const hits = choices.filter((choice) => (words.length === 1 ? choice.startsWith(last) : choice.includes(last)));
    // readline only extends what is typed, so a match in the middle of a name replaces the line.
    if (hits.length === 1 && !hits[0]!.startsWith(last)) {
      setImmediate(() => { shell.write(null, { ctrl: true, name: 'u' }); shell.write(`${[...words.slice(0, -1), hits[0]].join(' ')}`); });
      return [[], last];
    }
    return [hits, last];
  };
  const shell = createInterface({ input: process.stdin, output: process.stdout, prompt: 'wh> ', completer });
  shell.prompt();
  for await (const line of shell) {
    if (line.trim() === 'exit') break;
    await run(line);
    shell.prompt();
  }
  shell.close();
}
