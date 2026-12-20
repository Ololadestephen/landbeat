import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { validateAdaptRequest, validateModelOutput } from '../src/core/contracts';
import type {
  AdaptRequest,
  AdaptResponse,
  FallbackReason,
  ProviderCallMeta,
} from '../src/core/types';
import { publicProviderStatus, readServerConfig, type ServerConfig } from './config';
import { ProviderError } from './errors';
import { runLiveFireworksProvider } from './liveFireworks';
import { runTestReplayProvider } from './testReplay';

const CSP = [
  "default-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

const SEEN_TTL_MS = 10 * 60_000;
const SEEN_LIMIT = 1_000;

function failure(
  requestId: string,
  reason: FallbackReason,
  config: ServerConfig,
  servedModel: string | null = null,
  meta: ProviderCallMeta | null = null,
  validatorDetail: FallbackReason | null = null,
) {
  return {
    ok: false as const,
    requestId,
    reason,
    servedModel,
    providerMode: config.providerMode,
    providerLabel: config.providerLabel,
    meta,
    validatorDetail,
  };
}


export type AdaptRouteResult = {
  status: number;
  body: AdaptResponse;
};

export async function processAdaptRequest(
  request: AdaptRequest,
  config: ServerConfig,
  signal: AbortSignal,
  seenRequestIds: Map<string, number>,
  nowMs: number = Date.now(),
): Promise<AdaptRouteResult> {
  for (const [id, seenAt] of seenRequestIds) {
    if (nowMs - seenAt > SEEN_TTL_MS) {
      seenRequestIds.delete(id);
    }
  }
  if (seenRequestIds.has(request.requestId)) {
    return {
      status: 409,
      body: failure(request.requestId, 'duplicate_request', config),
    };
  }
  if (seenRequestIds.size >= SEEN_LIMIT) {
    const oldest = seenRequestIds.keys().next().value as string | undefined;
    if (oldest) {
      seenRequestIds.delete(oldest);
    }
  }
  seenRequestIds.set(request.requestId, nowMs);

  try {
    if (config.providerMode === 'live') {
      const liveResult = await runLiveFireworksProvider(request, config, signal);
      if (!liveResult.ok) {
        return {
          status: 200,
          body: failure(
            request.requestId,
            liveResult.reason,
            config,
            liveResult.meta.servedModel,
            liveResult.meta,
            liveResult.validatorDetail,
          ),
        };
      }
      return {
        status: 200,
        body: {
          ok: true,
          requestId: request.requestId,
          bridge: liveResult.bridge,
          sourceCueIds: liveResult.sourceCueIds,
          bridgeWords: liveResult.bridgeWords,
          servedModel: liveResult.meta.servedModel,
          providerMode: config.providerMode,
          providerLabel: config.providerLabel,
          meta: liveResult.meta,
        },
      };
    }

    const providerResult = await runTestReplayProvider(
      request,
      request.testScenario ?? 'ok',
      signal,
      config.testSlowDelayMs,
    );
    const validatedOutput = validateModelOutput(
      providerResult.raw,
      request.remainingCues,
      request.budgetWords,
      request.maxChars,
    );
    if (!validatedOutput.ok) {
      return {
        status: 200,
        body: failure(
          request.requestId,
          validatedOutput.reason,
          config,
          providerResult.servedModel,
        ),
      };
    }
    return {
      status: 200,
      body: {
        ok: true,
        requestId: request.requestId,
        bridge: validatedOutput.bridge,
        sourceCueIds: validatedOutput.sourceCueIds,
        bridgeWords: validatedOutput.bridgeWords,
        servedModel: providerResult.servedModel,
        providerMode: config.providerMode,
        providerLabel: config.providerLabel,
        meta: null,
      },
    };
  } catch (error) {
    if (error instanceof ProviderError) {
      const status = error.reason === 'timeout' ? 504 : 502;
      return {
        status,
        body: failure(
          request.requestId,
          error.reason,
          config,
          error.servedModel,
          error.meta,
        ),
      };
    }
    if (error instanceof Error && error.name === 'AbortError') {
      return {
        status: 499,
        body: failure(request.requestId, 'aborted', config),
      };
    }
    return {
      status: 503,
      body: failure(request.requestId, 'server_unavailable', config),
    };
  }
}

export function createApp(config: ServerConfig) {
  const app = express();
  const seenRequestIds = new Map<string, number>();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(publicProviderStatus(config));
  });

  app.post(
    '/api/adapt',
    express.json({ limit: '24kb', strict: true }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const validatedRequest = validateAdaptRequest(req.body);
      if (!validatedRequest.ok) {
        const rawRequestId =
          typeof (req.body as { requestId?: unknown } | null)?.requestId === 'string'
            ? (req.body as { requestId: string }).requestId.slice(0, 96)
            : 'invalid-request';
        res
          .status(400)
          .json(failure(rawRequestId, 'invalid_schema', config));
        return;
      }

      const request: AdaptRequest = validatedRequest.value;
      if (config.providerMode === 'live' && request.testScenario) {
        res.status(400).json(failure(request.requestId, 'invalid_schema', config));
        return;
      }

      const abortController = new AbortController();
      let clientClosed = false;
      res.on('close', () => {
        if (!res.writableEnded) {
          clientClosed = true;
          abortController.abort();
        }
      });

      const result = await processAdaptRequest(
        request,
        config,
        abortController.signal,
        seenRequestIds,
      );
      if (clientClosed || res.writableEnded) {
        return;
      }
      res.status(result.status).json(result.body);
    },
  );

  const distDir = path.resolve(process.cwd(), 'dist');
  const indexPath = path.join(distDir, 'index.html');
  if (existsSync(indexPath)) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.sendFile(indexPath);
        return;
      }
      next();
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(503)
        .type('text/plain')
        .send('Landbeat UI is not built. Run npm run build, then npm start.');
    });
  }

  app.use(
    (
      error: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      const maybe = error as { type?: string; status?: number };
      if (maybe.type === 'entity.too.large' || maybe.status === 413) {
        res.status(413).json({
          ok: false,
          requestId: 'invalid-request',
          reason: 'invalid_schema',
          providerMode: config.providerMode,
          providerLabel: config.providerLabel,
          meta: null,
          validatorDetail: null,
        });
        return;
      }
      res.status(400).json({
        ok: false,
        requestId: 'invalid-request',
        reason: 'invalid_schema',
        providerMode: config.providerMode,
        providerLabel: config.providerLabel,
      });
    },
  );

  return app;
}

const isEntryPoint =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryPoint) {
  const config = readServerConfig();
  if (config.liveRequestedButDisabled) {
    console.warn(
      'Landbeat: LIVE requested but disabled (need LANDBEAT_LIVE_APPROVED=1, FIREWORKS_API_KEY, and FIREWORKS_MODEL). Using TEST / REPLAY.',
    );
  }
  const app = createApp(config);
  const server = app.listen(config.port, '127.0.0.1', () => {
    console.log(
      `Landbeat listening on http://127.0.0.1:${config.port} · provider=${config.providerLabel}`,
    );
  });
  server.on('error', (error) => {
    console.error(`Landbeat server error: ${error.message}`);
    process.exitCode = 1;
  });
}
