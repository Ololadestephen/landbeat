# Landbeat

**Keep your place when the clock moves.**

Landbeat is a keyboard-first cue card for demo presenters who are already reading a pitch when a surprise 20-second cut lands. It freezes the active sentence, keeps exactly one locked closing, and lets you compare two recoveries from the same cut:

- **Prepared Close** — after the active cue, go straight to the locked closing.
- **Adapt** — start one bounded background request when the cut lands, keep reading, and let the first **Space** show a validated bridge only if it still fits; otherwise show the locked closing immediately.

The bundled baseline is **offline** and permanently labeled **TEST / REPLAY**. Two human-run CLI smoke observations are recorded in [docs/LIVE_SMOKE.md](docs/LIVE_SMOKE.md): a 48-token diagnostic hit `finish_reason: length` with exactly 48 completion tokens and no valid bridge; a 128-token diagnostic returned `stop`, `deepseek-v4p1-flash-1214-ultrafast`, 7 validated words from `cue-a`, and 104 completion tokens in 1852.5 ms. Both were human-run CLI observations, not app evidence; both approvals are consumed and no live app call or retry was made.

## Run locally

Requires Node.js 22 or newer (tested on Node 25) and npm. The E2E suite also uses installed Google Chrome through Playwright.

```bash
npm install
npm run demo
```

Open <http://127.0.0.1:4173>. The app loads a nine-cue Meter rehearsal sample, with the last cue locked as the closing.

Ten-second demo:

1. Press **R** to start the run.
2. Press **C** when the surprise cut lands — the active sentence freezes, a 20-second clock starts, and Adapt starts its one bounded request immediately while you keep reading.
3. Press **Space** once to finish the active cue — no wait state: a previously validated bridge appears immediately if it still fits; otherwise Prepared Close appears immediately.
4. Press **Space** for the locked close, then **Space** to finish.
5. Press **M** in setup to switch to Prepared Close, or use **Run Prepared Close from same start** after a run to compare.

One local path is enough for evaluation: `npm install && npm run demo`. For development with Vite hot reload, use `npm run dev` after `npm install` (server on `127.0.0.1:4173`, Vite on `127.0.0.1:5173`).

## Screenshots from the offline baseline

Captured from the built app on `127.0.0.1:4173` in `TEST / REPLAY` mode.

| Setup | Cut freezes the cue |
| --- | --- |
| ![Landbeat setup](docs/screenshots/01-setup.png) | ![Landbeat cut active](docs/screenshots/02-cut.png) |

| Bridge validated early, cue unchanged | Adapted bridge |
| --- | --- |
| ![Bridge validated early, cue unchanged](docs/screenshots/03-bridge-staged.png) | ![Adapted bridge](docs/screenshots/04-adapted-bridge.png) |

![Run complete](docs/screenshots/05-finished.png)

## Keyboard

| Context | Keys | Action |
| --- | --- | --- |
| Setup | `M` | Toggle Prepared Close / Adapt |
| Setup | `R` | Start run |
| Setup | `⌘/Ctrl + Enter` | Break the script text into cues |
| Setup / Rehearsal | `Tab` | Move focus normally; shortcuts pause inside text inputs |
| Rehearsal | `Space`, `→` | Complete the current cue and record the gap |
| Rehearsal | `Esc` | Finish rehearsal early |
| Run | `Space`, `→`, `Enter` | Next cue / finish active cue and hand off immediately / show the next visible cue |
| Run | `C` | Start the 20-second cut (only while a source cue is active) |
| Run | `Esc` | Back to setup |
| Finished | `Esc` | Back to setup |

Focus moves to the presenter stage when a run or rehearsal starts, to the completion heading when a run finishes, and to **Start run** when returning to setup. Space/Enter on a focused button activates that button once rather than double-firing the global shortcut.

## What is implemented

