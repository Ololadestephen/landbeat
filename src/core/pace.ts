import {
  DEFAULT_FALLBACK_WPM,
  MAX_FALLBACK_WPM,
  MIN_FALLBACK_WPM,
} from './constants';
import type { PaceSample, PaceStats } from './types';

const MIN_CLEAN_SAMPLE_MS = 1_000;
const MIN_SAMPLE_WPM = 40;
const MAX_SAMPLE_WPM = 360;
const MIN_PACE_BOUND_WPM = 50;
const MAX_PACE_BOUND_WPM = 300;
const MIN_PAUSE_MS = 12_000;
const PAUSE_MULTIPLIER = 2.5;
const FALLBACK_WEIGHT = 2;

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function median(values: number[]): number | null {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[middle] ?? null;
  }
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

export function clampFallbackWpm(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_FALLBACK_WPM;
  }
  return Math.min(MAX_FALLBACK_WPM, Math.max(MIN_FALLBACK_WPM, Math.round(value)));
}

export function computePaceStats(
  samples: PaceSample[],
  fallbackWpmInput: number,
): PaceStats {
  const fallbackWpm = clampFallbackWpm(fallbackWpmInput);
  const lowerBoundWpm = roundOne(
    Math.max(MIN_PACE_BOUND_WPM, fallbackWpm * 0.55),
  );
  const upperBoundWpm = roundOne(
    Math.min(MAX_PACE_BOUND_WPM, fallbackWpm * 1.75),
  );

  const cleanPaces: number[] = [];
  let pauseSamples = 0;
  let outlierSamples = 0;

  for (const sample of samples) {
    if (!Number.isFinite(sample.words) || sample.words <= 0) {
      outlierSamples += 1;
      continue;
    }

    const expectedMs = (sample.words / fallbackWpm) * 60_000;
    const pauseThresholdMs = Math.max(MIN_PAUSE_MS, expectedMs * PAUSE_MULTIPLIER);
    if (sample.elapsedMs > pauseThresholdMs) {
      pauseSamples += 1;
      continue;
    }

    if (!Number.isFinite(sample.elapsedMs) || sample.elapsedMs < MIN_CLEAN_SAMPLE_MS) {
      outlierSamples += 1;
      continue;
    }

    const sampleWpm = sample.words / (sample.elapsedMs / 60_000);
    if (sampleWpm < MIN_SAMPLE_WPM || sampleWpm > MAX_SAMPLE_WPM) {
      outlierSamples += 1;
      continue;
    }
    cleanPaces.push(sampleWpm);
  }

  const medianWpm = median(cleanPaces);
  if (medianWpm === null) {
    return {
      estimateWpm: fallbackWpm,
      fallbackWpm,
      cleanSamples: 0,
      pauseSamples,
      outlierSamples,
      medianWpm: null,
      lowerBoundWpm,
      upperBoundWpm,
      usedFallback: true,
    };
  }

  const shrunk =
    (medianWpm * cleanPaces.length + fallbackWpm * FALLBACK_WEIGHT) /
    (cleanPaces.length + FALLBACK_WEIGHT);
  const bounded = Math.min(
    upperBoundWpm,
    Math.max(lowerBoundWpm, shrunk),
  );

  return {
    estimateWpm: roundOne(bounded),
    fallbackWpm,
    cleanSamples: cleanPaces.length,
    pauseSamples,
    outlierSamples,
    medianWpm: roundOne(medianWpm),
    lowerBoundWpm,
    upperBoundWpm,
    usedFallback: false,
  };
}
