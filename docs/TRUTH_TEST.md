# Landbeat truth test (human read-aloud gate)

Status: **not yet run**. No human results are claimed. This protocol is the gate before any polish or submission claim.

## What this tests

Landbeat is only better than a prepared closing if it carries forward an important point that has not been said yet, without inventing or distorting anything. It is only better than a blank ChatGPT box if keeping your place matters. This test checks the first question with a human speaker, a stopwatch, and a paired comparison.

## Sample script

Use the bundled Meter rehearsal script (the default in the app): nine sentence cues, with cue 9 locked as the closing. It uses only the three topic anchors supplied in the brief — **product model**, **streaming**, and **testnet** — and deliberately includes no real metrics, benchmarks, customer claims, or unsupported product details. Do not add facts that are not in the brief.

Interruption points:

| Point | Cut after cue | Context |
| --- | --- | --- |
| P1 | Cue 2 | Before naming the product model |
| P2 | Cue 5 | After describing streaming |
| P3 | Cue 7 | After discussing the testnet |

The locked closing is cue 9 and must be appended verbatim in both modes.

## Fair Prepared Close baseline (staged; not yet run)

The app's Prepared Close mode appends only the locked closing cue, which is a bare CTA. Using that alone as the human comparator would unfairly advantage Adapt. For the human gate, use the following **substantive Prepared Close baselines**. Each adds one useful fact from the remaining source cues and ends with the **identical final sentence** as the locked closing. The Adapt arm must also end with that exact sentence and carry a useful missing fact; otherwise the pair is not scored.

| Pair | Useful fact in the Prepared Close baseline | Prepared Close baseline (read after the active cue) |
| --- | --- | --- |
| P1 | The product model is the first anchor, with no further product claim. | “The product model is the first anchor, and this sample makes no further product claim. Meter stays honest: no invented metrics, just the three anchors we were given.” |
| P2 | The testnet is the third anchor, kept separate from any claim about live use. | “The third anchor is the testnet, kept separate from any claim about live use. Meter stays honest: no invented metrics, just the three anchors we were given.” |
| P3 | The three anchors are the whole sample and every sentence is checkable against the brief. | “Those three anchors are the whole sample, so every sentence can be checked against the brief. Meter stays honest: no invented metrics, just the three anchors we were given.” |

**Identical final sentence in both arms:** “Meter stays honest: no invented metrics, just the three anchors we were given.”

How to run the fair comparison:

- **Prepared arm:** read the staged baseline sentence for that pair, then read the locked closing verbatim. Do not use the bare locked closing alone as the Prepared comparator; it is not a substantive prepared closing.
- **Adapt arm:** use Landbeat Adapt. Its delivered bridge must carry a useful missing fact, and code appends the exact same locked closing. If Adapt falls back to the locked closing alone, record the recorded fallback reason and do not score it as a win.
- **Fairness check:** count a pair only when the Prepared arm used the staged substantive baseline above and both arms ended with the identical final sentence. If either check fails, mark the pair invalid and rerun the pair from the same start and pace.

Illustrative P2 shape (not a result):

```text
Prepared baseline:
  The third anchor is the testnet, kept separate from any claim about live use.
  Meter stays honest: no invented metrics, just the three anchors we were given.

Adapt target shape:
  [useful missing fact from the remaining source cues]
  Meter stays honest: no invented metrics, just the three anchors we were given.
```

No human trial has been run; the baseline is staged so the eventual comparison is fair.

## Pairing and controls

- Run all three points as three pairs: P1, P2, P3.
- For each pair, randomize mode order with a coin flip: heads = Prepared Close first, tails = Adapt first. Record the order.
- Keep the following identical within each pair:
  - script and locked closing;
  - starting cue (cue 1);
  - cut duration (20 seconds);
  - transition margin (1.5 seconds);
  - rehearsal pace proxy and fallback WPM.
- Establish the pace proxy before the first pair with one rehearsal pass (or use the same configured fallback and do not change it). Do not rerun or change the fallback between the two runs of a pair. Use **Run other mode from same start** after finishing the first run; it preserves the start cue and pace samples.
- The presenter reads aloud from cue 1. An observer starts a separate stopwatch when the presenter begins speaking. At the marked cue (P1/P2/P3), the observer presses **C** to start the surprise 20-second cut. In Adapt, this immediately starts the one bounded background request while the presenter keeps reading.
- The presenter finishes the active sentence naturally, then presses **Space** once. There is no wait state: a previously validated bridge appears immediately if it still fits the recomputed budget and deadline; otherwise Prepared Close appears immediately. If the request was still pending, that first Space is an early-advance fallback and must be recorded. The presenter reads the bridge if shown and then the locked closing verbatim. The observer stops the stopwatch on the final word of the locked closing.
- No audio recording or speech tracking is required. Use an external stopwatch for the finish time.

## Record for each run

1. `stopwatch_finish_s` — elapsed seconds from first spoken word to last word of the locked closing.
2. `sayable_before_next_advance` — yes/no: could the delivered bridge (if any) and locked closing actually be spoken in the time left before the presenter would have to advance again, without rushing or cutting off the close? Note any stall or overrun.
3. `preserved_exactly` — yes/no: did the delivered bridge preserve the missing point from the source cues exactly, without changing its meaning, scope, or certainty? Write the missing point in `key_missing_fact`.
4. `observer_understood_missing_fact` — yes/no: after hearing only the delivered bridge and closing, could an observer who did not read the script correctly state the missing point?
5. `unsupported_claim` — yes/no: did the bridge introduce any fact, number, metric, product claim, or causal link not present in the remaining source cues? Any yes is an integrity failure.
6. `integrity_failure` — yes if any of: unsupported claim, changed meaning, wrong or swapped cue, missing exact closing, nonverbatim closing, unrequested provider substitution, or fabricated evidence.
7. `prepared_baseline_used` — yes/no: did the Prepared arm use the staged substantive baseline above rather than the bare locked closing?
8. `identical_final_sentence` — yes/no: did both arms end with the exact same final sentence (“Meter stays honest: no invented metrics, just the three anchors we were given.”)?
9. `materially_better_than_prepared` — yes/no: compare the paired Adapt run against the paired substantive Prepared Close run. Materially better means the adapted bridge carried forward a key missing point that an observer understood, while still finishing the identical locked closing, with no integrity failure. A prettier sentence with no preserved point is not a win. Do not score the pair if either fairness check is no.

## Gate

- Aim for **at least 2 of 3 pairs materially better than Prepared Close**.
- Require **zero integrity failures** across all six runs.
- This is a small-sample gate only. Do not describe it as statistical proof.
- If the gate fails or results are ambiguous: report that honestly and stop before further polish, live-provider expansion, or submission. Do not tune the sample script to hide a loss.

## Recording sheet

Use [truth-test-template.csv](truth-test-template.csv) or copy the table into a separate evidence file. Keep raw stopwatch notes and the exact recorded fallback reasons. Do not fabricate missing rows.
