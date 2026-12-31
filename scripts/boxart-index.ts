// Regenerates the box art indexes the web app ships: `npm run boxart-index`. Needs git and network; no GitHub API (60 requests/hour).
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type BoxArtEntry, LIBRETRO_REPOS, plainTitle } from '../packages/core/src/content/boxartName.ts';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'web', 'src', 'boxart-index');
const UNWANTED = /\([^)]*\b(Beta|Demo|Sample|Proto|Prototype|Kiosk|Pirate|Bootleg|Unl|Unlicensed|Aftermarket|Hack)\b[^)]*\)|\[/i;
const REGIONS = ['USA', 'World', 'Europe'];
const PARALLEL = 4;

const regionRank = (name: string) => {
  const at = REGIONS.findIndex((region) => new RegExp(`\\((?:[^()]*, )?${region}[,)]`).test(name));
  return at < 0 ? REGIONS.length : at;
};
const preferred = (a: string, b: string) => regionRank(a) - regionRank(b) || a.length - b.length || (a < b ? -1 : 1);

const git = (args: string[], stdin = '') => new Promise<string>((resolve, reject) => {
  const child = execFile('git', args, { maxBuffer: 1 << 28 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  child.stdin!.end(stdin);
});

async function platformIndex(repo: string, dir: string): Promise<BoxArtEntry[]> {
  await git(['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', `https://github.com/libretro-thumbnails/${repo}.git`, dir]);
  const listing = await git(['-C', dir, '-c', 'core.quotepath=off', 'ls-tree', '-z', 'HEAD', 'Named_Boxarts/']);
  const files = new Map<string, { mode: string; oid: string }>();
  for (const line of listing.split('\0')) {
    const [, mode, oid, name] = /^(\d+) \w+ (\w+)\tNamed_Boxarts\/(.*)\.png$/.exec(line) ?? [];
    if (name) files.set(name, { mode: mode!, oid: oid! });
  }
  const isLink = (name: string) => files.get(name)!.mode === '120000';
  const chosen = new Map<string, string>();
  // Real files first, so a link stands in only for a title that has none.
  for (const name of [...files.keys()].filter((name) => !UNWANTED.test(name)).sort((a, b) => Number(isLink(a)) - Number(isLink(b)) || preferred(a, b))) {
    const title = plainTitle(name);
    if (title && !chosen.has(title)) chosen.set(title, name);
  }

  const links = [...chosen.values()].filter(isLink);
  const oids = links.map((name) => files.get(name)!.oid).join('\n');
  // One fetch for all link targets; `cat-file` alone would make a request per blob.
  if (oids) await git(['-C', dir, '-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '-q', 'origin', '--no-tags', '--no-write-fetch-head', '--filter=blob:none', '--stdin'], oids);
  const targets = new Map<string, string | undefined>();
  for (const name of links) {
    let file: string | undefined = name;
    for (let hops = 0; file && files.has(file) && isLink(file) && hops < 5; hops++) {
      const target = posix.basename(await git(['-C', dir, 'cat-file', 'blob', files.get(file)!.oid]));
      file = target.replace(/\.png$/, '');
    }
    targets.set(name, file && files.has(file) && !isLink(file) ? file : undefined);
  }

  return [...chosen.values()].sort().flatMap((name): BoxArtEntry[] => {
    if (!isLink(name)) return [name];
    const file = targets.get(name);
    if (!file) return [];
    return plainTitle(file) === plainTitle(name) ? [file] : [[name, file]];
  });
}

await mkdir(OUT, { recursive: true });
const clones = await mkdtemp(join(tmpdir(), 'boxart-'));
const queue = Object.entries(LIBRETRO_REPOS);
try {
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [slug, repo] = next;
      const entries = await platformIndex(repo, join(clones, slug));
      await writeFile(join(OUT, `${slug}.json`), `[\n${entries.map((entry) => JSON.stringify(entry)).join(',\n')}\n]\n`);
      console.log(`${slug}: ${entries.length} titles, ${entries.filter((entry) => typeof entry !== 'string').length} linked`);
    }
  }));
} finally {
  await rm(clones, { recursive: true, force: true });
}
