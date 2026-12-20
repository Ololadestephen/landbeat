import { randomUUID } from 'node:crypto';
import type { AdaptRequest, ProviderCallMeta } from '../src/core/types';
import { readServerConfig } from '../server/config';
import { ProviderError } from '../server/errors';
import { runLiveFireworksProvider } from '../server/liveFireworks';

function metadataFields(meta: ProviderCallMeta | null) {
  return {
    httpStatus: meta?.httpStatus ?? null,
    finishReason: meta?.finishReason ?? null,
    servedModel: meta?.servedModel ?? null,
    durationMs: meta?.durationMs ?? null,
    usage: meta?.usage ?? null,
  };
}

async function main(): Promise<void> {
  const approved = process.env.LANDBEAT_LIVE_SMOKE_APPROVED === '1';
  const config = readServerConfig({ ...process.env, LANDBEAT_PROVIDER: 'live' });
  if (!approved || config.providerMode !== 'live') {
    console.error(
      'Refusing live smoke: set LANDBEAT_LIVE_SMOKE_APPROVED=1, LANDBEAT_LIVE_APPROVED=1, FIREWORKS_API_KEY, and FIREWORKS_MODEL. No request sent.',
    );
    process.exitCode = 1;
    return;
  }

  const request: AdaptRequest = {
    requestId: `smoke-${randomUUID()}`,
    budgetWords: 12,
    maxChars: 96,
    paceWpm: 140,
    transitionMarginMs: 1_500,
    remainingCues: [
      { id: 'cue-a', text: 'The product model is the first anchor.' },
      { id: 'cue-b', text: 'Streaming is the second anchor.' },
    ],
    coveredCueIds: ['cue-0'],
  };

  const startedAt = performance.now();
  try {
    const result = await runLiveFireworksProvider(
      request,
      config,
      AbortSignal.timeout(config.liveTimeoutMs),
    );
    const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
    if (result.ok) {
      console.log(
        JSON.stringify(
          {
            ok: true,
            reason: null,
            validatorDetail: null,
            ...metadataFields(result.meta),
            elapsedMs,
            bridgeWords: result.bridgeWords,
            sourceCueIds: result.sourceCueIds,
            providerMode: config.providerMode,
            retries: 0,
            promptLogged: false,
          },
          null,
          2,
        ),
      );
      return;
    }

    console.log(
      JSON.stringify(
        {
          ok: false,
          reason: result.reason,
          validatorDetail: result.validatorDetail,
          ...metadataFields(result.meta),
          elapsedMs,
          bridgeWords: null,
          sourceCueIds: [],
          providerMode: config.providerMode,
          retries: 0,
          promptLogged: false,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  } catch (error) {
    const elapsedMs = Math.round((performance.now() - startedAt) * 10) / 10;
    const providerError = error instanceof ProviderError ? error : null;
    const meta = providerError?.meta ?? null;
    console.log(
      JSON.stringify(
        {
          ok: false,
          reason: providerError?.reason ?? 'provider_error',
          validatorDetail: null,
          ...metadataFields(meta),
          servedModel:
            meta?.servedModel ?? providerError?.servedModel ?? null,
          httpStatus:
            meta?.httpStatus ?? providerError?.upstreamStatus ?? null,
          elapsedMs,
          bridgeWords: null,
          sourceCueIds: [],
          providerMode: config.providerMode,
          retries: 0,
          promptLogged: false,
        },
        null,
        2,
      ),
    );
    process.exitCode = 1;
  }
}

void main();
