import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { TriageRequestSchema, VerifyActionSchema } from '../shared/index.js';
import { PROMPT_VERSIONS } from './prompts/registry.js';
import { evaluateTrustMetrics } from './services/evaluator.js';
import { isGeminiConfigured } from './services/geminiClient.js';
import { incidentStore } from './services/incidentStore.js';
import { triageBatch, triageMessage } from './services/triagePipeline.js';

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

export function createApp(): express.Express {
  const app = express();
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
  app.use(
    cors({
      origin: process.env.CORS_ORIGIN
        ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim())
        : true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '256kb' }));

  // Abuse protection: a general API limiter plus a stricter one for the expensive
  // trust-metrics endpoint (live mode fans out to Gemini once per eval case).
  const apiLimiter = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests, please slow down' },
  });
  const metricsLimiter = rateLimit({
    windowMs: 60_000,
    limit: 6,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many trust-metrics requests, please slow down' },
  });
  app.use('/api', apiLimiter);
  app.use('/api/trust-metrics', metricsLimiter);

  app.get('/api/health', (_req: Request, res: Response): void => {
    res.status(200).json({
      status: 'ok',
      mode: isGeminiConfigured() ? 'gemini' : 'fallback',
      promptVersions: PROMPT_VERSIONS,
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/triage', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = TriageRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid triage request payload',
          details: parsed.error.flatten(),
        });
        return;
      }

      const incidents = await triageBatch(parsed.data.messages, incidentStore);
      const anyGemini = incidents.some((item) => item.pipelineMode === 'gemini');
      res.status(200).json({
        incidents,
        stats: incidentStore.getStats(),
        mode: anyGemini ? 'gemini' : isGeminiConfigured() ? 'gemini' : 'fallback',
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/incidents', (_req: Request, res: Response): void => {
    res.status(200).json({
      incidents: incidentStore.getAllSorted(),
      stats: incidentStore.getStats(),
    });
  });

  app.patch('/api/incidents/:id/verify', (req: Request, res: Response): void => {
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
  });

  app.delete('/api/incidents', (_req: Request, res: Response): void => {
    incidentStore.clear();
    res.status(200).json({
      ok: true,
      stats: incidentStore.getStats(),
    });
  });

  app.post('/api/simulate-night/reset', (_req: Request, res: Response): void => {
    const sim = incidentStore.resetSimulate();
    res.status(200).json({
      ok: true,
      ...sim,
      stats: incidentStore.getStats(),
    });
  });

  app.post('/api/simulate-night/step', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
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
  });

  app.get('/api/trust-metrics', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mode = req.query.mode === 'live' ? 'live' : 'deterministic';
      const report = await evaluateTrustMetrics({ mode });
      res.status(200).json(report);
    } catch (err) {
      next(err);
    }
  });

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

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON body' });
      return;
    }
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
