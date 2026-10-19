# Server API (v1)

Base: `http://127.0.0.1:8787/api/v1`. Stateless, unauthenticated, loopback by default. Do **not** expose publicly without
adding auth: `/proxy` and `/ai/chat` make outbound requests on behalf of the caller.
Config via env: `PORT`, `HOST`, `CORS_ORIGIN` (`*` ok on LAN), `PROXY_ALLOW_HOSTS`, `BROWSER_HOSTS`, `CHROMIUM_PATH`, `YTDLP_BIN`.

## GET /health
`200 {"ok":true,"ytdlp":"2025.01.01"|null}`

## GET /proxy?url=<https url>[&bytes=1]
Allowlisted GET. `bytes=1` returns the raw response body (images): for Chromium hosts that is the network response, not the rendered DOM, and an
HTML answer to it (a challenge) comes back as `403`. Image hosts (`faqs.neoseeker.com`, `i.neoseeker.com`, `cdn.staticneo.com`) are plain fetch. Hosts in `BROWSER_HOSTS` (GameFAQs, Neoseeker, Zelda Dungeon; Cloudflare) are fetched with headless Chromium (returns rendered DOM as `text/html`, can take 3-15s on first hit per host, serialized per host); other allowlisted hosts use plain fetch.
- `400` missing/invalid url, `403 {"error":"host not allowed: <host>"}` if not https or not in `PROXY_ALLOW_HOSTS`.
- Otherwise upstream status and body are returned verbatim; headers: `content-type`, `x-final-url` (after redirects).

## POST /media/resolve
Request `{"url":"https://youtube.com/watch?v=..."}`. Runs `yt-dlp -J --no-playlist`.
Response `200`:
```json
{"id":"", "title":"", "uploader":"", "duration":0, "thumbnail":"", "webpageUrl":"",
 "formats":[{"id":"18","ext":"mp4","height":360,"url":"<direct stream url>"}]}
```
Only muxed (audio+video) formats are listed. Stream URLs are short-lived and IP-bound, so play them from a client that
shares the server's egress IP, or add a streaming relay endpoint (not built).
Errors: `501 yt-dlp not installed`, `502 <yt-dlp stderr>`, `400 url required`.

## POST /ai/chat
Passthrough to an OpenAI-compatible endpoint. Body: `{"baseUrl":"http://host:11434/v1","apiKey":"optional", "model":"", "messages":[...], "stream":true}`.
`baseUrl`/`apiKey` are stripped, the rest is forwarded to `<baseUrl>/chat/completions`. Response (JSON or SSE) is streamed back unchanged.
Key is never stored or logged. SSRF note: any `baseUrl` is accepted, which is why loopback binding matters.

## Client contract for ports
A port needs only: (1) core's `HttpClient` implemented with native HTTP, (2) the OpenAI-compatible AI calls (direct), (3) optionally
`/media/resolve` if YouTube is wanted. Everything else is client-side logic in `packages/core`.
