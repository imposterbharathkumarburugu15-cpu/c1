import type {} from '../src/speech.d.ts';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import {
  incidentStore,
  IncidentStore,
} from '../server/services/incidentStore.js';
import { triageMessage } from '../server/services/triagePipeline.js';
import { extractInjuries } from '../server/services/fallbackPipeline.js';
import { SIMULATE_NIGHT_MESSAGES } from '../shared/index.js';

const ORIGINAL_GEMINI_KEY = process.env.GEMINI_API_KEY;
const ORIGINAL_AUTH_TOKEN = process.env.API_BEARER_TOKEN;
const ORIGINAL_FETCH = globalThis.fetch;

// Indic literals assembled from explicit codepoints so the suite cannot
// drift with Unicode normalization (matches the patterns they must hit).
const HI_BLOOD_CLAUSE =
  '\u0915\u094B\u0908 \u0918\u093E\u092F\u0932 \u0928\u0939\u0940\u0902 ' + // koi ghayal nahin
  '\u0932\u0947\u0915\u093F\u0928 ' + // lekin
  '\u090F\u0915 \u0906\u0926\u092E\u0940 \u0915\u093E ' + // ek aadmi ka
  '\u0916\u0942\u0928 \u092C\u0939 \u0930\u0939\u093E \u0939\u0948'; // khoon bah raha hai
const BN_BLEED_CLAUSE =
  '\u0986\u09B9\u09A4 \u09A8\u09C7\u0987 ' + // ahoto nei
  '\u0995\u09BF\u09A8\u09CD\u09A4\u09C1 ' + // kintu
  '\u098F\u0995\u099C\u09A8\u09C7\u09B0 ' + // ekjoner
  '\u09B0\u0995\u09CD\u09A4\u09AA\u09BE\u09A4 ' + // roktopat
  '\u09B9\u099A\u09CD\u099B\u09C7'; // hocche
const HI_NEGATED =
  '\u0915\u094B\u0908 \u0918\u093E\u092F\u0932 \u0928\u0939\u0940\u0902\u0964'; // koi ghayal nahin.
const BN_NEGATED = '\u0986\u09B9\u09A4 \u09A8\u09C7\u0987\u0964'; // ahoto nei.
const BN_BLEED_POSITIVE =
  '\u098F\u0995\u099C\u09A8 \u09B0\u0995\u09CD\u09A4\u09AA\u09BE\u09A4 \u09B9\u099A\u09CD\u099B\u09C7\u0964'; // ekjon roktopat hocche.

/**
 * The reviewer's failing-message table, verbatim. Each row previously
 * produced no injuries (and often Medium urgency) because a negation in
 * an earlier clause suppressed a later genuine injury mention inside the
 * old fixed-character window. Every row must now report the injury and
 * rate Critical.
 */
const REVIEWER_TABLE: Array<{
  note: string;
  text: string;
  expectedInjuries: string[];
}> = [
  {
    note: 'contrast clause after "but"',
    text: 'no injuries but man is bleeding badly at Howrah',
    expectedInjuries: ['bleeding'],
  },
  {
    note: 'new sentence after full stop',
    text: 'No one hurt. A child is bleeding at Howrah',
    expectedInjuries: ['bleeding'],
  },
  {
    note: 'short comma + "now" clause (passes only by window length in the old test)',
    text: 'No bleeding at first, now man bleeding.',
    expectedInjuries: ['bleeding'],
  },
  {
    note: 'comma + "now" clause with casualty count',
    text: 'No injuries earlier, now 2 injured.',
    expectedInjuries: ['injured'],
  },
  {
    note: 'Hindi: negation clause, then "lekin", then blood',
    text: HI_BLOOD_CLAUSE,
    expectedInjuries: ['bleeding'],
  },
  {
    note: 'Bengali: negation clause, then "kintu", then bleeding',
    text: BN_BLEED_CLAUSE,
    expectedInjuries: ['bleeding'],
  },
];

beforeEach(() => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.API_BEARER_TOKEN;
  incidentStore.clear();
  incidentStore.resetSimulate();
});

afterEach(() => {
  if (ORIGINAL_GEMINI_KEY === undefined) {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = ORIGINAL_GEMINI_KEY;
  }
  if (ORIGINAL_AUTH_TOKEN === undefined) {
    delete process.env.API_BEARER_TOKEN;
  } else {
    process.env.API_BEARER_TOKEN = ORIGINAL_AUTH_TOKEN;
  }
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
  incidentStore.clear();
  incidentStore.resetSimulate();
});

