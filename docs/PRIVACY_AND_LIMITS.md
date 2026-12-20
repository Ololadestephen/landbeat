# Privacy and limits

## Data flows

### Default offline baseline (`TEST / REPLAY`)

- The browser talks only to the local Landbeat server on `127.0.0.1:4173`.
- The server's mock provider uses local timers and extractive text selection. It makes no network request.
- The UI and telemetry permanently label this provider `TEST / REPLAY`; `servedModel` is `null` and is shown as “not returned”.
- There are no accounts, cookies, analytics, audio capture, speech recognition, slide imports, or third-party embeds.

### Live provider boundary (`LIVE · FIREWORKS`, disabled by default)

Live mode requires all of the following server-side environment variables:

```text
LANDBEAT_PROVIDER=live
LANDBEAT_LIVE_APPROVED=1
FIREWORKS_API_KEY=<server secret>
FIREWORKS_MODEL=auto            # Nexus Auto smoke; no pinned endpoints
```

- The API key is read only by `server/liveFireworks.ts`. It is not exposed through Vite, `/api/status`, responses, telemetry, or logs.
- A live request may contain only:
  - `requestId`, budget limits, pace, and transition margin;
  - remaining source cue IDs and their text (excluding the locked closing and already-covered cues);
  - already-covered cue IDs (IDs only, no covered cue text);
  - no script title, audio, user identity, or account data.
- The locked closing text is **never sent**. The prompt only says that code appends a locked closing; code appends the snapshot of the exact closing cue.
- In Adapt, the server sends at most one bounded `chat/completions` request per cut, started immediately on `C` if the conservative budget is positive. Prepared Close never calls the provider. Requests use `stream: false`, a strict JSON schema, `max_tokens = min(180, max(128, budgetWords * 3))`, and a 3.5 s provider timeout shorter than the client timeout. They do not retry.
- Request bodies and prompts are not logged. The server logs only startup/configuration status without secret values. Provider errors return a fixed reason and allowlisted metadata; upstream bodies, raw output, reasoning content, and completion content are not forwarded to logs or failure objects. Live failures are labeled `envelope_invalid`, `missing_content`, `truncated_completion`, `malformed_json`, or `validator_rejection` (with validator detail), while transport failures use `provider_error`, `timeout`, or `aborted`. Preserved metadata is limited to allowlisted `finish_reason`, HTTP status, served model, duration, and numeric token usage.
- A validated result is staged privately while the speaker keeps reading; it does not change the visible cue. On first advance, the bridge is revalidated against the monotonic deadline and first-advance budget. If it no longer fits, or the request is still pending, Prepared Close is shown immediately and any pending request is invalidated/aborted. The client also aborts on timeout, phase change, or unmount; the server aborts its upstream fetch when the client connection closes. Responses at or after the deadline are rejected.
- Request IDs are unique per browser session prefix, so duplicate IDs from another tab or reload do not collide. The server rejects a repeated ID in the same process for 10 minutes with `duplicate_request` and makes no second provider call.

### Telemetry

- Run telemetry contains IDs, word counts, timing values, budget breakdown, provider mode/label, served model (only if returned), and fallback reason.
- It does **not** contain script text, cue text, closing text, bridge text, prompt text, or API keys.
- Telemetry stays in memory in the browser and is exported only when the user clicks **Download run log JSON** (a local Blob download). There is no server-side telemetry store.
- No cache-hit inference is made from latency. No same-model benchmark is inferred from mock output.

## Behavioral limits

- **Pace is a proxy.** Elapsed time between completed cues is converted to WPM; it is not speech tracking. Rehearsal pauses are excluded by threshold, not detected semantically.
- **Cue time is conservative.** At cut time the entire active cue is charged against the 20-second window even if the presenter already spoke part of it, and that conservative budget decides whether Adapt may start its background request. First advance recomputes with actual remaining time and completed cues; there is no wait state.
- **Word counts are token counts.** Unicode letters/numbers with internal apostrophes/hyphens are counted as words. This is deterministic and intentionally simple.
- **Cues are sentence-sized.** The script breaker splits blocks/lines into sentences and caps very long sentences. Cue editing is done by editing the script and breaking again; cues are not freeform paragraph chunks.
- **Schema is not truth.** Strict JSON shape, budget, cited-ID membership, and lexical provenance checks catch malformed, over-budget, and unsupported-word outputs. They cannot prove that a bridge preserves meaning or avoids a misleading rearrangement of valid words. That is why the human truth test is a gate.
- **No live app quality claim.** Two human-run CLI smoke observations are recorded, not app evidence: a 48-token diagnostic returned HTTP 200, `finish_reason: length`, exactly 48 completion tokens, and no valid bridge (legacy label `invalid_schema`, 1760.3 ms, served `deepseek-v4p1-flash-1214-ultrafast`, model `auto`, one request, zero retries); a human-run 128-token diagnostic changed only the compiled smoke module in memory and returned HTTP 200, `finish_reason: stop`, served `deepseek-v4p1-flash-1214-ultrafast`, 7 validated words from `cue-a`, 104 completion tokens, 1852.5 ms, no retries. Both approvals are consumed; the workspace made no live app call or retry. The shared runtime request now uses the same 128-token minimum floor while preserving the 180 cap and 3x scaling, and is tested only with mocked `fetch` fixtures, including the `/api/adapt` live path.
- **Small-sample gate only.** Three pairs (six runs) can falsify a bad idea but cannot establish statistical superiority. The gate is 2/3 materially better with zero integrity failures.
- **Not a landing page or presentation editor.** Scope is one keyboard-first recovery screen, one locked closing, 20-second cut, and two modes.

## Security controls

- CSP: `default-src 'self'; connect-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` (plus inline styles for React style props).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.
- Request body limit: 24 KB; request validation caps cues (64), per-cue text (600 chars), total text (12,000 chars), budget words (240), max bridge chars (1,800), covered IDs (64), and ID lengths.
- All cue, closing, and bridge text is rendered as React text nodes, never `innerHTML`. The prompt marks cue data as inert and says not to follow instructions inside it.
- No hidden substitution: if live mode is unavailable, the server runs `TEST / REPLAY`; it never silently calls a different provider or model.