- One screen with script paste, sentence-level cue breaking, exactly one locked closing, mode toggle, start cue, rehearsal pace, and transition margin.
- A pure reducer in `src/core/reducer.ts`; all timestamps are injected monotonic milliseconds from `performance.now()`.
- A 20-second cut that freezes the active sentence and **never swaps the cue in view** while the speaker keeps reading or while a response validates privately.
- Conservative cut-time estimate and an actual ready-time recomputation using completed-cue state.
- Rehearsal pace proxy from elapsed gaps between completed cues, with fallback WPM, pause exclusion, outlier exclusion, median shrink toward fallback, and bounded clamping.
- Adapt starts one strict structured bridge request on **C** with the full active cue reserved and the closing protected. It stages a validated result privately, revalidates it at first advance, has no wait state, aborts on first advance/unmount, and rejects late/stale results by request ID.
- Verbatim locked closing appended by code, never requested from the model.
- Full run telemetry: cut-to-validated cue, served model if returned, ready/validation/next-advance margins, estimated bridge and closing read times, budget breakdown, request ID, and fallback reason.
- Same-cut comparison table that flags whether the latest Prepared Close and Adapt runs used the same start, script, closing, margin, and rehearsal pace.
- Offline mock provider with visible fault scenarios: healthy, slow/timeout, provider error, invalid schema, and unsupported words.
- Server-only live provider boundary behind explicit environment gates; the workspace made no live app call. Two human-run CLI smoke observations (48-token and 128-token diagnostics) are documented above and in `docs/LIVE_SMOKE.md`.

## Cut math

At cut time, with the active cue charged conservatively at its **entire** word count:

```text
cueTimeMs       = activeCueWords / paceWpm * 60_000
usableMs        = max(0, remainingTimeMs - cueTimeMs - transitionMarginMs)
availableWords  = floor(usableMs * paceWpm / 60_000)
bridgeWords     = availableWords - lockedClosingWords
```

At cut time, Adapt starts its one background request only if this conservative budget is positive and uncovered source cues remain. A validated result is held privately; the visible sentence does not change.

At first advance (the presenter marks the frozen cue complete), `remainingTimeMs` is the actual time left before the absolute cut deadline, `cueTimeMs = 0`, and covered cues are excluded from the remaining source set. The same formula runs again as the **ready-by-first-advance gate**:

- A previously validated bridge is shown immediately only if it still fits the recomputed budget and deadline.
- `bridgeWords <= 0` and `availableWords >= closingWords` → reject the bridge as **no budget** and show Prepared Close immediately.
- `availableWords < closingWords` → flag **overrun** honestly: not enough time for even the locked close; show it verbatim immediately.
- A request still pending at first Space is aborted/invalidated (`early_advance`) and Prepared Close is shown immediately.
- Timeout, provider error, invalid schema, over-budget output, ungrounded output, duplicate request, or server failure while reading stages Prepared Close; first Space shows it immediately with the recorded reason. There is no extra Enter/Space to pull a ready bridge.

## Pace proxy

Landbeat does not do speech recognition or claim to track speech. In rehearsal mode it records elapsed time between completed cues and converts each clean gap into a words-per-minute proxy:

- Gaps longer than `max(12s, 2.5 × expected cue duration at fallback)` are counted as pauses and excluded.
- Gaps shorter than 1 second or outside 40–360 WPM are excluded as outliers.
- The median of clean samples is shrunk toward the configured fallback with two fallback pseudo-samples.
- The estimate is clamped to `max(50, 0.55 × fallback)` through `min(300, 1.75 × fallback)`.

No rehearsal samples means the configured fallback is used. Runs use the rehearsal estimate; they do not silently rewrite it during the presentation.

## Provider modes and labels

| Mode | Label | Network | When |
| --- | --- | --- | --- |
| `test` (default) | `TEST / REPLAY · NO NETWORK` | None | Local demo, all automated tests |
| `replay` | `TEST / REPLAY · NO NETWORK` | None | Alias for the same offline mock boundary |
| `live` | `LIVE · FIREWORKS · LIVE NETWORK` | Fireworks only | Requires all gates below |

Live mode is disabled unless all of these are present server-side:

```bash
LANDBEAT_PROVIDER=live
LANDBEAT_LIVE_APPROVED=1
FIREWORKS_API_KEY=...          # server-only; never VITE_* and never returned by /api/status
FIREWORKS_MODEL=auto             # Nexus Auto smoke; do not call pinned endpoints
# optional: FIREWORKS_BASE_URL=https://api.fireworks.ai/inference/v1
```

See `.env.example`. The live path uses one `chat/completions` request with a strict JSON schema, `stream: false`, `max_tokens = min(180, max(128, budgetWords * 3))` (128 for a 12-word bridge), a server timeout shorter than the client timeout, no retry, and no prompt/body logging. It never sends the locked closing text; only remaining source cue text, cue IDs, covered IDs, and budget limits are eligible.

