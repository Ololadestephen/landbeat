import { MAX_SOURCE_CUE_IDS } from '../src/core/constants';
import type { AdaptRequest, TestScenario } from '../src/core/types';
import { countWords, tokenizeWords } from '../src/core/words';
import { ProviderError } from './errors';

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function prefixOfCue(
  cue: AdaptRequest['remainingCues'][number],
  budgetWords: number,
  maxChars: number,
): string | null {
  const words = tokenizeWords(cue.text).slice(0, budgetWords);
  while (words.length > 0 && words.join(' ').length > maxChars) {
    words.pop();
  }
  const text = words.join(' ');
  if (!text) {
    return null;
  }
  return /[.!?…]$/u.test(text) ? text : `${text}.`;
}

function buildExtractiveBridge(
  request: AdaptRequest,
): { bridge: string; sourceCueIds: string[] } {
  const selected: AdaptRequest['remainingCues'] = [];

  for (const cue of request.remainingCues.slice(0, MAX_SOURCE_CUE_IDS)) {
    const candidateText = [...selected, cue].map((item) => item.text.trim()).join(' ');
    const fits =
      countWords(candidateText) <= request.budgetWords &&
      candidateText.length <= request.maxChars;
    if (fits) {
      selected.push(cue);
      continue;
    }
    if (selected.length === 0) {
      const prefix = prefixOfCue(cue, request.budgetWords, request.maxChars);
      if (prefix) {
        selected.push({ id: cue.id, text: prefix });
      }
    }
    break;
  }

  if (selected.length === 0) {
    const first = request.remainingCues[0];
    const prefix = first ? prefixOfCue(first, request.budgetWords, request.maxChars) : null;
    if (first && prefix) {
      selected.push({ id: first.id, text: prefix });
    }
  }

  return {
    bridge: selected.map((cue) => cue.text.trim()).join(' '),
    sourceCueIds: selected.map((cue) => cue.id),
  };
}

export async function runTestReplayProvider(
  request: AdaptRequest,
  scenario: TestScenario,
  signal: AbortSignal,
  slowDelayMs = 6_000,
): Promise<{ raw: unknown; servedModel: null }> {
  if (scenario === 'slow') {
    await abortableDelay(slowDelayMs, signal);
  } else if (scenario === 'provider_error' || scenario === 'invalid_schema' || scenario === 'ungrounded') {
    await abortableDelay(40, signal);
  } else {
    await abortableDelay(35, signal);
  }

  if (scenario === 'provider_error') {
    throw new ProviderError('provider_error', { upstreamStatus: 502 });
  }

  const firstCueId = request.remainingCues[0]?.id ?? 'cue-1';
  if (scenario === 'invalid_schema') {
    return {
      raw: { bridge: 'This mock shape is intentionally invalid.', extraField: true },
      servedModel: null,
    };
  }
  if (scenario === 'ungrounded') {
    return {
      raw: { bridge: 'Xylophone.', sourceCueIds: [firstCueId] },
      servedModel: null,
    };
  }

  return {
    raw: buildExtractiveBridge(request),
    servedModel: null,
  };
}