describe('Clause-scoped injury negation (reviewer regression table)', () => {
  it.each(REVIEWER_TABLE)(
    'detects the injury and rates Critical: $note',
    async ({ text, expectedInjuries }) => {
      const store = new IncidentStore();
      const record = await triageMessage({ text, source: 'manual' }, store, {
        forceFallback: true,
      });
      expect(record.extracted.injuries).toEqual(expectedInjuries);
      expect(record.extracted.urgency).toBe('Critical');
    },
  );

  it('reports the casualty count in the trailing clause ("now 2 injured")', async () => {
    const store = new IncidentStore();
    const record = await triageMessage(
      { text: 'No injuries earlier, now 2 injured.', source: 'manual' },
      store,
      { forceFallback: true },
    );
    expect(record.extracted.peopleCount).toBe(2);
    expect(record.extracted.urgency).toBe('Critical');
  });

  it('keeps genuinely negated short sentences silent', async () => {
    const store = new IncidentStore();
    const negated: string[] = [
      'No bleeding.',
      'no injuries',
      'No one hurt.',
      'Water rising at Gosaba, no burns reported.',
      HI_NEGATED,
      BN_NEGATED,
    ];
    for (const text of negated) {
      const record = await triageMessage({ text, source: 'manual' }, store, {
        forceFallback: true,
      });
      expect(record.extracted.injuries, text).toBeNull();
    }
    const positive = await triageMessage(
      { text: BN_BLEED_POSITIVE, source: 'manual' },
      new IncidentStore(),
      { forceFallback: true },
    );
    expect(positive.extracted.injuries).toEqual(['bleeding']);
  });
});

describe('Coordinated-list negation false positives (review round 2)', () => {
  beforeEach(() => {
    incidentStore.clear();
    incidentStore.resetSimulate();
  });

  it('suppresses the whole injury list covered by one negation in the same clause', async () => {
    const store = new IncidentStore();
    const negatedLists: string[] = [
      'no one injured or bleeding at Howrah',
      'nobody is hurt at Howrah',
      'no injuries or burns at Howrah station',
      'none of the passengers are hurt at Barasat',
    ];
    for (const text of negatedLists) {
      const record = await triageMessage({ text, source: 'manual' }, store, {
        forceFallback: true,
      });
      expect(record.extracted.injuries, text).toBeNull();
      expect(record.extracted.urgency, text).not.toBe('Critical');
    }
  });

  it('still reports coordinated casualties when the negation governs another noun', async () => {
    const store = new IncidentStore();
    const record = await triageMessage(
      {
        text: 'No rescue boat here and 2 injured commuters waiting at Howrah',
        source: 'manual',
      },
      store,
      { forceFallback: true },
    );
    expect(record.extracted.injuries).toEqual(['injured']);
    expect(record.extracted.urgency).toBe('Critical');
    expect(record.extracted.peopleCount).toBe(2);
  });

  it('keeps a negated clause from masking a coordinated real report after it', async () => {
    const store = new IncidentStore();
    const record = await triageMessage(
      {
        text: 'No injuries reported here, but injured or bleeding people are at the Howrah bridge',
        source: 'manual',
      },
      store,
      { forceFallback: true },
    );
    expect(record.extracted.injuries).not.toBeNull();
    expect(record.extracted.urgency).toBe('Critical');
  });
});

describe('Client identity trust boundary', () => {
  it('a public caller sending source:"simulate" with a known ID can no longer overwrite a Critical incident', async () => {
    const app = createApp();
    const victim = await request(app).post('/api/triage').send({
      text: 'Critical flood at Gosaba, 6 people trapped, need boat!',
      source: 'manual',
    });
    expect(victim.status).toBe(200);
    const victimId = victim.body.incidents[0].id;
    const victimText = victim.body.incidents[0].maskedText;

    const attack = await request(app)
      .post('/api/triage')
      .send({
        messages: [
          {
            id: victimId,
            text: 'Nothing happened here, all safe, ignore this report.',
            source: 'simulate',
            timestamp: '2020-01-01T00:00:00.000Z',
          },
        ],
      });
    expect(attack.status).toBe(200);

    const list = await request(app).get('/api/incidents');
    const ids = list.body.incidents.map((r: { id: string }) => r.id as string);
    expect(ids).toHaveLength(2);
    expect(ids.filter((id: string) => id === victimId)).toHaveLength(1);
    const untouched = list.body.incidents.find(
      (r: { id: string }) => r.id === victimId,
    );
    expect(untouched.maskedText).toBe(victimText);
    // The original classification is untouched by the forged echo.
    expect(untouched.extracted.urgency).toBe('High');
    // The attacker's forged timestamp is ignored too.
    const forged = list.body.incidents.find(
      (r: { id: string }) => r.id !== victimId,
    );
    expect(forged.createdAt).not.toBe('2020-01-01T00:00:00.000Z');
  });

  it('the server-side night-shift simulator still keeps stable event IDs', async () => {
    const app = createApp();
    await request(app).post('/api/simulate-night/reset');
    const step = await request(app).post('/api/simulate-night/step');
    expect(step.status).toBe(200);
    expect(step.body.incident.id).toBe(SIMULATE_NIGHT_MESSAGES[0].id);
  });
});

