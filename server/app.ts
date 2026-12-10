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
import { logEvent, requestLoggingMiddleware } from './services/logger.js';
import {
  registerHealthAndTriageRoutes,
  registerIncidentRoutes,
  registerSimulationAndMetricsRoutes,
} from './routes/apiRoutes.js';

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
export function hasValidBearer(req: Request): boolean {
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
