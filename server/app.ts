import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { TriageRequestSchema, VerifyActionSchema } from '../shared/index.js';
import { PROMPT_VERSIONS } from './prompts/registry.js';
import { evaluateTrustMetrics } from './services/evaluator.js';
import { isGeminiConfigured } from './services/geminiClient.js';
import { incidentStore } from './services/incidentStore.js';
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

/** Configures proxy trust, security headers, CORS, JSON body parsing, and rate limits. */
function configureMiddleware(app: express.Express): void {
  app.set('trust proxy', 1);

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

        const incidents = await triageBatch(
          parsed.data.messages,
          incidentStore,
        );
        const anyGemini = incidents.some(
          (item) => item.pipelineMode === 'gemini',
        );
        res.status(200).json({
          incidents,
          stats: incidentStore.getStats(),
          mode: anyGemini
            ? 'gemini'
            : isGeminiConfigured()
              ? 'gemini'
              : 'fallback',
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
    (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
      if (err instanceof SyntaxError) {
        res.status(400).json({ error: 'Malformed JSON body' });
        return;
      }
      res.status(500).json({ error: 'Internal server error' });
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
