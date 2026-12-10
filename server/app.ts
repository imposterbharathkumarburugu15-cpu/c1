import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
} from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { TriageRequestSchema, VerifyActionSchema } from '../shared/index.js';
import { PROMPT_VERSIONS } from './prompts/registry.js';
import { evaluateTrustMetrics } from './services/evaluator.js';
import { isGeminiConfigured } from './services/geminiClient.js';
import { incidentStore } from './services/incidentStore.js';
import { logEvent, requestLoggingMiddleware } from './services/logger.js';
import { triageBatch, triageMessage } from './services/triagePipeline.js';

/** Resolves the built client bundle directory when serving the SPA from Express. */
function resolveClientDistDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, '../client'),
    path.resolve(process.cwd(), 'dist/client'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

/** Creates a 1-minute sliding-window rate limiter with standard headers. */
function createRateLimiter(limit: number, error: string) {
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error },
  });
}

/** Returns true only when a reverse proxy is explicitly trusted via env. */
function isProxyTrusted(): boolean {
  return process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
}

/** Minimum bearer-token length accepted in production (about 192 bits of base64). */
export const MIN_PRODUCTION_TOKEN_LENGTH = 32;

/** Treats NODE_ENV values like "production", "Production " or "prod" as production. */
function isProductionEnv(env: NodeJS.ProcessEnv): boolean {
  const value = (env.NODE_ENV ?? '').trim().toLowerCase();
  return value === 'production' || value === 'prod';
}

/**
 * Fails fast when a production deployment would boot without auth or with a
 * guessable token. Demo mode (open endpoints) stays available in development
 * and test environments.
 */
export function assertProductionAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!isProductionEnv(env)) return;
  const token = env.API_BEARER_TOKEN?.trim() ?? '';
  if (!token) {
    throw new Error(
      'API_BEARER_TOKEN is required in production. Set it to enable bearer ' +
        'auth, or run with NODE_ENV=development for the open demo mode.',
    );
  }
  if (token.length < MIN_PRODUCTION_TOKEN_LENGTH) {
    throw new Error(
      `API_BEARER_TOKEN must be at least ${MIN_PRODUCTION_TOKEN_LENGTH} ` +
        'characters in production (e.g. `openssl rand -base64 32`).',
    );
  }
}

/**
 * Timing-safe bearer-token check. Returns false both when no token is
 * configured (open demo mode) and when the header does not match, so
 * callers can never distinguish "auth off" from "auth failed" by timing.
 */
function hasValidBearer(req: Request): boolean {
  const token = process.env.API_BEARER_TOKEN;
  if (!token) return false;
  const expected = Buffer.from(`Bearer ${token}`);
  const provided = Buffer.from(req.headers.authorization ?? '');
  return (
    provided.length === expected.length && timingSafeEqual(provided, expected)
  );
}

/**
 * Requires a bearer token on API requests when API_BEARER_TOKEN is
 * configured (timing-safe comparison). When the token is unset, the app
 * runs in open demo mode. With auth enabled, read-only GET/HEAD requests
 * are protected too — incident text describes real emergencies — except:
 * - `/api/health`, which must answer for uptime probes without secrets;
 * - deployments that opt out via `API_PUBLIC_READ=1` (public dashboard).
 * Live trust-metrics fan-out is additionally gated inside its route so a
 * stranger can never spend the Gemini budget, with or without this flag.
 */
/** Matches the health route as Express routes it (case-insensitive, optional trailing slash). */
const HEALTH_PATH_RE = /^\/health\/?$/i;

function requireBearerAuth(): RequestHandler {
  const publicRead =
    process.env.API_PUBLIC_READ === '1' ||
    process.env.API_PUBLIC_READ === 'true';
  return (req: Request, res: Response, next: NextFunction): void => {
    const token = process.env.API_BEARER_TOKEN;
    if (!token || req.method === 'OPTIONS') {
      next();
      return;
    }
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (isRead && (publicRead || HEALTH_PATH_RE.test(req.path))) {
      next();
      return;
    }
    if (hasValidBearer(req)) {
      next();
      return;
    }
    res
      .status(401)
      .json({ error: 'Unauthorized: missing or invalid bearer token' });
  };
}