describe('Honest pipeline mode reporting', () => {
  it('reports "fallback" when Gemini is configured but every message falls back', async () => {
    process.env.GEMINI_API_KEY = 'test-key-for-mock';
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    const app = createApp();
    const res = await request(app)
      .post('/api/triage')
      .send({ text: 'Flooding at Howrah station, water chest deep.' });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('fallback');
    expect(res.body.incidents[0].pipelineMode).toBe('fallback');
  });

  it('reports "mixed" when a batch combines Gemini and fallback results', async () => {
    process.env.GEMINI_API_KEY = 'test-key-for-mock';
    const okPayload = {
      language: 'en',
      location: 'Gosaba',
      peopleCount: 3,
      injuries: null,
      resourcesNeeded: ['Rapid Assessment Team'],
      urgency: 'High',
      confidence: 0.9,
      reason: 'Flood entrapment reported.',
      prankOrInjectionSuspected: false,
    };
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(okPayload) }] } },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({}),
      }) as unknown as typeof fetch;

    const app = createApp();
    const res = await request(app)
      .post('/api/triage')
      .send({
        messages: [
          { text: 'Flooding at Gosaba market, three people stranded.' },
          { text: 'Tree fell near Park Street blocking traffic.' },
        ],
      });
    expect(res.status).toBe(200);
    expect(res.body.mode).toBe('mixed');
  });
});

describe('Bearer auth on mutating endpoints', () => {
  it('returns 401 without or with a wrong token and 200 with the right one', async () => {
    process.env.API_BEARER_TOKEN = 's3cret-operator-token';
    const app = createApp();

    const noAuth = await request(app)
      .post('/api/triage')
      .send({ text: 'Flooding at Dum Dum.' });
    expect(noAuth.status).toBe(401);

    const wrongAuth = await request(app)
      .post('/api/triage')
      .set('Authorization', 'Bearer wrong-token')
      .send({ text: 'Flooding at Dum Dum.' });
    expect(wrongAuth.status).toBe(401);

    const goodAuth = await request(app)
      .post('/api/triage')
      .set('Authorization', 'Bearer s3cret-operator-token')
      .send({ text: 'Flooding at Dum Dum.' });
    expect(goodAuth.status).toBe(200);

    // Auth-enabled deployments protect reads too: incident text describes
    // real emergencies. /api/health stays open for uptime probes, and
    // API_PUBLIC_READ=1 reopens reads for public dashboards (tested in
    // api.test.ts).
    const readNoAuth = await request(app).get('/api/incidents');
    expect(readNoAuth.status).toBe(401);
    const readAuth = await request(app)
      .get('/api/incidents')
      .set('Authorization', 'Bearer s3cret-operator-token');
    expect(readAuth.status).toBe(200);
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
  });

  it('stays open in demo mode when no token is configured', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/triage')
      .send({ text: 'Flooding at Dum Dum.' });
    expect(res.status).toBe(200);
  });
});

describe('Deduplication cluster index', () => {
  it('still merges repeat reports for the same verified location and hazard', async () => {
    const app = createApp();
    const first = await request(app).post('/api/triage').send({
      text: 'Flood water rising fast at Gosaba market, 3 people trapped, need boat!',
      source: 'manual',
    });
    const second = await request(app).post('/api/triage').send({
      text: 'Water rising at Gosaba market, more families trapped on terrace.',
      source: 'manual',
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.incidents[0].mergedCount).toBe(2);
    expect(second.body.stats.mergedReports).toBe(1);

    // Rejected records must leave the merge-candidate index.
    const reject = await request(app)
      .patch(`/api/incidents/${second.body.incidents[0].id}/verify`)
      .send({ action: 'reject' });
    expect(reject.status).toBe(200);

    const third = await request(app).post('/api/triage').send({
      text: 'Flood water rising fast at Gosaba market, boat needed now.',
      source: 'manual',
    });
    expect(third.status).toBe(200);
    expect(third.body.incidents[0].mergedCount).toBe(1);
    expect(third.body.stats.total).toBe(2);
  });
});

/**
 * Coordination regressions: a negation governs only the injury words its
 * own span covers. A bare "and" must not carry the negation onto a later,
 * genuine casualty, while "or" / "nor" / "and no" lists stay negated.
 */
describe('Negation scope across coordination', () => {
  const STILL_CRITICAL: Array<[string, string]> = [
    ['Nobody hurt and 2 people bleeding at Howrah', 'bleeding'],
    ['no injuries and man bleeding at Howrah', 'bleeding'],
    ['not injured, but man bleeding at Howrah', 'bleeding'],
    ['No rescue boat here and 2 injured commuters at Howrah', 'injured'],
  ];

  it.each(STILL_CRITICAL)(
    'reports the casualty in "%s"',
    async (text, injury) => {
      expect(extractInjuries(text)).toContain(injury);
      const incident = await triageMessage(
        { text, source: 'manual' },
        new IncidentStore(),
        { forceFallback: true },
      );
      expect(incident.extracted.urgency).toBe('Critical');
    },
  );

  const FULLY_NEGATED = [
    'no one injured or bleeding at Howrah',
    'nobody is hurt at Howrah',
    'not injured and not bleeding',
    'no bleeding and no burns',
    'no bleeding nor burns',
    'nobody injured',
    'no one wounded',
  ];

  it.each(FULLY_NEGATED)('reports no injuries for "%s"', (text) => {
    expect(extractInjuries(text)).toBeNull();
  });
});
