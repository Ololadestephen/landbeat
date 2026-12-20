import type { BudgetAtCut, BudgetAtReady } from './types';

function floorWithEpsilon(value: number): number {
  return Math.floor(value + 1e-9);
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

export function computeBudgetAtCut(input: {
  remainingTimeMs: number;
  currentCueWords: number;
  closingWords: number;
  paceWpm: number;
  transitionMarginMs: number;
}): BudgetAtCut {
  const safePace = Math.max(1, input.paceWpm);
  const currentCueTimeMs = (input.currentCueWords / safePace) * 60_000;
  const usableMs = Math.max(
    0,
    input.remainingTimeMs - currentCueTimeMs - input.transitionMarginMs,
  );
  const availableWords = floorWithEpsilon((usableMs * safePace) / 60_000);
  const bridgeWords = availableWords - input.closingWords;

  return {
    remainingTimeMs: input.remainingTimeMs,
    currentCueTimeMs: roundOne(currentCueTimeMs),
    transitionMarginMs: input.transitionMarginMs,
    availableWords,
    closingWords: input.closingWords,
    bridgeWords,
    overrun: availableWords < input.closingWords,
  };
}

export function computeBudgetAtReady(input: {
  remainingTimeMs: number;
  closingWords: number;
  paceWpm: number;
  transitionMarginMs: number;
}): BudgetAtReady {
  const safePace = Math.max(1, input.paceWpm);
  const usableMs = Math.max(
    0,
    input.remainingTimeMs - input.transitionMarginMs,
  );
  const availableWords = floorWithEpsilon((usableMs * safePace) / 60_000);
  const bridgeWords = availableWords - input.closingWords;

  return {
    remainingTimeMs: input.remainingTimeMs,
    transitionMarginMs: input.transitionMarginMs,
    availableWords,
    closingWords: input.closingWords,
    bridgeWords,
    overrun: availableWords < input.closingWords,
  };
}
