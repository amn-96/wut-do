# AI features

Optional. They need an OpenAI-compatible model (`/chat/completions`) and a connection to it; everything already generated is saved with the guide and reads offline.
The AI button is hidden until a model is configured.

## Section summaries
The sparkle button in the reader answers "how do I get through this part": key items and where to get them, a short summary, and the steps from where you are.

- **What is sent:** the guide's title, the section you are in (its contents entry or page; otherwise the text around you) with a marker at your place, and the instruction. Text only, no images. No other
  guides, account details or reading history.
- **Long sections** are cut to the part around you. The limit is 24,000 characters by default (Settings > AI prompts).
- **Key items** found in the section's text become buttons that jump to them. Items the model made up or reworded stay plain text.
- **Format:** the request asks for JSON (`response_format`). If the model ignores it, its reply is shown as it came.
- **Saved** per guide, listed in the reader's Summaries tab, included in backups, and synced through the hub. A regenerated summary replaces the old one.
- **Prompt:** editable in Settings > AI prompts, which also shows the last request exactly as sent.

Answers can be wrong; the guide is the source. Parts that are not a walkthrough are still laid out as steps (#46).

## Where requests go

| | Path | Address and key are on |
|---|---|---|
| Android, "Use Hub-Configured Credentials" on | app > hub > model; app > model when the hub is down | the hub, copied to the device |
| Android, own server in Settings > Integrations | app > model | the device |
| Web app and hub web reader | browser > hub > model | the hub |

Through the hub, the model can stay on the private network: only the hub has to reach it.

Android checks that the hub answers (5 seconds) before each request. If it does not, the app calls the model directly, with 5 seconds to connect; that works only where the device can reach the model's
address. If the hub answers but the model fails, the error is shown and nothing is retried, so a slow model is never asked twice. With your own server there is no hub check.

The Test button in Settings > Integrations > Local AI shows the route: a server icon for the hub, the network icon for direct, and none until the hub has been checked, which happens when the page opens.
The icon is only the route; "Connected." means the model replied.

## Setting up the hub's model
Set `OPENAI_BASE_URL` (ends in `/v1`), `OPENAI_MODEL` and, if the server checks one, `OPENAI_API_KEY` in the hub's `.env`.

- The hub calls only that address, with its own key and model, whatever the client asks for. It does not log prompts or replies.
- Anyone with a hub login or a paired device can use the model. Only the hub's general rate limit applies, which is sized for guide images.
- A reply may take `AI_TIMEOUT_MS` (2 minutes by default); raise it for slow models. The limit on a direct connection from the Android app is 5 minutes.

Endpoint details: `POST /ai/hub/chat/completions` in `docs/BACKEND_API.md`. `POST /ai/chat` is a separate passthrough, off by default, that the app does not use.

## Not built
Search by meaning and questions about a guide (#40 to #43), images in the context (#37).

## Code
`core/src/content/section.ts` (section, prompt, reply format), `core/src/ai.ts` (client), `web/src/summaries.ts` and `AiSummary.tsx` (UI), `web/src/ai.ts` (transport).
