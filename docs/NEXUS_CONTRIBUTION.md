# Nexus contribution

## Route verification before writing

Before implementation, the local routing state was checked without printing secrets:

- `~/.codex/config.toml` had:
  - `model_provider = "fireworks-ai"`
  - `model = "nexus/auto"`
  - `x-nexus-providers = "fireworks"`
  - provider base URL `https://api.fireworks.ai/inference/v1`
- `~/.nexus/config.json` had `provider: "fireworks"`, `auto.providers: ["fireworks"]`, and `harnesses.codex.enabled: true`.
- The live Codex session rollout metadata for this thread recorded `model_provider: "fireworks-ai"` and `turn_context.model: "nexus/auto"`.

Caveat recorded for honesty: `nexus codex status` printed `Provider: Fireworks`, `Model: auto`, `Connection: on`, but `Auth: missing` / `Key stored: no` for the keychain. No `nexus login` or configuration change was performed. The active thread session metadata above was the route used for the work in this build.

## What Nexus did in this project

The coding work in this thread ran under the verified `nexus/auto` + Fireworks-only session route. That work included:

- architecture and scope decisions for the pure reducer, injected monotonic clock, cut budget, rehearsal pace estimator, and provider boundary;
- implementation of the TypeScript core, React UI, Express server, mock/replay provider, gated live provider, scripts, and tests;
- debugging the first browser run and E2E failures, including discovering the cross-session request-ID collision and making IDs session-unique;
- applying the final Landbeat rename and refactoring Adapt so the request starts on **C**, the validated result is staged privately, and first **Space** is the immediate handoff gate (bridge if still fitting, otherwise Prepared Close) with no wait state;
- adding the offline live-failure taxonomy and mocked fixtures for truncated, malformed, missing-content, envelope, validator, and HTTP-error cases, preserving only allowlisted metadata;
- raising the shared runtime minimum output-token cap from 48 to 128 while preserving the 180 upper cap and 3x scaling, and adding a mocked-upstream `/api/adapt` live-path regression test;
- writing the documentation, privacy/limits notes, truth-test protocol with a substantive Prepared Close baseline, live-smoke instructions, and this contribution record.

No usage totals, token counts, spend, savings, or served coding-model ID were inferred or fabricated. The coding route metadata exposes `nexus/auto`, not a specific served model. For official submission, capture the two required private redacted screenshots from the registered Nexus account:

1. **Analytics → Usage** with total tokens and model names.
2. **Savings** with estimated savings and spend.

Then add a short note describing how the Nexus activity above contributed to the project. Do not substitute mock-run telemetry for Nexus usage proof.
