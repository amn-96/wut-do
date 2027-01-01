# Guide search: how the RAG works

Reference for the search inside guides: what is stored, how guides are cut up, how passages are ranked, and what was tried or passed over. How to use and configure it is in [AI features](ai.md#guide-search).

<p align="center"><img src="../media/guide_search_pwa.png" width="80%" alt="A question about the Ancestor's Cave of Rest, the answer, and the guide passages it came from"></p>

<p align="center"><img src="../media/guide_search_demo.webp" width="100%" alt="Searching a Pokémon Scarlet and Violet walkthrough for the first gym badge, jumping to the cited passage, then scrolling to the gym leader's battle table"><br>
<em>Real time on an AYN Odin 3, question embedded on the NPU, guide already embedded. Passages show almost at once; the answer (DeepSeek V4 Flash on OpenRouter, about 3k tokens in and 150 out, $0.000405) takes under 3 s. The cited passage opens in place, above it the Bulbapedia battle table in the app's styling.</em></p>

```
Embed, once per guide:
  guide > passages > add heading and model prompt > /embeddings, 16 at a time > unit vectors > IndexedDB

Ask:
  question ─┬─ embed ─────────────── cosine against every passage ─ top 30 ─┐
            └─ drop filler words ─── BM25 (Orama) ───────────────── top 30 ─┴─ merge by rank ─ top 8 ─ one chat call ─ answer + sources
```

The scope is always the open guide, so there is no vector database: a few hundred vectors are compared in plain JavaScript. Everything but the two model calls runs in the app.

| Part | Code |
|---|---|
| Passages, prompts, ranking, answer format | `packages/core/src/content/retrieval.ts` |
| Embedding request | `embed` in `packages/core/src/ai.ts`, batched by `embedTexts` in `packages/web/src/ai.ts` |
| The whole flow, progress, cancelling | `packages/web/src/passages.ts` |
| Storage | `packages/web/src/idbStore.ts` |
| Quality test | `scripts/eval-search.ts` |

## What is stored

**Vectors**, one record per guide, in IndexedDB database `wutdo` (`wutdo-app` for the hub's web app), store `state`, key `embed:<guide key>`:

```ts
interface GuideEmbedding {
  key: string;            // guide key, such as "neoseeker:12345"
  model: string;          // the model name it was made with
  hash: string;           // of every input sent, prompts included
  vectors: Float32Array;  // passages x dimensions, back to back, each of unit length
}
```

- **Passages are not stored.** They are cut again from the guide in memory, and vector *i* belongs to passage *i*.
- **`hash` is the only versioning.** A changed guide, new splitting rules or a new prompt all change the inputs, so the hash stops matching and the next search embeds again. A changed model name does too, even if the weights are the same.
- **Unit length** makes cosine similarity a plain dot product.
- **Size:** 4 bytes x 768 dimensions x passages. The largest test guide (455 KB, 452 passages) takes 1.4 MB.
- **No store of its own:** that would raise the database version, and an older app could then not open the library.
- **Stays on the device.** Not synced or backed up, since it can be remade. Deleting the guide deletes it.

**Answers** are part of the guide's reading state, so they sync and are backed up like bookmarks:

```ts
interface SavedSearch {
  id: string; question: string; answer: string; createdAt: number;
  passages: Array<{
    n?: number;             // what the answer calls it, as in "[2]"
    heading: string;
    snippet: string;        // up to 160 characters, from the line that fits the question best
    pos: ReadingPosition;   // line for text guides; page and fraction for site HTML
    quote?: string;         // site HTML: words for find to land on, since the fraction is a guess
    used: boolean;          // the answer cites it
  }>;
}
```

They hold enough to reopen and jump without either model. Asking the same question again replaces the old answer. A guide keeps its newest 75 summaries and searches together.

## Cutting a guide into passages

1. **By section.** Text guides are cut at the author's own contents entries, site guides at their pages. A passage never crosses one. Text before the first section counts as a section, and a guide without contents is one long section.
2. **By size.** A longer section is split at the last blank line that fits, else the last line end, sentence or space. A break in the first third of the window is ignored, because it would leave a sliver.
3. Pieces without a letter or digit (dividers) are dropped.

| Limit | Value | Why |
|---|---|---|
| Estimated tokens | 420 | llama.cpp refuses embedding inputs over 512 tokens by default; the rest is room for the heading and prompt |
| Characters | 1,400 | Keeps prose to about one topic; one vector for a whole dungeon matches everything weakly |
| Overlap | none | Section and paragraph breaks are natural ones, and overlap costs embedding time and repeats in the top 8 |

Tokens are estimated, since the tokenizer depends on the model: 0.3 per letter, 0.1 per space, 1 for anything else. **Characters alone are not enough:** digits and symbols take about a token each, so a stat table costs around three times what prose of the same length does.

Across the 15 text guides used for testing: 2,413 passages, median 1,023 characters, 90% under 1,325, longest 1,399.

**What gets embedded** is the heading path ("Walkthrough > Forest Temple"), then the text, wrapped in the prompt the model was trained with. Long runs of symbols and spaces are shortened first; ASCII art costs tokens and means nothing. The prompt is chosen by a word in the model's name:

| Name contains | Passage | Question |
|---|---|---|
| `gemma` | `title: <heading> \| text: <text>` | `task: search result \| query: <question>` |
| `qwen` | `<heading>`, new line, `<text>` | `Instruct: Given a question about a video game guide, retrieve passages that answer it`, new line, `Query:<question>` |
| `nomic` | `search_document: <heading>`, new line, `<text>` | `search_query: <question>` |
| anything else | `<heading>`, new line, `<text>` | `<question>` |

## Hybrid ranking

Vectors find passages that mean the same thing in other words ("the dinosaur" finds the T-Rex boss). Keywords find exact names, which vectors can blur. Both run on every question.

- **Vectors:** dot product with every passage, best 30.
- **Keywords:** [Orama](https://github.com/oramasearch/orama)'s BM25 over heading and text with English stemming, best 30. The index is rebuilt for each question. The whole ranking step takes under 0.2 s for the largest test guide on a desktop CPU; it has not been timed on a handheld.
- **Merge:** reciprocal rank fusion. A passage scores `1 / (60 + rank)` in each list, and the sums decide. Only positions count, because cosine and BM25 scores are not on the same scale.
- **Top 8** go to the chat model.

**Filler words are dropped from the keyword half only.** Orama matches word beginnings, so "do" also finds "door" and "down", and with "how do I" left in, merging did worse than vectors alone. A fixed English list (`FILLER`) handles it. If nothing is left of the question, vectors decide alone. Questions in other languages go through unfiltered.

## The answer

One chat call gets the question and the 8 numbered passages. It must answer from them in one to three sentences, or say they don't cover it. A JSON schema asks for `{ answer, sources }`; `sources` become the "Used" marks. The answer cites passages in its text as "[2]", which the app turns into chips that jump there; those count as used too. A model that ignores the schema still gets its reply shown.

Eight passages are at most about 3,400 estimated tokens, so a small context window is enough.

## How well it works

24 questions about two long text guides, scored by where the first passage with the answer lands. EmbeddingGemma 300M (Q8), 2026-12-27:

| | Top 1 | Top 3 | Top 8 | Top 20 |
|---|---|---|---|---|
| Vectors only | 13 | 19 | 20 | 22 |
| Merged (shipped) | 11 | 17 | **21** | **23** |

- **The gain is small.** Merging wins by one question in the top 8, which is what the chat model sees, and loses two at the very top. An earlier run had vectors at 19. With 24 questions, one or two either way is noise. It stays because it is cheap and rescues some misses: "which weapons should I avoid" went from 9th to 1st, and "when can I open the black sealed boxes" from 13th to 4th.
- **It also costs some:** "the hidden chest with the Magic Ring" slipped from 4th to 9th, just out of reach.
- **Hard misses:** "the other half of the Masamune" (44th; the guide calls it the hilt) and "rocket ammo before the boss" (20th).
- Only retrieval is scored. Answers have been checked by hand, not measured. Site HTML guides are not in the test.

Speed is the server's. The 455 KB guide took from 75 seconds to about 3.5 minutes on CPUs, depending on the machine and what else it was doing.

## On the device

EmbeddingGemma 2 270M on an AYN Odin 3 (Snapdragon CQ8725S, LiteRT-LM 0.21.0), 2026-12-28. Same two guides and 24 questions: 606 passages, about 185,000 estimated tokens.

| Backend | Tokens/s (about) | Passages/s | Both guides | Vectors top 8 | Merged top 8 |
|---|---|---|---|---|---|
| NPU | 11,600 | 39 | 16 s | 22 | 23 |
| GPU | 5,300 | 18 | 35 s | 20 | 22 |
| CPU | 1,300 | 4.4 | 142 s | 21 | 22 |

One run each, timing the embedding alone, with the default CPU thread count. Heat and battery were not measured.

- **Quality is the same** within the noise of 24 questions, and as good as the 300M on a server (21).
- **The NPU comes first** where its model is downloaded and it passes its test, then the GPU, then the CPU. CPU and GPU run the same file and agree (0.999 cosine).
- **Loading** took 0.3 s on CPU and NPU and 2.5 s on GPU, the first time. For one question with nothing loaded, the CPU would be quicker.
- **NPU vectors are not CPU vectors.** On the same input they agree at 0.99 for a long passage, but 0.83 for a sentence and 0.72 for one word. Each still ranks well against its own kind, so a guide is embedded again when the backend's model file changes. The likely cause is how the fixed-size NPU build pads short inputs (not confirmed).
- **So the NPU test ranks instead of comparing.** Three questions must each put their own passage first by 0.05; the smallest margin seen on any backend was 0.15.
- **Odin 3 setup:** it ships with the NPU off. Once a root script turns it on, `/dev/fastrpc-cdsp` appears and the app can use the SM8750 build, although the chip reports CQ8725S.

## Options considered

| Option | Decision |
|---|---|
| Vectors only | No. Guide questions are full of exact names. |
| Keyword search only | No. Misses questions worded differently from the guide. |
| Reranking model | Not yet. A third model or another slow call. Worth it if answers often sit in the top 20 but miss the top 8; now that is 2 of 24. |
| Model-written context for each passage ([contextual retrieval](https://www.anthropic.com/engineering/contextual-retrieval)) | No. Hundreds of chat calls per guide. The heading path is the cheap version. |
| Query rewriting, several searches per question | No. Every added step is another wait on a local model. |
| Passages up to 1,024 tokens with overlap (the first plan) | Dropped for the 512-token input limit. |
| Chonkie for splitting | No. Covers only the splitting by size, and knows nothing of guide sections or jump positions. |
| Vector database, or Orama's own vector search | No need at a few hundred vectors. |
| Embedding when a guide is downloaded | No. It would need the server at that moment and spend time on guides never searched. First search or the Embed button instead. |
| Model on the device | Optional on Android ([On this device](ai.md#on-this-device)); vectors under `embed-local:<guide key>`. Answers still need the chat model. |

**Models.** Any embedding model on an OpenAI-compatible endpoint works. EmbeddingGemma 300M is recommended: 768 dimensions, about 330 MB, and about three times as fast as Qwen3-Embedding 0.6B on the same CPU (different server software, so a rough comparison). Nomic Embed v1.5 has a prompt but has not been tested.

## Changing it

Run the quality test before and after, against a real model:

```sh
AI_BASE_URL=http://host:4000/v1 npx tsx scripts/eval-search.ts <embedding model>
```

It needs the fixture guides (see [Fixtures](../testing/fixtures.md)). Vectors are cached in the temp folder, so ranking changes rerun at once; splitting or prompt changes embed again, here and on every device.

Ideas, roughly in order of worth: more test questions, above all real ones that missed; site HTML guides in the test; a reranker; weighting the two halves; filler lists for other languages.
