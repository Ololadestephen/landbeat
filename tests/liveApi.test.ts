import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdaptRequest } from '../src/core/types';
import { readServerConfig } from '../server/config';
import { processAdaptRequest } from '../server/index';

const liveConfig = readServerConfig({
  LANDBEAT_PROVIDER: 'live',
  LANDBEAT_LIVE_APPROVED: '1',
  FIREWORKS_API_KEY: 'test-key-never-sent',
  FIREWORKS_MODEL: 'auto',
});

function liveRequest(requestId: string): AdaptRequest {
  return {
    requestId,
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
}

function completion(input: {
  content?: unknown;
  finish_reason?: string;
  model?: string;
  usage?: Record<string, unknown>;
}) {
  return {
    model: input.model ?? 'deepseek-v4p1-flash-1214-ultrafast',
    choices: [
      {
        finish_reason: input.finish_reason ?? 'stop',
        message: input.content === undefined ? {} : { content: input.content },
      },
    ],
    usage: input.usage ?? {
      prompt_tokens: 100,
      completion_tokens: 104,
      total_tokens: 204,
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/api/adapt live request path (mocked upstream fetch, no network)', () => {
  it('sends model auto, strict schema, max_tokens 128, one request, and validates the returned bridge', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(
        completion({
          finish_reason: 'stop',
          content: JSON.stringify({
            bridge: 'The product model is the first anchor.',
            sourceCueIds: ['cue-a'],
          }),
          usage: { prompt_tokens: 100, completion_tokens: 104, total_tokens: 204 },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const seen = new Map<string, number>();

    const result = await processAdaptRequest(
      liveRequest('req-live-api-valid'),
      liveConfig,
      new AbortController().signal,
      seen,
      1_000_000,
    );

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      ok: true,
      requestId: 'req-live-api-valid',
      bridge: 'The product model is the first anchor.',
      sourceCueIds: ['cue-a'],
      bridgeWords: 7,
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      providerMode: 'live',
      providerLabel: 'LIVE · FIREWORKS',
      meta: {
        httpStatus: 200,
        servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
        finishReason: 'stop',
        durationMs: expect.any(Number),
        usage: { promptTokens: 100, completionTokens: 104, totalTokens: 204 },
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toBeDefined();
    if (!init) {
      throw new Error('Missing fetch init');
    }
    const upstream = JSON.parse(String(init.body)) as {
      model: string;
      stream: boolean;
      max_tokens: number;
      response_format: {
        type: string;
        json_schema: {
          strict: boolean;
          schema: {
            additionalProperties: boolean;
            properties: {
              sourceCueIds: { items: { enum: string[] } };
            };
          };
        };
      };
      messages: Array<{ content: string }>;
    };
    expect(upstream.model).toBe('auto');
    expect(upstream.stream).toBe(false);
    expect(upstream.max_tokens).toBe(128);
    expect(upstream.response_format.type).toBe('json_schema');
    expect(upstream.response_format.json_schema.strict).toBe(true);
    expect(
      upstream.response_format.json_schema.schema.additionalProperties,
    ).toBe(false);
    expect(
      upstream.response_format.json_schema.schema.properties.sourceCueIds.items.enum,
    ).toEqual(['cue-a', 'cue-b']);
    expect(String(init.body)).not.toContain('Meter stays honest');

    // Same request id is rejected without a second upstream request.
    const duplicate = await processAdaptRequest(
      liveRequest('req-live-api-valid'),
      liveConfig,
      new AbortController().signal,
      seen,
      1_000_001,
    );
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({
      ok: false,
      reason: 'duplicate_request',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns a distinct truncation failure and never retries upstream', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        completion({
          finish_reason: 'length',
          content:
            '{"bridge":"The product model is the first anchor.","sourceCueIds":["cue-a"]',
          usage: { prompt_tokens: 100, completion_tokens: 128, total_tokens: 228 },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await processAdaptRequest(
      liveRequest('req-live-api-truncated'),
      liveConfig,
      new AbortController().signal,
      new Map(),
      2_000_000,
    );

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      ok: false,
      reason: 'truncated_completion',
      validatorDetail: null,
      meta: {
        httpStatus: 200,
        finishReason: 'length',
        usage: { promptTokens: 100, completionTokens: 128, totalTokens: 228 },
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result.body)).not.toContain('The product model');
  });

  it('runs strict output validation through the live route and maps failures to validator_rejection', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        completion({
          finish_reason: 'stop',
          content: JSON.stringify({
            bridge: 'The product model is the first anchor.',
            sourceCueIds: ['cue-a'],
            extraField: true,
          }),
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await processAdaptRequest(
      liveRequest('req-live-api-wrong-shape'),
      liveConfig,
      new AbortController().signal,
      new Map(),
      3_000_000,
    );

    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      ok: false,
      reason: 'validator_rejection',
      validatorDetail: 'invalid_schema',
      meta: { httpStatus: 200, finishReason: 'stop' },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result.body)).not.toContain('extraField');
  });

  it('preserves HTTP error metadata without exposing the upstream body or retrying', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(
        {
          model: 'deepseek-v4p1-flash-1214-ultrafast',
          usage: { prompt_tokens: 5, total_tokens: 5 },
          error: { message: 'private upstream detail' },
        },
        500,
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await processAdaptRequest(
      liveRequest('req-live-api-http-error'),
      liveConfig,
      new AbortController().signal,
      new Map(),
      4_000_000,
    );

    expect(result.status).toBe(502);
    expect(result.body).toMatchObject({
      ok: false,
      reason: 'provider_error',
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      meta: {
        httpStatus: 500,
        servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
        finishReason: null,
        usage: { promptTokens: 5, completionTokens: null, totalTokens: 5 },
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result.body)).not.toContain('private upstream detail');
  });
});
