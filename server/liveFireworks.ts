import { validateModelOutput } from '../src/core/contracts';
import type {
  AdaptRequest,
  FallbackReason,
  LiveFinishReason,
  NumericUsage,
  ProviderCallMeta,
} from '../src/core/types';
import type { ServerConfig } from './config';
import { ProviderError } from './errors';
import { buildBridgePrompt, buildBridgeSchema } from './prompt';

export type LiveFailureCode =
  | 'envelope_invalid'
  | 'missing_content'
  | 'truncated_completion'
  | 'malformed_json'
  | 'validator_rejection';

export type LiveProviderOutcome =
  | {
      ok: true;
      bridge: string;
      sourceCueIds: string[];
      bridgeWords: number;
      meta: ProviderCallMeta;
    }
  | {
      ok: false;
      reason: LiveFailureCode;
      validatorDetail: FallbackReason | null;
      meta: ProviderCallMeta;
    };

const ALLOWED_FINISH_REASONS = new Set([
  'stop',
  'length',
  'content_filter',
  'tool_calls',
  'function_call',
]);

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function normalizeFinishReason(value: unknown): LiveFinishReason {
  if (typeof value === 'string' && ALLOWED_FINISH_REASONS.has(value)) {
    return value as LiveFinishReason;
  }
  return null;
}

function normalizeModel(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 200) : null;
}

function finiteNonnegative(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function extractUsage(value: unknown): NumericUsage | null {
  if (!isPlainObject(value)) {
    return null;
  }
  const usage: NumericUsage = {
    promptTokens: finiteNonnegative(value.prompt_tokens),
    completionTokens: finiteNonnegative(value.completion_tokens),
    totalTokens: finiteNonnegative(value.total_tokens),
  };
  if (
    usage.promptTokens === null &&
    usage.completionTokens === null &&
    usage.totalTokens === null
  ) {
    return null;
  }
  return usage;
}

function extractMeta(
  body: unknown,
  httpStatus: number | null,
  durationMs: number,
): ProviderCallMeta {
  const object = isPlainObject(body) ? body : {};
  const choices = Array.isArray(object.choices) ? object.choices : [];
  const firstChoice = isPlainObject(choices[0]) ? choices[0] : null;
  return {
    httpStatus,
    servedModel: normalizeModel(object.model),
    finishReason: normalizeFinishReason(firstChoice?.finish_reason),
    durationMs: roundOne(durationMs),
    usage: extractUsage(object.usage),
  };
}

function emptyMeta(durationMs: number): ProviderCallMeta {
  return {
    httpStatus: null,
    servedModel: null,
    finishReason: null,
    durationMs: roundOne(durationMs),
    usage: null,
  };
}

export async function runLiveFireworksProvider(
  request: AdaptRequest,
  config: ServerConfig,
  signal: AbortSignal,
  clock: () => number = () => performance.now(),
): Promise<LiveProviderOutcome> {
  if (
    config.providerMode !== 'live' ||
    !config.apiKey ||
    !config.model ||
    !config.network
  ) {
    throw new ProviderError('live_not_approved');
  }

  const messages = buildBridgePrompt(request);
  const schema = buildBridgeSchema(request);
  const timeoutSignal = AbortSignal.timeout(config.liveTimeoutMs);
  const combinedSignal = AbortSignal.any([signal, timeoutSignal]);
  const maxTokens = Math.min(180, Math.max(128, request.budgetWords * 3));
  const startedAt = clock();

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.1,
        max_tokens: maxTokens,
        stream: false,
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'landbeat_bridge',
            strict: true,
            schema,
          },
        },
      }),
      signal: combinedSignal,
    });
  } catch (error) {
    const meta = emptyMeta(clock() - startedAt);
    if (isTimeoutError(error)) {
      throw new ProviderError('timeout', { meta });
    }
    if (isAbortError(error)) {
      throw error;
    }
    throw new ProviderError('provider_error', { meta });
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const meta = extractMeta(body, response.status, clock() - startedAt);
    throw new ProviderError('provider_error', {
      upstreamStatus: response.status,
      meta,
    });
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    const meta = emptyMeta(clock() - startedAt);
    meta.httpStatus = response.status;
    return {
      ok: false,
      reason: 'envelope_invalid',
      validatorDetail: null,
      meta,
    };
  }

  const durationMs = clock() - startedAt;
  if (!isPlainObject(body) || !Array.isArray(body.choices)) {
    return {
      ok: false,
      reason: 'envelope_invalid',
      validatorDetail: null,
      meta: extractMeta(body, response.status, durationMs),
    };
  }

  const meta = extractMeta(body, response.status, durationMs);
  if (meta.finishReason === 'length') {
    return {
      ok: false,
      reason: 'truncated_completion',
      validatorDetail: null,
      meta,
    };
  }

  const firstChoice = isPlainObject(body.choices[0]) ? body.choices[0] : null;
  const message = isPlainObject(firstChoice?.message) ? firstChoice.message : null;
  const content = message?.content;
  if (typeof content !== 'string' || content.trim() === '') {
    return {
      ok: false,
      reason: 'missing_content',
      validatorDetail: null,
      meta,
    };
  }

  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return {
      ok: false,
      reason: 'malformed_json',
      validatorDetail: null,
      meta,
    };
  }

  const validated = validateModelOutput(
    raw,
    request.remainingCues,
    request.budgetWords,
    request.maxChars,
  );
  if (!validated.ok) {
    return {
      ok: false,
      reason: 'validator_rejection',
      validatorDetail: validated.reason,
      meta,
    };
  }

  return {
    ok: true,
    bridge: validated.bridge,
    sourceCueIds: validated.sourceCueIds,
    bridgeWords: validated.bridgeWords,
    meta,
  };
}
