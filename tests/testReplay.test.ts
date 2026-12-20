import { describe, expect, it } from 'vitest';
import { validateModelOutput } from '../src/core/contracts';
import type { AdaptRequest } from '../src/core/types';
import { ProviderError } from '../server/errors';
import { runTestReplayProvider } from '../server/testReplay';

const request: AdaptRequest = {
  requestId: 'req-test',
  budgetWords: 20,
  maxChars: 160,
  paceWpm: 140,
  transitionMarginMs: 1_500,
  remainingCues: [
    {
      id: 'cue-2',
      text: 'It names only three anchors from the brief, starting with the product model.',
    },
    {
      id: 'cue-3',
      text: 'The product model is the first anchor, and this sample makes no further product claim.',
    },
  ],
  coveredCueIds: ['cue-1'],
};

describe('test/replay provider', () => {
  it('returns an extractive bounded bridge and never claims a served model', async () => {
    const result = await runTestReplayProvider(
      request,
      'ok',
      new AbortController().signal,
    );
    const validated = validateModelOutput(
      result.raw,
      request.remainingCues,
      request.budgetWords,
      request.maxChars,
    );

    expect(result.servedModel).toBeNull();
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.bridgeWords).toBeLessThanOrEqual(request.budgetWords);
      expect(validated.sourceCueIds.length).toBeGreaterThan(0);
      expect(validated.sourceCueIds.every((id) => id.startsWith('cue-'))).toBe(true);
    }
  });

  it('truncates extractively when the first remaining cue exceeds the budget', async () => {
    const tight: AdaptRequest = { ...request, budgetWords: 7, maxChars: 56 };
    const result = await runTestReplayProvider(
      tight,
      'ok',
      new AbortController().signal,
    );
    const validated = validateModelOutput(
      result.raw,
      tight.remainingCues,
      tight.budgetWords,
      tight.maxChars,
    );
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.bridgeWords).toBeLessThanOrEqual(7);
      expect(validated.bridge.length).toBeLessThanOrEqual(56);
    }
  });

  it('aborts a slow mock request without falling through to another provider', async () => {
    const controller = new AbortController();
    const promise = runTestReplayProvider(request, 'slow', controller.signal, 5_000);
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('throws a bounded provider error for the error scenario', async () => {
    await expect(
      runTestReplayProvider(request, 'provider_error', new AbortController().signal),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it('produces invalid schema and ungrounded mocks that the shared validator rejects', async () => {
    const signal = new AbortController().signal;
    const invalid = await runTestReplayProvider(request, 'invalid_schema', signal);
    expect(
      validateModelOutput(invalid.raw, request.remainingCues, 20, 160),
    ).toEqual({ ok: false, reason: 'invalid_schema' });

    const ungrounded = await runTestReplayProvider(request, 'ungrounded', signal);
    expect(
      validateModelOutput(ungrounded.raw, request.remainingCues, 20, 160),
    ).toEqual({ ok: false, reason: 'ungrounded_output' });
  });
});