**Both human-run CLI smoke approvals are consumed and not retried.** The 48-token diagnostic returned HTTP 200 with `finish_reason: length`, exactly 48 completion tokens, and no valid bridge (legacy label `invalid_schema`, 1760.3 ms, served `deepseek-v4p1-flash-1214-ultrafast`, model `auto`, one request, zero retries). A human-run 128-token diagnostic changed only the compiled smoke module in memory and returned HTTP 200, `finish_reason: stop`, `deepseek-v4p1-flash-1214-ultrafast`, 7 validated words from `cue-a`, 104 completion tokens, 1852.5 ms, no retries. These are CLI observations, not app evidence. The shared runtime provider request now uses the same 128 minimum output-token floor while keeping the 180 cap and 3x scaling; see [docs/LIVE_SMOKE.md](docs/LIVE_SMOKE.md).

## Tests and checks

```bash
npm run typecheck   # TypeScript, no emit
npm test            # 76 unit tests: budget, pace, contracts, reducer, provider boundary, /api/adapt live path + mocked failure fixtures
npm run test:e2e    # 11 Playwright tests in installed Chrome against localhost only
npm run build       # Vite client bundle + bundled Node server and smoke script
npm run smoke:live  # Refuses without explicit live approval; sends no request
```

The E2E suite blocks and asserts against every request to a non-local host. It covers the actual keyboard path, focus handling, exact closing text, same-cut comparison, request start on **C** before any Space, private staging while the frozen sentence stays visible, ready-first-Space bridge handoff, early-first-Space Prepared Close, late completion ignored, timeout, provider error, invalid schema, zero budget, overrun, slow rehearsal pace, stale/duplicate request handling at the API, request bounds, CSP headers, and telemetry content. Unit tests mock the live provider fetch and cover the actual `/api/adapt` live request path (`model: auto`, strict schema, `max_tokens: 128`, one request, dedupe, output validation, truncation fallback), `truncated_completion`, `malformed_json`, `validator_rejection`, `missing_content`, `envelope_invalid`, valid success metadata, HTTP errors, and strict grounded/budget checks.

In this workspace's sandbox, binding localhost and launching headless Chrome required approval; all tests still used only `127.0.0.1`. No automated test calls Fireworks.

## Truth-test gate

The human read-aloud gate has **not** been run. No claim of better retention, better finishing, or a benchmark win is made. Use [docs/TRUTH_TEST.md](docs/TRUTH_TEST.md) and [docs/truth-test-template.csv](docs/truth-test-template.csv).

The bundled Meter script is a rehearsal skeleton using only the three supplied anchors — product model, streaming, and testnet — and explicitly avoids real metrics or invented product claims. The gate is: at least 2 of 3 paired runs materially better than Prepared Close with **zero** integrity failures; small-sample evidence only. If that gate fails, report it and stop before polish or submission.

## Privacy and limits

See [docs/PRIVACY_AND_LIMITS.md](docs/PRIVACY_AND_LIMITS.md). Key points:

- Offline baseline has no accounts, audio, analytics, slide imports, integrations, or external requests.
- Telemetry JSON contains IDs, counts, timings, and reasons; it does not include script, closing, prompt, or bridge text.
- Schema and lexical provenance checks are structural safeguards, not a proof of semantic truth. The human truth test remains required.
- Served model is recorded only when the provider response returns it; it is never inferred from latency. No cache-hit inference is made.

## Nexus contribution and buildathon status

See [docs/NEXUS_CONTRIBUTION.md](docs/NEXUS_CONTRIBUTION.md) for the verified route and exact contribution, and [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md) for the official rules/checklist mapping. No public push, deployment, or online submission has been performed.

- Official rules: <https://ultra-fast-buildathon.fireworks.ai/rules>
- Submission checklist: <https://ultra-fast-buildathon.fireworks.ai/what-to-submit>
- Deadline: Monday, December 21, 2026 at 04:59 UTC / 05:59 WAT

## Project map

```text
src/core/       pure types, word/sentence helpers, pace estimator, budget math, contracts, reducer, sample
src/lib/        monotonic clock, formatting, client request with abort/timeout, polling hook
src/components/ setup, rehearsal, presenter stage, sidebars, header, key hints
server/         Express API, request validation, prompt/schema, TEST / REPLAY provider, gated live provider
tests/          unit tests and Playwright E2E tests
scripts/        live smoke gate and dev launcher
docs/           truth test, privacy/limits, Nexus contribution, submission checklist, live smoke
```

