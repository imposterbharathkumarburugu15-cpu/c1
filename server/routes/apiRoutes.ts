import type { NextFunction, Request, Response, Express } from 'express';
import { TriageRequestSchema, VerifyActionSchema } from '../../shared/index.js';
import { PROMPT_VERSIONS } from '../prompts/registry.js';
import { evaluateTrustMetrics } from '../services/evaluator.js';
import { isGeminiConfigured } from '../services/geminiClient.js';
import { incidentStore } from '../services/incidentStore.js';
import { triageBatch, triageMessage } from '../services/triagePipeline.js';
import { hasValidBearer } from '../app.js';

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
export function registerHealthAndTriageRoutes(app: Express): void {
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
export function registerIncidentRoutes(app: Express): void {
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
export function registerSimulationAndMetricsRoutes(app: Express): void {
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
