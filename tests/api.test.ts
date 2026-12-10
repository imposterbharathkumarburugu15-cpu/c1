import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  assertProductionAuthConfig,
  createApp,
  MIN_PRODUCTION_TOKEN_LENGTH,
} from '../server/app.js';
import { incidentStore } from '../server/services/incidentStore.js';
import type { IncidentRecord, TrustMetricsReport } from '../shared/index.js';

const ORIGINAL_GEMINI_KEY = process.env.GEMINI_API_KEY;

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  incidentStore.clear();
  incidentStore.resetSimulate();
});

afterEach(() => {
  if (ORIGINAL_GEMINI_KEY === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = ORIGINAL_GEMINI_KEY;
  }
  incidentStore.clear();
  incidentStore.resetSimulate();
});

describe('CrisisSense HTTP API', () => {
  it('GET /api/health returns 200 without leaking secrets and includes strict Helmet CSP header', async () => {
    process.env.GEMINI_API_KEY = 'super-secret-gemini-key-do-not-leak';
    const app = createApp();

    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.mode).toBe('gemini');
    expect(res.body.promptVersions).toBeDefined();
    expect(JSON.stringify(res.body)).not.toContain(
      'super-secret-gemini-key-do-not-leak',
    );

    const csp = String(res.headers['content-security-policy'] ?? '');
    expect(csp).toContain("style-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
  });

  it('POST /api/triage supports single and bulk payloads and rejects invalid payloads with 400', async () => {
    const app = createApp();

    const badEmpty = await request(app).post('/api/triage').send({});
    expect(badEmpty.status).toBe(400);

    const badBlank = await request(app)
      .post('/api/triage')
      .send({ text: '   ' });
    expect(badBlank.status).toBe(400);

    const singleRes = await request(app).post('/api/triage').send({
      text: 'Asking if relief shelter at Dum Dum is open tonight for 2 families.',
      source: 'manual',
    });
    expect(singleRes.status).toBe(200);
    expect(singleRes.body.incidents).toHaveLength(1);
    expect(singleRes.body.stats.total).toBe(1);

    const bulkRes = await request(app)
      .post('/api/triage')
      .send({
        messages: [
          {
            text: 'Water rising rapidly in Salt Lake Sector V, 8 people trapped on terrace, need rescue boat!',
            source: 'bulk',
          },
          {
            text: 'Tree fell across main road near Jadavpur blocking traffic, no injuries.',
            source: 'bulk',
          },
        ],
      });
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.incidents).toHaveLength(2);
    expect(bulkRes.body.stats.total).toBe(3);
  });

  it('GET /api/incidents returns priority-sorted queue and accurate stats', async () => {
    const app = createApp();

    await request(app)
      .post('/api/triage')
      .send({
        messages: [
          {
            text: 'Asking if Dum Dum shelter is open tonight.',
            source: 'bulk',
          },
          {
            text: 'Howrah Station subway 3 injured commuters bleeding heavily, need ambulance!',
            source: 'bulk',
          },
          {
            text: 'Tree fell at Jadavpur blocking road, no injuries.',
            source: 'bulk',
          },
        ],
      });

    const listRes = await request(app).get('/api/incidents');
    expect(listRes.status).toBe(200);
    const incidents = listRes.body.incidents as IncidentRecord[];
    expect(incidents).toHaveLength(3);
    expect(incidents[0]?.extracted.urgency).toBe('Critical');
    expect(incidents[1]?.extracted.urgency).toBe('Medium');
    expect(incidents[2]?.extracted.urgency).toBe('Low');
    expect(listRes.body.stats.critical).toBe(1);
    expect(listRes.body.stats.medium).toBe(1);
    expect(listRes.body.stats.low).toBe(1);
  });

  it('PATCH /api/incidents/:id/verify handles confirm, edit (with score recalc & PII/XSS cleaning), reject, and 404', async () => {
    const app = createApp();

    const triageRes = await request(app).post('/api/triage').send({
      text: 'Water entering my house fast, please help!',
      source: 'manual',
    });
    const created = triageRes.body.incidents[0] as IncidentRecord;
    const initialScore = created.priorityScore;

    // Edit with verified location, higher urgency, people count, and PII/XSS in notes
    const editRes = await request(app)
      .patch(`/api/incidents/${created.id}/verify`)
      .send({
        action: 'edit',
        operatorNotes: 'Called <script>alert(1)</script> +91 9830012345',
        edits: {
          location: 'Canning',
          peopleCount: 10,
          urgency: 'Critical',
          reason:
            'Confirmed by operator Rahul Sen <img onerror="x"> at Canning',
        },
      });
    expect(editRes.status).toBe(200);
    const edited = editRes.body.incident as IncidentRecord;
    expect(edited.verificationStatus).toBe('edited');
    expect(edited.extracted.location).toBe('Canning');
    expect(edited.extracted.locationVerified).toBe(true);
    expect(edited.extracted.coordinates).not.toBeNull();
    expect(edited.needsVerification).toBe(false);
    expect(edited.priorityScore).toBeGreaterThan(initialScore);
    expect(edited.operatorNotes).not.toContain('<script>');
    expect(edited.operatorNotes).toContain('[REDACTED_PHONE]');
    expect(edited.extracted.reason).not.toContain('onerror');

    // Confirm
    const confirmRes = await request(app)
      .patch(`/api/incidents/${created.id}/verify`)
      .send({ action: 'confirm' });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.incident.verificationStatus).toBe('confirmed');
    expect(confirmRes.body.incident.needsVerification).toBe(false);

    // Reject
    const rejectRes = await request(app)
      .patch(`/api/incidents/${created.id}/verify`)
      .send({ action: 'reject' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.incident.verificationStatus).toBe('rejected');
    expect(rejectRes.body.stats.rejected).toBe(1);

    // Unknown id -> 404
    const notFoundRes = await request(app)
      .patch('/api/incidents/nonexistent-id/verify')
      .send({ action: 'confirm' });
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.body.error).toBeDefined();
  });

  it('POST /api/simulate-night/step and reset advance and reset simulation cleanly', async () => {
    const app = createApp();

    const resetRes = await request(app).post('/api/simulate-night/reset');
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.index).toBe(0);
    expect(resetRes.body.total).toBeGreaterThan(0);
    expect(resetRes.body.completed).toBe(false);

    const step1 = await request(app).post('/api/simulate-night/step');
    expect(step1.status).toBe(200);
    expect(step1.body.done).toBe(false);
    expect(step1.body.index).toBe(1);
    expect(step1.body.incident).toBeDefined();
    expect(step1.body.incidents.length).toBe(1);

    const resetAgain = await request(app).post('/api/simulate-night/reset');
    expect(resetAgain.status).toBe(200);
    expect(resetAgain.body.index).toBe(0);
  });

  it('GET /api/trust-metrics returns valid deterministic evaluation report', async () => {
    const app = createApp();

    const res = await request(app).get('/api/trust-metrics');
    expect(res.status).toBe(200);
    const report = res.body as TrustMetricsReport;
    expect(report.mode).toBe('deterministic');
    expect(report.hallucinationRate).toBe(0);
    expect(report.falseMergeRate).toBe(0);
    expect(report.totalCases).toBeGreaterThanOrEqual(25);
  });

  it('returns 404 JSON for unknown /api/* endpoints', async () => {
    const app = createApp();

    const res = await request(app).get('/api/nonexistent');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error).toBe('API endpoint not found');
  });

  it('rate-limits the expensive trust-metrics endpoint with a JSON 429', async () => {
    const app = createApp();
    let last = 200;
    for (let i = 0; i < 8; i += 1) {
      const res = await request(app).get('/api/trust-metrics');
      last = res.status;
      if (res.status === 429) {
        expect(res.body.error).toMatch(/too many/i);
        break;
      }
    }
    expect(last).toBe(429);
  });

  it('assigns a request ID to every API response and ignores client-chosen IDs', async () => {
    const app = createApp();

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(String(res.headers['x-request-id'])).toMatch(/^[0-9a-f-]{16,}$/i);

    // Without TRUST_PROXY a direct client must not choose log IDs.
    const spoofed = await request(app)
      .get('/api/health')
      .set('X-Request-Id', 'client-chosen-id');
    expect(spoofed.headers['x-request-id']).not.toBe('client-chosen-id');
    expect(String(spoofed.headers['x-request-id'])).toMatch(
      /^[0-9a-f-]{16,}$/i,
    );
  });

  it('echoes a safe upstream request ID only behind a trusted proxy', async () => {
    const original = process.env.TRUST_PROXY;
    process.env.TRUST_PROXY = '1';
    try {
      const app = createApp();
      const echoed = await request(app)
        .get('/api/health')
        .set('X-Request-Id', 'upstream-trace-42');
      expect(echoed.headers['x-request-id']).toBe('upstream-trace-42');

      const unsafe = await request(app)
        .get('/api/health')
        .set('X-Request-Id', 'bad id with spaces {"level":"error"}');
      expect(unsafe.headers['x-request-id']).not.toContain('bad id');
    } finally {
      if (original === undefined) delete process.env.TRUST_PROXY;
      else process.env.TRUST_PROXY = original;
    }
  });
});

