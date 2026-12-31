/**
 * How often guide search finds the passage that answers a question, on the fixture guides, against a real embedding model:
 *   AI_BASE_URL=http://host:4000/v1 npx tsx scripts/eval-search.ts <embedding model> [guide]
 * Vectors are cached in the system temp folder, so ranking changes can be tried again at once.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chunkGuide, documentInputs, embed, inputsHash, packVectors, questionInput, rankChunks, toViewDoc } from '../packages/core/src';

/** Question, and words found only in passages that answer it. */
const QUESTIONS: Record<string, Array<[string, RegExp]>> = {
  'gf-ct-17035': [
    ['how do I beat Magus?', /changed to a barrier|BOSS: MAGUS/],
    ['where do I find the other half of the Masamune?', /open it to get the hilt/],
    ['who repairs the broken sword?', /return to Melchior and forge|needs to have a Dreamstone/],
    ['what do I give the Knight Captain at the bridge?', /Give the Knight Captain the Jerky/],
    ['where can I buy jerky and how much is it', /buy the Jerky for 9900G/],
    ['how do I fight Golem?', /Golem copies your attacks/],
    ['what order should I do the side quests in?', /rough order\s+\(easy first\)/],
    ['someone stole my gate key', /discover that the Gate Key has been|returns Gate Key/],
    ['where is the hidden chest with the Magic Ring', /sealed chest with a Magic Ring/],
    ['how do I recharge the moon stone', /energy in it|Moon Stone becoming a Sun Stone|leave the Moon/i],
    ['what does the Hero Medal do', /Hero Medal/],
    ['when can I open the black sealed boxes', /sealed chests; those cannot be opened yet|Open the sealed door/],
  ],
  'pe-186724': [
    ['how do I get the tool kit?', /ten rare cards|How do I get Wayne's Tool Kit/],
    ['fastest way to farm junk', /300 junk the easiest way/],
    ['how do I beat the dinosaur?', /BOSS: T-Rex/],
    ['what carries over to new game plus?', /carry over/],
    ['how many floors is the Chrysler building', /77-floor/],
    ['which spell does the most damage', /Unleash combo attack/],
    ['where is the rocket ammo before the boss', /Make sure to get the \[Rocket\] ammo/],
    ['what is the best rate of fire for a gun', /BEST combat results|Rate of\s+fire x2 can/],
    ['what button cancels a command', /Cancels selected command/],
    ['where do I go after the police station conference', /happening at Central Park/],
    ['which weapons should I avoid', /Avoid weapons with/],
    ['where do I get the super tool kit', /Super Tool Kit|Super Tool /],
  ],
};

const model = process.argv[2]!;
const cfg = { baseUrl: process.env.AI_BASE_URL!, model };
const BATCH = 16;

async function vectorsOf(inputs: string[]): Promise<Float32Array> {
  const cached = join(tmpdir(), `wutdo-eval-${inputsHash([model, ...inputs])}.bin`);
  if (existsSync(cached)) return new Float32Array(new Uint8Array(readFileSync(cached)).buffer);
  const embedded: number[][] = [];
  for (let i = 0; i < inputs.length; i += BATCH) embedded.push(...(await embed(cfg, inputs.slice(i, i + BATCH))));
  const vectors = packVectors(embedded);
  writeFileSync(cached, new Uint8Array(vectors.buffer));
  return vectors;
}

const reports = await Promise.all(Object.entries(QUESTIONS).filter(([guide]) => !process.argv[3] || guide === process.argv[3]).map(async ([guide, questions]) => {
  const chunks = chunkGuide(toViewDoc({ kind: 'txt', text: readFileSync(new URL(`../packages/core/test/fixtures/corpus/${guide}.txt`, import.meta.url), 'utf8') }));
  const inputs = documentInputs(model, chunks);
  const began = Date.now();
  const vectors = await vectorsOf(inputs);
  const lines = [`${guide}: ${chunks.length} passages embedded in ${((Date.now() - began) / 1000).toFixed(1)} s`];
  const asked = await embed(cfg, questions.map(([question]) => questionInput(model, question)));
  const ranks: number[][] = [];
  for (const [n, [question, answer]] of questions.entries()) {
    const at = async (from: Float32Array) => (await rankChunks(chunks, from, question, packVectors([asked[n]!]), 60)).findIndex((i) => answer.test(chunks[i]!.text)) + 1;
    const dims = asked[n]!.length;
    const byMeaning = chunks.map((_, i) => asked[n]!.reduce((sum, x, d) => sum + x * vectors[i * dims + d]!, 0));
    const meaning = byMeaning.map((_, i) => i).sort((a, b) => byMeaning[b]! - byMeaning[a]!).findIndex((i) => answer.test(chunks[i]!.text)) + 1;
    ranks.push([meaning, await at(vectors)]);
    lines.push(`  vectors ${String(meaning).padStart(3)}  merged ${String(ranks.at(-1)![1] || '-').padStart(3)}  ${question}${answer.test(chunks.map((c) => c.text).join('\0')) ? '' : '  (no passage matches!)'}`);
  }
  return { lines, ranks };
}));
for (const { lines } of reports) console.log(lines.join('\n'));
const all = reports.flatMap((report) => report.ranks);
for (const [column, name] of [[0, 'vectors'], [1, 'merged']] as const) {
  const within = (k: number) => all.filter((ranks) => ranks[column]! > 0 && ranks[column]! <= k).length;
  console.log(`${name}: top 1 ${within(1)}, top 3 ${within(3)}, top 8 ${within(8)}, top 20 ${within(20)} of ${all.length}`);
}