/**
 * Reports the pipeline mode the returned incidents actually used. A batch
 * that fell back for every message never advertises "gemini", and a batch
 * that used both modes is reported as "mixed".
 */
function summarizePipelineMode(
  incidents: ReadonlyArray<{ pipelineMode: 'gemini' | 'fallback' }>,
): 'gemini' | 'fallback' | 'mixed' {
  if (incidents.length === 0) {
    return isGeminiConfigured() ? 'gemini' : 'fallback';
  }
  const modes = new Set(incidents.map((item) => item.pipelineMode));
  return modes.size > 1 ? 'mixed' : incidents[0].pipelineMode;
}

/** Configures proxy trust, security headers, CORS, JSON body parsing, and rate limits. */
function configureMiddleware(app: express.Express): void {
  // Trust proxy only when explicitly opted in: with a blanket "trust proxy 1"
  // any client could spoof X-Forwarded-For to rotate rate-limit buckets.
  app.set('trust proxy', isProxyTrusted() ? 1 : false);

  // Structured request logging first, so even rejected requests (429/401)
  // produce a searchable JSON line with a request ID.
  app.use(requestLoggingMiddleware({ trustIncomingId: isProxyTrusted() }));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
        },
      },
    }),
  );
  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : process.env.NODE_ENV === 'production'
      ? false
      : ['http://localhost:5173', 'http://localhost:3001'];

  app.use(
    cors({
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  // Abuse protection: a general API limiter plus a stricter one for the expensive
  // trust-metrics endpoint (live mode fans out to Gemini once per eval case).
  app.use(
    '/api',
    createRateLimiter(120, 'Too many requests, please slow down'),
  );
  app.use(
    '/api/trust-metrics',
    createRateLimiter(6, 'Too many trust-metrics requests, please slow down'),
  );

  // Bearer auth (when configured) after rate limiting so brute-force
  // attempts still hit the IP limiter first.
  app.use('/api', requireBearerAuth());
}

/** Registers health check and batch triage endpoints. */
function registerHealthAndTriageRoutes(app: express.Express): void {
  app.get('/api/health', (_req: Request, res: Response): void => {
    res.status(200).json({
      status: 'ok',
      mode: isGeminiConfigured() ? 'gemini' : 'fallback',
      promptVersions: PROMPT_VERSIONS,
      timestamp: new Date().toISOString(),
    });
  });

  app.post(
    '/api/triage',
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const parsed = TriageRequestSchema.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({
            error: 'Invalid triage request payload',
            details: parsed.error.flatten(),
          });
          return;
        }

        // Trust boundary: strip any client-supplied ID so public callers can
        // never address or overwrite an existing record. The server-side
        // simulator assigns its stable event IDs itself.
        const messages = parsed.data.messages.map(
          ({ id: _clientSuppliedId, ...message }) => message,
        );
        const incidents = await triageBatch(messages, incidentStore);
        res.status(200).json({
          incidents,
          stats: incidentStore.getStats(),
          mode: summarizePipelineMode(incidents),
        });
      } catch (err) {
        next(err);
      }
    },
  );
}

/** Registers incident listing, human verification, and reset endpoints. */
function registerIncidentRoutes(app: express.Express): void {
  app.get('/api/incidents', (_req: Request, res: Response): void => {
    res.status(200).json({
      incidents: incidentStore.getAllSorted(),
      stats: incidentStore.getStats(),
    });
  });

  app.patch(
    '/api/incidents/:id/verify',
    (req: Request, res: Response): void => {
      const parsed = VerifyActionSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid verification action payload',
          details: parsed.error.flatten(),
        });
        return;
      }

      const rawId = req.params.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;
      const incident = incidentStore.verifyIncident(id, parsed.data);
      if (!incident) {
        res.status(404).json({ error: 'Incident not found' });
        return;
      }

      res.status(200).json({
        incident,
        stats: incidentStore.getStats(),
      });
    },
  );

  app.delete('/api/incidents', (_req: Request, res: Response): void => {
    incidentStore.clear();
    res.status(200).json({
      ok: true,
      stats: incidentStore.getStats(),
    });
  });
}

