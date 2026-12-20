# Live smoke observations and failure taxonomy

The offline baseline remains `TEST / REPLAY`. **Both human-run CLI smoke approvals are consumed and are not retried.** No live app endpoint calls, Nexus updates, key changes, deployments, or submissions are made by this workspace.

## Human-run CLI smoke observations

These are observations from human-run CLI diagnostics, **not app evidence** and not `/api/adapt` runtime evidence.

| Run | Trigger | Result | Safe metadata observed |
| --- | --- | --- | --- |
| 48-token diagnostic (user-run) | 48 max output tokens | HTTP 200, `finish_reason: length`, exactly 48 completion tokens, no valid bridge; the pre-change code reported the legacy label `invalid_schema` | 1760.3 ms, served `deepseek-v4p1-flash-1214-ultrafast`, model `auto`, one request, zero retries |
| 128-token diagnostic (Stephen) | Changed only the compiled smoke module in memory to allow 128 tokens | HTTP 200, `finish_reason: stop`, 7 validated words from `cue-a` | Served `deepseek-v4p1-flash-1214-ultrafast`, model `auto`, 104 completion tokens, elapsed 1852.5 ms, no retries |

The 48-token run showed the completion hitting the output-token cap and returning no valid bridge. The 128-token CLI diagnostic returned a stopped, validated bridge with 104 completion tokens. That evidence motivated the narrow shared runtime change below; neither diagnostic was an app `/api/adapt` call.

## Safe distinct labels in the provider

The live provider preserves only allowlisted metadata and returns distinct fixed labels:

| Label | Meaning |
| --- | --- |
| `envelope_invalid` | HTTP 200 body is not JSON or is not a valid response envelope with a `choices` array |
| `missing_content` | Envelope is valid but `choices[0].message.content` is absent, non-string, or empty |
| `truncated_completion` | The provider reports `finish_reason: "length"`; rejected even if partial JSON happens to parse |
| `malformed_json` | Content is present but is not parseable JSON |
| `validator_rejection` | Parsed JSON fails the existing strict schema, budget, or lexical-provenance checks; `validatorDetail` preserves `invalid_schema`, `over_budget`, `ungrounded_output`, or `empty_output` |
| `provider_error` | Non-2xx HTTP or transport error |
| `timeout` / `aborted` / `live_not_approved` | Existing timeout, abort, and disabled-live gates |

No raw model output, reasoning content, prompts, cue text, closing text, or secrets are returned in these failure objects or logged.

### Preserved safe metadata

When available, the provider, `/api/adapt` responses, telemetry, and smoke output preserve only:

- allowlisted `finish_reason`: `stop`, `length`, `content_filter`, `tool_calls`, `function_call`, or `null`;
- `httpStatus`;
- `servedModel`;
- measured provider `durationMs`;
- numeric `usage`: `promptTokens`, `completionTokens`, `totalTokens` (each number or `null`).

`meta` is attached to both actual success and failure results. The app telemetry records these fields and the UI displays them; it still never includes script, closing, prompt, bridge, or reasoning text.

## Narrow runtime token-cap change

The shared runtime provider request in `server/liveFireworks.ts` now computes:

```text
max_tokens = min(180, max(128, budgetWords * 3))
```

- A 12-word bridge sends **128**.
- The existing upper cap of **180** and 3x scaling are preserved.
- Spoken word/character limits, strict validation, the 3.5 s provider timeout, overall cut deadlines, exact locked closing, immediate fallback, server-side key handling, and redacted metadata are unchanged.

## Smoke command (requires a new approval; do not run now)

```bash
LANDBEAT_PROVIDER=live \
LANDBEAT_LIVE_APPROVED=1 \
LANDBEAT_LIVE_SMOKE_APPROVED=1 \
FIREWORKS_API_KEY="$FIREWORKS_API_KEY" \
FIREWORKS_MODEL="auto" \
npm run smoke:live
```

Use the current Fireworks-only Nexus Auto route with `FIREWORKS_MODEL=auto`. Do **not** call pinned model endpoints; earlier pinned endpoint attempts were confirmed to return 403 on this plan. Do not change keys or route as part of a smoke. The script makes at most one request, uses the shared bounded `max_tokens` rule, does not retry, and prints metadata only.

## Further request change proposal (separate approval; not made)

The 128-token CLI diagnostic is evidence that a stopped, validated bridge is possible at this cap, but it is not app runtime evidence. No further request change is made here. Any future proposal — for example changing the 180 upper cap, altering the schema, or adjusting the 3.5 s timeout — requires a new approval, a specific hypothesis, and offline evidence first. The consumed approvals will not be retried.

## Offline fixture coverage

`tests/liveFireworks.test.ts` and `tests/liveApi.test.ts` mock `fetch` and verify, without network:

- valid output with `finish_reason: stop` and preserved safe metadata;
- the 128 floor for a 12-word bridge and the preserved 180 upper cap / 3x scaling;
- the `/api/adapt` live path: requested model `auto`, strict schema, `max_tokens: 128`, one upstream request, duplicate-ID rejection with no second request, output validation, HTTP-error metadata, and no body leakage;
- `finish_reason: length` plus partial JSON → `truncated_completion` and reducer fallback without waiting;
- `finish_reason: stop` plus invalid JSON → `malformed_json`;
- `finish_reason: stop` plus wrong shape → `validator_rejection` / `invalid_schema`;
- missing content → `missing_content`;
- invalid envelope shape and unparseable HTTP 200 body → `envelope_invalid`;
- ungrounded output and over-budget output → `validator_rejection` with detail, preserving strict checks;
- HTTP 500 → `provider_error` with status, model, duration, and numeric usage, without leaking the upstream body;
- omitted model/usage remain `null`;
- live gates unset → `live_not_approved` with zero fetches.
