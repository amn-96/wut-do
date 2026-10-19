# Feature ideas

Not in scope. Parked ideas with enough context to pick up later.

## AI walkthrough prettifier (agent skill)

**Idea.** When the deterministic reader can't make a guide readable, hand it to an AI agent that reformats it on its own. The agent
would run in a small harness (e.g. the lightweight Pi coding-agent harness) and get a fixed, front-loaded skill: the house style,
what it may and may not change, and the output format.

**Why it might help.** The reader deliberately infers nothing. Navigation comes only from the author's own contents list (see
`docs/ARCHITECTURE.md`, "Text guides"), and that list is found and located in about 94% of entries on the 14-guide test corpus.
What is left is the long tail:
- guides with no contents list (3 of 14 in the corpus, all short);
- entries whose heading is worded differently from the list ("CB BRIEFING" vs "THE CHRYSLER BUILDING");
- hard-wrapped prose mixed with tables, which the optional rewrap can misjudge;
- HTML guides authored for white pages with presentational markup.

An agent could produce headings, a TOC, and clean paragraph and table structure for exactly these cases.

**Shape, if built.**
- Opt-in per guide ("Try AI cleanup"), never automatic. The output is a separate rendition stored next to the original; the
  original stays the default and is always one tap away.
- Output is a structured document (headings, paragraphs, verbatim blocks), not free HTML, so the reader renders it like any
  other guide and search keeps working.
- **Verifiable, not trusted.** Every non-whitespace character of the original must survive in order. Reject any rendition that
  drops, adds or reorders content (a diff check, cheap to run). The agent may only restructure, never rewrite.
- Run it on the user's own model endpoint (the existing OpenAI-compatible AI settings) or on the server, not on-device.
- Cache by guide key and source hash, so each guide is processed once.

**Open questions.**
- Cost and latency for 400KB+ guides: chunking by the author's sections where the TOC resolver found them.
- Whether a harness and agent loop is needed at all, or a single structured-output call per chunk is enough.
- How often the deterministic path actually fails on real use (measure on device before building).
