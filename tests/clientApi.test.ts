import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearIncidents,
  fetchHealth,
  fetchIncidents,
  fetchTrustMetrics,
  triageMessages,
  verifyIncident,
} from '../src/api/client.js';

/**
 * Unit coverage for the dashboard API client: runtime-token auth headers,
 * URL construction, and error normalization. The token is read from
 * localStorage at call time — never from build-time env (the removed
 * VITE_API_TOKEN path), so no secret can end up in the JS bundle.
 */

type FetchCall = { url: string; init: RequestInit | undefined };

let fetchCalls: FetchCall[] = [];

function stubFetch(response: Partial<Response>): void {
  const fetchMock = vi.fn(
    async (url: RequestInfo | URL, init?: RequestInit) => {
      fetchCalls.push({ url: String(url), init });
      return {
        ok: true,
        status: 200,
        statusText: 'OK',
        json: async () => ({}),
        ...response,
      } as unknown as Response;
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return;
}

function stubLocalStorage(storage: {
  getItem: (key: string) => string | null;
}) {
  vi.stubGlobal('localStorage', storage);
}

beforeEach(() => {
  fetchCalls = [];
  // Default: no stored token, clean global state per test.
  stubLocalStorage({ getItem: () => null });
  vi.unstubAllGlobals();
  stubFetch({ json: async () => ({}) });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Dashboard API client', () => {
  it('sends a Bearer header from the runtime localStorage token on GET /api/incidents', async () => {
    stubLocalStorage({
      getItem: (key) =>
        key === 'crisissense.apiToken' ? 'runtime-token' : null,
    });

    await fetchIncidents();

    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0]?.url).toBe('/api/incidents');
    const headers = new Headers(fetchCalls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBe('Bearer runtime-token');
  });

  it('omits the Authorization header entirely when no token is stored', async () => {
    await fetchTrustMetrics();

    const headers = new Headers(fetchCalls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('keeps working when localStorage is unavailable (privacy mode / SSR)', async () => {
    vi.stubGlobal('localStorage', undefined);

    await expect(fetchIncidents()).resolves.toEqual({});
    const headers = new Headers(fetchCalls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('never reads a build-time VITE_* token into the request headers', async () => {
    // Even if a stale VITE_API_TOKEN lingers in the environment, the client
    // must not consult import.meta.env at all (regression guard for the
    // bundle-secret leak).
    process.env.VITE_API_TOKEN = 'should-never-leak';
    await fetchIncidents();
    const headers = new Headers(fetchCalls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBeNull();
    delete process.env.VITE_API_TOKEN;
  });

  it('posts triage batches with JSON body and auth headers, and PATCH-verifies with encoded IDs', async () => {
    stubLocalStorage({ getItem: () => 'op-token' });

    await triageMessages([
      { text: 'Flooding at Gosaba market.', source: 'manual' },
    ]);
    expect(fetchCalls[0]?.url).toBe('/api/triage');
    expect(fetchCalls[0]?.init?.method).toBe('POST');
    const postHeaders = new Headers(fetchCalls[0]?.init?.headers);
    expect(postHeaders.get('Authorization')).toBe('Bearer op-token');
    expect(postHeaders.get('Content-Type')).toBe('application/json');
    expect(String(fetchCalls[0]?.init?.body)).toContain('Gosaba');

    await verifyIncident('incident/with slash', { action: 'confirm' });
    expect(fetchCalls[1]?.url).toBe(
      '/api/incidents/incident%2Fwith%20slash/verify',
    );
    expect(fetchCalls[1]?.init?.method).toBe('PATCH');
  });

  it('builds the trust-metrics mode query and DELETE clears with auth', async () => {
    await fetchTrustMetrics('live');
    expect(fetchCalls[0]?.url).toBe('/api/trust-metrics?mode=live');

    await clearIncidents();
    expect(fetchCalls[1]?.url).toBe('/api/incidents');
    expect(fetchCalls[1]?.init?.method).toBe('DELETE');
    const headers = new Headers(fetchCalls[1]?.init?.headers);
    expect(headers.get('Authorization')).toBeNull();
  });

  it('surfaces server error payloads and malformed JSON as readable failures', async () => {
    stubFetch({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () => ({
        error: 'Unauthorized: missing or invalid bearer token',
      }),
    });
    await expect(fetchHealth()).rejects.toThrow(
      /missing or invalid bearer token/,
    );

    stubFetch({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () => {
        throw new Error('not json');
      },
    });
    await expect(fetchIncidents()).rejects.toThrow(
      'Request failed (500 Internal Server Error)',
    );

    stubFetch({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => {
        throw new Error('not json');
      },
    });
    await expect(fetchHealth()).rejects.toThrow('Server returned invalid JSON');
  });

  it('health checks stay anonymous so uptime probes work before any token exists', async () => {
    await fetchHealth();
    expect(fetchCalls[0]?.url).toBe('/api/health');
    const headers = new Headers(fetchCalls[0]?.init?.headers);
    expect(headers.get('Authorization')).toBeNull();
  });
});
