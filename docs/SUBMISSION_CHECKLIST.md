# Fireworks Ultra-fast Buildathon submission checklist

Official pages were fetched on December 18, 2026:

- Rules: <https://ultra-fast-buildathon.fireworks.ai/rules>
- What to submit: <https://ultra-fast-buildathon.fireworks.ai/what-to-submit>
- Deadline: **Monday, December 21, 2026 at 04:59 UTC / 05:59 WAT** (Sunday, December 20 at 8:59 PM PST)

No public push, deployment, or online submission has been performed. This is a local baseline only.

## Required materials and current status

| Requirement | Status | Notes |
| --- | --- | --- |
| New project built during the event | Local baseline ready | New isolated folder; no prior project edits |
| Indie track, Open Weights Only | Selected per brief | Coding agent route: Nexus Auto with Fireworks-only providers; exact served coding model not exposed in session metadata |
| Project overview ≤180 characters | Draft only | Suggested draft: “Landbeat keeps a demo presenter’s place after a surprise 20-second cut: freeze the active cue, compare Prepared Close with Adapt, and append one locked close.” |
| Public GitHub repository | Not done | Requires explicit approval before pushing |
| Demo video with human speaker | Not recorded | AI-generated voiceover is prohibited; show a real input and a real run |
| Builder / track / coding agent / model option | Pending form entry | Codex via Nexus Auto, Fireworks-only, Indie / Open Weights Only |
| Private Nexus usage proof: Analytics → Usage | Not captured | Must show total tokens and model names from the registered Nexus account |
| Private Nexus usage proof: Savings | Not captured | Must show estimated savings and spend; add note explaining Nexus contribution |
| Human truth test | Not run | Gate: ≥2/3 pairs materially better with zero integrity failures; see `docs/TRUTH_TEST.md` |
| Live provider smoke | Two human-run CLI diagnostics; both approvals consumed | 48-token diagnostic: HTTP 200, `finish_reason: length`, exactly 48 completion tokens, no valid bridge (legacy `invalid_schema`, 1760.3 ms, served `deepseek-v4p1-flash-1214-ultrafast`, model `auto`, 1 request, 0 retries). 128-token CLI diagnostic (compiled smoke module changed in memory): HTTP 200, `stop`, served `deepseek-v4p1-flash-1214-ultrafast`, 7 validated words from `cue-a`, 104 completion tokens, 1852.5 ms, 0 retries. These are CLI observations, not app evidence. No live app call or retry; shared runtime floor is now 128. |
| Honest evidence / limitations | In docs | Distinguish test/replay from live; no fabricated usage or metrics |

## Demo video outline (when approved to record)

1. **Problem** — presenters already reading a pitch get a surprise time cut; a blank chat box loses their place and a fixed closing can drop an unsaid point.
2. **Walkthrough** — one keyboard-first screen; paste/break script; one locked closing; pure reducer; monotonic clock; rehearsal pace proxy; budget formula; verbatim closing appended by code.
3. **Working demo** — run the bundled Meter sample, press `R`, `C`, show the request starting while the cue stays frozen, press `Space` once for immediate handoff (validated bridge if still fitting, otherwise Prepared Close), compare modes, and show fallback/overrun honestly. Keep `TEST / REPLAY` visible for offline demo runs.
4. **Nexus feature** — say “My favorite feature about Fireworks Nexus is…” and finish with a concrete example from this build, without inventing usage numbers.
5. **Limits** — pace is not speech tracking; schema is not semantic truth; human truth test and live smoke remain pending.

## Before submitting

- [ ] Run the human truth test and record all six runs.
- [ ] If the gate passes, obtain a new approval for any further live smoke; both prior CLI approvals were consumed. Use `FIREWORKS_MODEL=auto`, no pinned endpoints, and record metadata only.
- [ ] Capture the two private redacted Nexus screenshots from the registered account.
- [ ] Decide whether to keep the offline `TEST / REPLAY` baseline or the verified live model for the submitted demo; label it accurately.
- [ ] Obtain explicit approval to create/push a public GitHub repository and submit the dashboard entry.
- [ ] Re-test all links and the timestamped entry before the cutoff.