describe('Endpoint auth posture (review round 2)', () => {
  const ORIGINAL_TOKEN = process.env.API_BEARER_TOKEN;
  const ORIGINAL_PUBLIC_READ = process.env.API_PUBLIC_READ;
  const TOKEN = 's3cret-operator-token';

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    incidentStore.clear();
    incidentStore.resetSimulate();
  });

  afterEach(() => {
    if (ORIGINAL_TOKEN === undefined) {
      delete process.env.API_BEARER_TOKEN;
    } else {
      process.env.API_BEARER_TOKEN = ORIGINAL_TOKEN;
    }
    if (ORIGINAL_PUBLIC_READ === undefined) {
      delete process.env.API_PUBLIC_READ;
    } else {
      process.env.API_PUBLIC_READ = ORIGINAL_PUBLIC_READ;
    }
    incidentStore.clear();
    incidentStore.resetSimulate();
  });

  it('protects incident reads with the bearer token while /api/health stays open', async () => {
    process.env.API_BEARER_TOKEN = TOKEN;
    const app = createApp();

    const noAuth = await request(app).get('/api/incidents');
    expect(noAuth.status).toBe(401);
    expect(noAuth.body.error).toMatch(/bearer token/i);

    const wrongAuth = await request(app)
      .get('/api/incidents')
      .set('Authorization', 'Bearer wrong-token');
    expect(wrongAuth.status).toBe(401);

    const goodAuth = await request(app)
      .get('/api/incidents')
      .set('Authorization', `Bearer ${TOKEN}`);
    expect(goodAuth.status).toBe(200);
    expect(Array.isArray(goodAuth.body.incidents)).toBe(true);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
  });

  it('requires a valid bearer token for live trust metrics, even in demo mode', async () => {
    const openApp = createApp();
    const demoLive = await request(openApp).get('/api/trust-metrics?mode=live');
    expect(demoLive.status).toBe(401);
    expect(demoLive.body.error).toMatch(/live trust metrics/i);

    process.env.API_BEARER_TOKEN = TOKEN;
    const authedApp = createApp();
    const wrong = await request(authedApp)
      .get('/api/trust-metrics?mode=live')
      .set('Authorization', 'Bearer wrong-token');
    expect(wrong.status).toBe(401);

    const right = await request(authedApp)
      .get('/api/trust-metrics?mode=live')
      .set('Authorization', `Bearer ${TOKEN}`);
    expect(right.status).toBe(200);
    expect(right.body.mode).toBe('live');
  });

  it('keeps deterministic trust metrics open in demo mode and token-gated with auth', async () => {
    const openApp = createApp();
    const openRes = await request(openApp).get('/api/trust-metrics');
    expect(openRes.status).toBe(200);
    expect(openRes.body.mode).toBe('deterministic');

    process.env.API_BEARER_TOKEN = TOKEN;
    const authedApp = createApp();
    const gated = await request(authedApp).get('/api/trust-metrics');
    expect(gated.status).toBe(401);
    const allowed = await request(authedApp)
      .get('/api/trust-metrics')
      .set('Authorization', `Bearer ${TOKEN}`);
    expect(allowed.status).toBe(200);
  });

  it('API_PUBLIC_READ=1 reopens read endpoints for public dashboards but never live metrics', async () => {
    process.env.API_BEARER_TOKEN = TOKEN;
    process.env.API_PUBLIC_READ = '1';
    const app = createApp();

    const read = await request(app).get('/api/incidents');
    expect(read.status).toBe(200);

    const deterministic = await request(app).get('/api/trust-metrics');
    expect(deterministic.status).toBe(200);

    const live = await request(app).get('/api/trust-metrics?mode=live');
    expect(live.status).toBe(401);
    expect(live.body.error).toMatch(/live trust metrics/i);

    // Mutations still require the token with public read enabled.
    const mutation = await request(app)
      .post('/api/triage')
      .send({ text: 'Flooding at Dum Dum.' });
    expect(mutation.status).toBe(401);
  });

  it('assertProductionAuthConfig fails fast when production boots without a strong token', () => {
    const strong = 'x'.repeat(MIN_PRODUCTION_TOKEN_LENGTH);
    expect(() =>
      assertProductionAuthConfig({ NODE_ENV: 'production' }),
    ).toThrow(/API_BEARER_TOKEN is required in production/);
    // NODE_ENV spelling variants must not silently disable the guard.
    for (const variant of ['Production', ' production ', 'PROD', 'prod']) {
      expect(() => assertProductionAuthConfig({ NODE_ENV: variant })).toThrow(
        /required in production/,
      );
    }
    expect(() =>
      assertProductionAuthConfig({
        NODE_ENV: 'production',
        API_BEARER_TOKEN: 'a',
      }),
    ).toThrow(/at least 32 characters/);
    expect(() =>
      assertProductionAuthConfig({
        NODE_ENV: 'production',
        API_BEARER_TOKEN: strong,
      }),
    ).not.toThrow();
    expect(() =>
      assertProductionAuthConfig({ NODE_ENV: 'development' }),
    ).not.toThrow();
    expect(() => assertProductionAuthConfig({})).not.toThrow();
  });

  it('keeps the health probe open with a trailing slash or different case', async () => {
    process.env.API_BEARER_TOKEN = TOKEN;
    const app = createApp();
    for (const path of ['/api/health', '/api/health/', '/api/HEALTH']) {
      const res = await request(app).get(path);
      expect(res.status).toBe(200);
    }
    const incidents = await request(app).get('/api/incidents/');
    expect(incidents.status).toBe(401);
  });
});