/** Advances the night-shift simulation by one event and triages it. */
async function handleSimulateStep(
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const event = incidentStore.nextSimulateEvent();
    if (!event) {
      const sim = incidentStore.getSimulateStatus();
      res.status(200).json({
        done: true,
        ...sim,
        incidents: incidentStore.getAllSorted(),
        stats: incidentStore.getStats(),
      });
      return;
    }

    const incident = await triageMessage(
      {
        id: event.id,
        text: event.text,
        timestamp: event.timestamp,
        source: 'simulate',
      },
      incidentStore,
      // Server-side replay only: stable event IDs and scripted timestamps
      // are trusted exclusively through this internal option.
      { trustedSimulateIdentity: true },
    );
    const sim = incidentStore.getSimulateStatus();
    res.status(200).json({
      done: false,
      ...sim,
      event,
      incident,
      incidents: incidentStore.getAllSorted(),
      stats: incidentStore.getStats(),
    });
  } catch (err) {
    next(err);
  }
}

/** Registers night-shift simulation and trust-metrics evaluation endpoints. */
function registerSimulationAndMetricsRoutes(app: express.Express): void {
  app.post(
    '/api/simulate-night/reset',
    (_req: Request, res: Response): void => {
      const sim = incidentStore.resetSimulate();
      res.status(200).json({
        ok: true,
        ...sim,
        stats: incidentStore.getStats(),
      });
    },
  );

  app.post('/api/simulate-night/step', handleSimulateStep);

  app.get(
    '/api/trust-metrics',
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const mode = req.query.mode === 'live' ? 'live' : 'deterministic';
        // Live mode fans out to Gemini once per eval case, so it must never
        // be callable anonymously — even in demo mode and even when
        // API_PUBLIC_READ=1 reopens the other read endpoints.
        if (mode === 'live' && !hasValidBearer(req)) {
          res.status(401).json({
            error:
              'Unauthorized: live trust metrics require a valid bearer token (API_BEARER_TOKEN)',
          });
          return;
        }
        const report = await evaluateTrustMetrics({ mode });
        res.status(200).json(report);
      } catch (err) {
        next(err);
      }
    },
  );
}

/** Registers API 404, static SPA fallback, and global JSON error handlers. */
function registerStaticAndErrorHandlers(app: express.Express): void {
  // Register API 404 before static/SPA fallback so unknown /api/* routes always return JSON.
  app.use('/api', (_req: Request, res: Response): void => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const clientDistDir = resolveClientDistDir();
  if (clientDistDir) {
    app.use(express.static(clientDistDir));
    app.get('*', (_req: Request, res: Response): void => {
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  }

  app.use(
    (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
      if (err instanceof SyntaxError) {
        logEvent('warn', 'malformed_json_body', {
          requestId: req.requestId,
          method: req.method,
          path: req.originalUrl,
        });
        res.status(400).json({ error: 'Malformed JSON body' });
        return;
      }
      logEvent('error', 'unhandled_error', {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl,
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
      res
        .status(500)
        .json({ error: 'Internal server error', requestId: req.requestId });
    },
  );
}

/** Creates and configures the Express application instance. */
export function createApp(): express.Express {
  const app = express();
  configureMiddleware(app);
  registerHealthAndTriageRoutes(app);
  registerIncidentRoutes(app);
  registerSimulationAndMetricsRoutes(app);
  registerStaticAndErrorHandlers(app);
  return app;
}
