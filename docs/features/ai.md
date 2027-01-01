# AI features

Optional. They need an OpenAI-compatible model (`/chat/completions`) and a connection to it; everything already generated is saved with the guide and reads offline.
The AI button is hidden until a model is configured, or an [on-device one](#on-this-device) is downloaded.

## Section summaries
Help, in the reader's sparkle menu, answers "how do I get through this part": key items and where to get them, a short summary, and the steps from where you are.

- **What is sent:** the guide's title, the section you are in (its contents entry or page; otherwise the text around you) with a marker at your place, and the instruction. Text only, no images. No other
  guides, account details or reading history.
- **Long sections** are cut to the part around you. The limit is 24,000 characters by default (Settings > Integrations > AI Providers > AI prompts).
- **Key items** found in the section's text become buttons that jump to them. Items the model made up or reworded stay plain text.
- **Format:** the request asks for JSON (`response_format`). If the model ignores it, its reply is shown as it came.
- **Saved** per guide, listed in the reader's AI Content tab (also in the sparkle menu), included in backups, and synced through the hub. A regenerated summary replaces the old one.
- **Prompt:** editable in Settings > Integrations > AI Providers > AI prompts, which also shows the last request exactly as sent.

Answers can be wrong; the guide is the source. Parts that are not a walkthrough are still laid out as steps (#46).

## Guide search
Search, in the same menu, takes a question about the open guide. It lists the passages that match, then answers from them. Passages open at their spot; "Used" marks the ones the answer cites, and the numbered chips in the answer open them too.

- **Needs an embedding model** on the same server and key as the chat model (`OPENAI_EMBEDDING_MODEL` on the hub, or Settings > Integrations > AI Providers). The Android app can use an [on-device one](#on-this-device) instead. Without either, Search says so; find in guide still works.
  EmbeddingGemma 300M is recommended and tested. Keep "gemma" in the name your server gives it (see Model name below).
- **Minimizes** like summaries: swiping the sheet down or tapping outside keeps the search, or a half-typed question, in a floating button. The X clears it.
- **One at a time:** while a summary, search or embedding runs, the menu and saved entries are disabled. Starting or opening another replaces the finished one in the floating button; saved copies stay.
- **Saved** like summaries, in the same AI Content tab: question, answer, and each passage's heading, snippet and position. A saved search opens and jumps without a model. The same question asked again replaces its old answer. A guide keeps its newest 75 summaries and searches together.
- **Embedding** happens on a guide's first search, or with Embed in the menu, and is kept on the device. It is not synced or backed up. It is redone when the guide, the model or the passage splitting changes; Re-embed forces it.
  Speed is the server's: about 75 seconds for a 466 KB guide at 1,700 tokens/s.
- **Passages** follow the guide's own contents or pages and stay under 512 tokens, llama.cpp's default input limit.
- **Ranking** merges vectors and keywords; the top 8 passages go to the chat model.
- **Model name matters:** Gemma, Qwen and Nomic embedding models want their input marked in their own way, chosen by a word in the model name. An alias without it still works, unmarked.
- **What is sent:** every passage once to the embedding model; each question to both models, with 8 passages to the chat model.

`scripts/eval-search.ts` measures how often the right passage is found, on 24 questions about two fixture guides. Run it before changing splitting or ranking. How it all works, and what else was considered: [Guide search](guide_search.md).

## On this device
The Android app can run the embedding model itself, so guide search works offline. It is EmbeddingGemma 2 270M, downloaded from [litert-community](https://huggingface.co/litert-community/embeddinggemma-2-text-270m-litert-lm) in Settings > Integrations > AI Providers, and not part of the APK. Answers still need a chat model; without one that is configured and reachable, search shows the passages and stops. Summaries always need one.

- **Set up** downloads every runtime library the chip can use (about 10 MB, or 14 MB with the NPU); the models are chosen after it.
- **Files:** one model for CPU and GPU (157 MB), and one for the NPU on chips that have a build (about 180-200 MB). Either can be deleted and downloaded again.
- **Runtimes:** apart from Qualcomm's Hexagon Skels, the native libraries are not in the APK either. Deleting a model keeps them; with no model left, the page offers to delete them. Models downloaded with an earlier version are kept; the page asks for Set up.
- **NPU:** its download brings the CPU/GPU file along as a fallback unless you skip it in the dialog. Choosing it first runs a test: three short questions must each rank their own passage first, and each launch repeats that before using it. Its vectors differ from the CPU's, so switching between the two embeds a guide again. The NPU is used by default once its model is downloaded. Without a passing NPU the GPU is used, and the CPU if that fails, if their file is there. If it crashed the app, it stays off until chosen again.
- **Search model:** "This device" embeds passages and questions here and sends neither out for embedding. The chat model still gets the question and the top 8 passages. "Server" uses the server, and the device when the server can't be reached. The app allows 5 seconds to connect to any server.
- **Stored apart** from server vectors, so a guide can have both. Vectors made by another file (such as the CPU one after an NPU one) are made again. Settings > Integrations > AI Providers > Advanced Management lists both kinds per guide and deletes them one at a time; saved answers stay.
- **Speed test** times each installed backend and compares GPU and NPU vectors with the CPU's. The numbers also go to the log (Settings > About > Export log).

### Where the engine comes from
Each library is one entry of an AAR published by Google ([Google Maven](https://maven.google.com)) or Qualcomm ([Maven Central](https://repo1.maven.org/maven2/com/qualcomm/qti/qnn-runtime/)). The app asks for that entry's bytes alone (an HTTP range), inflates it, checks its SHA-256 and marks it read-only before loading it, which Android 17 requires. The addresses, offsets and checksums are built into the app: `core/src/engineFiles.ts`, written by `scripts/engine-files.ts`. To update LiteRT-LM or QNN, change its version in both that script and `build.gradle`, then run the script.

The exception is the Hexagon Skels (V73 to V81, about 20 MB compressed). The DSP, not the app, opens them, and it is only known to read them from the APK's native library folder. The plugin puts that folder in `ADSP_LIBRARY_PATH`; LiteRT adds the download folder in front of it.

### Building the engine into the APK (for a Play Store release)
Google Play forbids downloading native code, so a Play build has to carry every library. That was the shipping setup up to `v0.3.0-rc.4`. It is Gradle's doing, not npm's: `npm run android:release` builds the web app, runs `cap sync`, then `./gradlew assembleRelease`, and Gradle takes the libraries from these AARs (`packages/web/android/app/build.gradle`):

```groovy
android {
    packaging {
        jniLibs {
            useLegacyPackaging = true
            excludes += ['lib/x86/**', 'lib/x86_64/**']
            excludes += ['**/libLiteRtCompilerPlugin_Qualcomm.so', '**/libQnnHtpPrepare.so', '**/libQnnDsp*.so', '**/libQnnGpu.so',
                         '**/libQnnHtpV{68,69,85}*.so']
        }
    }
}
dependencies {
    implementation "com.google.ai.edge.litertlm:litertlm-android:0.21.0"
    implementation "com.google.ai.edge.litert:litert-npu-runtime-qualcomm:2.5.0"
    implementation "com.qualcomm.qti:qnn-runtime:2.53.0"
}
```

The code has to follow: `LocalAiPlugin.kt` passes `applicationInfo.nativeLibraryDir` to `Backend.NPU` and loads nothing itself, and the engine download goes from `localModels.ts`, `localAi.ts` and the settings card. `git show v0.3.0-rc.4:<path>` has each of them as they were. Models are data, so they can still be downloaded. Play also wants an app bundle (`./gradlew bundleRelease`) rather than an APK; that has not been tried.

## Where requests go

| | Path | Address and key are on |
|---|---|---|
| Android, "Use Hub-Configured Credentials" on | app > hub > model; app > model when the hub is down | the hub, copied to the device |
| Android, own server in Settings > Integrations > AI Providers | app > model | the device |
| Web app | browser > hub > model | the hub |

"Use My Own AI Server", on the AI Providers page, takes the second row for AI alone while the hub's other accounts stay in use. It shows when the hub has AI set up and "Use Hub-Configured Credentials" is on.

Through the hub, the model can stay on the private network: only the hub has to reach it.

Android checks that the hub answers (5 seconds) before each request. If it does not, the app calls the model directly, with 5 seconds to connect; that works only where the device can reach the model's
address. If the hub answers but the model fails, the error is shown and nothing is retried, so a slow model is never asked twice. With your own server there is no hub check.

The Test button in Settings > Integrations > AI Providers > Local AI shows the route: a server icon for the hub, the network icon for direct, and none until the hub has been checked, which happens when the page opens.
The icon is only the route; "Connected." means the model replied.

## Setting up the hub's model
Set `OPENAI_BASE_URL` (ends in `/v1`), `OPENAI_MODEL` and, if the server checks one, `OPENAI_API_KEY` in the hub's `.env`.

Give a self-hosted model at least 8k tokens of context. Guide search sends at most about 3,400 tokens of passages. Section summaries at the default 24,000 characters are about 6,000 tokens of prose, more for tables; raise the context with that limit (16k for 48,000, 32k for 96,000).

- The hub calls only that address, with its own key and model, whatever the client asks for. It does not log prompts or replies.
- Anyone with a hub login or a paired device can use the model. Only the hub's general rate limit applies, which is sized for guide images.
- A reply may take `AI_TIMEOUT_MS` (2 minutes by default); raise it for slow models. The limit on a direct connection from the Android app is 5 minutes.

Endpoint details: `POST /ai/hub/chat/completions` in the [hub API](../hub/api.md). `POST /ai/chat` is a separate passthrough, off by default, that the app does not use.

## Not built
Images in the context (#37), answers from a model on the device, reranking.

## Code
`core/src/content/section.ts` (section, prompt, reply format), `core/src/ai.ts` (client), `web/src/summaries.ts` and `AiSummary.tsx` (UI), `web/src/ai.ts` (transport). Guide search: `core/src/content/retrieval.ts` (passages, ranking, prompts), `web/src/passages.ts` and `GuideSearch.tsx` (UI). On-device model: `core/src/localModels.ts`, `web/src/localAi.ts`, `LocalAiPlugin` in the Android project.
