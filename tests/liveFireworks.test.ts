import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AdaptRequest } from '../src/core/types';
import { countWords } from '../src/core/words';
import { readServerConfig } from '../server/config';
import { ProviderError } from '../server/errors';
import { runLiveFireworksProvider } from '../server/liveFireworks';

const liveConfig = readServerConfig({
  LANDBEAT_PROVIDER: 'live',
  LANDBEAT_LIVE_APPROVED: '1',
  FIREWORKS_API_KEY: 'test-key-never-sent',
  FIREWORKS_MODEL: 'auto',
});

const request: AdaptRequest = {
  requestId: 'req-live-unit',
  budgetWords: 12,
  maxChars: 96,
  paceWpm: 140,
  transitionMarginMs: 1_500,
  remainingCues: [
    { id: 'cue-1', text: 'The product model is the first anchor.' },
    { id: 'cue-2', text: 'Streaming is the second anchor.' },
  ],
  coveredCueIds: ['cue-0'],
};

function fakeClock(): () => number {
  const times = [100, 250];
  return () => times.shift() ?? 250;
}

function completion(input: {
  content?: unknown;
  finish_reason?: string | null;
  model?: string;
  usage?: Record<string, unknown>;
}) {
  const message = input.content === undefined ? {} : { content: input.content };
  return {
    model: input.model ?? 'deepseek-v4p1-flash-1214-ultrafast',
    choices: [
      {
        finish_reason: input.finish_reason ?? 'stop',
        message,
      },
    ],
    usage: input.usage ?? {
      prompt_tokens: 12,
      completion_tokens: 24,
      total_tokens: 36,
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

describe('live Fireworks provider boundary (mocked fetch, no network)', () => {
  it('returns valid output with actual success semantics and preserved safe metadata', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(
        completion({
          finish_reason: 'stop',
          content: JSON.stringify({
            bridge: 'The product model is the first anchor.',
            sourceCueIds: ['cue-1'],
          }),
          usage: { prompt_tokens: 12, completion_tokens: 17, total_tokens: 29 },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bridge).toBe('The product model is the first anchor.');
      expect(result.sourceCueIds).toEqual(['cue-1']);
      expect(result.bridgeWords).toBe(
        countWords('The product model is the first anchor.'),
      );
      expect(result.meta).toEqual({
        httpStatus: 200,
        servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
        finishReason: 'stop',
        durationMs: 150,
        usage: { promptTokens: 12, completionTokens: 17, totalTokens: 29 },
      });
    }

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init).toBeDefined();
    if (!init) {
      throw new Error('Missing fetch init');
    }
    const body = JSON.parse(String(init.body)) as {
      model: string;
      stream: boolean;
      max_tokens: number;
      response_format: {
        type: string;
        json_schema: { strict: boolean; schema: Record<string, unknown> };
      };
      messages: Array<{ content: string }>;
    };
    expect(body.model).toBe('auto');
    expect(body.stream).toBe(false);
    expect(body.max_tokens).toBe(128);
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(String(init.body)).not.toContain('Meter stays honest');
  });

  it('preserves the 180-token upper cap and 3x scaling above the 128 floor', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      jsonResponse(
        completion({
          finish_reason: 'stop',
          content: JSON.stringify({
            bridge: 'The product model is the first anchor.',
            sourceCueIds: ['cue-1'],
          }),
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await runLiveFireworksProvider(
      { ...request, budgetWords: 50, maxChars: 400 },
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );
    await runLiveFireworksProvider(
      { ...request, budgetWords: 60, maxChars: 480 },
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    const first = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      max_tokens: number;
    };
    const second = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      max_tokens: number;
    };
    expect(first.max_tokens).toBe(150);
    expect(second.max_tokens).toBe(180);
  });

  it('labels length + partial JSON as truncated_completion and preserves finish_reason, status, model, duration, and usage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          completion({
            finish_reason: 'length',
            content:
              '{"bridge":"The product model is the first anchor.","sourceCueIds":["cue-1"]',
            usage: { prompt_tokens: 20, completion_tokens: 48, total_tokens: 68 },
          }),
        ),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('truncated_completion');
      expect(result.validatorDetail).toBeNull();
      expect(result.meta).toEqual({
        httpStatus: 200,
        servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
        finishReason: 'length',
        durationMs: 150,
        usage: { promptTokens: 20, completionTokens: 48, totalTokens: 68 },
      });
    }
    expect(JSON.stringify(result)).not.toContain('The product model');
    expect(JSON.stringify(result)).not.toContain('sourceCueIds');
  });

  it('labels stop + invalid JSON as malformed_json without exposing partial content', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          completion({
            finish_reason: 'stop',
            content: '{"bridge": "oops"',
          }),
        ),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('malformed_json');
      expect(result.validatorDetail).toBeNull();
      expect(result.meta.finishReason).toBe('stop');
      expect(result.meta.httpStatus).toBe(200);
      expect(result.meta.durationMs).toBe(150);
    }
    expect(JSON.stringify(result)).not.toContain('oops');
  });

  it('labels stop + wrong shape as validator_rejection with validator detail and no raw output', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          completion({
            finish_reason: 'stop',
            content: JSON.stringify({
              bridge: 'The product model is the first anchor.',
              sourceCueIds: ['cue-1'],
              extraField: true,
            }),
          }),
        ),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('validator_rejection');
      expect(result.validatorDetail).toBe('invalid_schema');
      expect(result.meta.finishReason).toBe('stop');
      expect(result.meta.httpStatus).toBe(200);
    }
    expect(JSON.stringify(result)).not.toContain('extraField');
    expect(JSON.stringify(result)).not.toContain('The product model');
  });

  it('labels missing completion content distinctly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(completion({ finish_reason: 'stop', content: undefined })),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('missing_content');
      expect(result.validatorDetail).toBeNull();
      expect(result.meta.finishReason).toBe('stop');
    }
  });

  it('labels invalid envelope shapes distinctly from missing content and parse errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          model: 'deepseek-v4p1-flash-1214-ultrafast',
          choices: 'not-an-array',
          usage: { prompt_tokens: 3 },
        }),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('envelope_invalid');
      expect(result.validatorDetail).toBeNull();
      expect(result.meta.httpStatus).toBe(200);
      expect(result.meta.servedModel).toBe('deepseek-v4p1-flash-1214-ultrafast');
      expect(result.meta.usage).toEqual({
        promptTokens: 3,
        completionTokens: null,
        totalTokens: null,
      });
    }
  });

  it('labels an unparseable HTTP 200 body as envelope_invalid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('not json at all', { status: 200 })),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('envelope_invalid');
      expect(result.meta.httpStatus).toBe(200);
      expect(result.meta.finishReason).toBeNull();
    }
  });

  it('keeps grounded-output and budget checks strict through validator_rejection', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          completion({
            finish_reason: 'stop',
            content: JSON.stringify({
              bridge: 'Xylophone product model.',
              sourceCueIds: ['cue-1'],
            }),
          }),
        ),
      ),
    );

    const ungrounded = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );
    expect(ungrounded.ok).toBe(false);
    if (!ungrounded.ok) {
      expect(ungrounded.reason).toBe('validator_rejection');
      expect(ungrounded.validatorDetail).toBe('ungrounded_output');
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          completion({
            finish_reason: 'stop',
            content: JSON.stringify({
              bridge: 'The product model is the first anchor and streaming is the second anchor.',
              sourceCueIds: ['cue-1', 'cue-2'],
            }),
          }),
        ),
      ),
    );

    const overBudget = await runLiveFireworksProvider(
      { ...request, budgetWords: 5, maxChars: 40 },
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );
    expect(overBudget.ok).toBe(false);
    if (!overBudget.ok) {
      expect(overBudget.reason).toBe('validator_rejection');
      expect(overBudget.validatorDetail).toBe('over_budget');
    }
  });

  it('maps HTTP errors to provider_error with safe metadata and no upstream body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          {
            model: 'deepseek-v4p1-flash-1214-ultrafast',
            usage: { prompt_tokens: 5, total_tokens: 5 },
            error: { message: 'private upstream detail' },
          },
          500,
        ),
      ),
    );

    let caught: unknown = null;
    try {
      await runLiveFireworksProvider(
        request,
        liveConfig,
        new AbortController().signal,
        fakeClock(),
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ProviderError);
    expect(caught).toMatchObject({
      reason: 'provider_error',
      upstreamStatus: 500,
      servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
      meta: {
        httpStatus: 500,
        servedModel: 'deepseek-v4p1-flash-1214-ultrafast',
        finishReason: null,
        durationMs: 150,
        usage: { promptTokens: 5, completionTokens: null, totalTokens: 5 },
      },
    } satisfies Partial<ProviderError>);
    expect(JSON.stringify(caught)).not.toContain('private upstream detail');
  });

  it('does not invent a served model or usage when the response omits them', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  bridge: 'Streaming is the second anchor.',
                  sourceCueIds: ['cue-2'],
                }),
              },
            },
          ],
        }),
      ),
    );

    const result = await runLiveFireworksProvider(
      request,
      liveConfig,
      new AbortController().signal,
      fakeClock(),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.meta.servedModel).toBeNull();
      expect(result.meta.usage).toBeNull();
      expect(result.meta.finishReason).toBe('stop');
    }
  });

  it('refuses to call live provider when live gates are not configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const config = readServerConfig({});
    await expect(
      runLiveFireworksProvider(
        request,
        config,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({
      reason: 'live_not_approved',
    } satisfies Partial<ProviderError>);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
