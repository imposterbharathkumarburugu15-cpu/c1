import type {
  IncidentRecord,
  QueueStats,
  SimulateNightEvent,
  TriageMessageInput,
  TrustMetricsReport,
  VerifyAction,
} from '../../shared/schemas.js';

export interface HealthResponse {
  status: 'ok';
  mode: 'gemini' | 'fallback';
  promptVersions: Record<string, string>;
  timestamp: string;
}

export interface IncidentsResponse {
  incidents: IncidentRecord[];
  stats: QueueStats;
}

export interface TriageResponse {
  incidents: IncidentRecord[];
  allIncidents?: IncidentRecord[];
  stats: QueueStats;
  /** Mode the returned incidents actually used: "mixed" when a batch
   * combined Gemini and fallback extractions. */
  mode: 'gemini' | 'fallback' | 'mixed';
}

export interface VerifyResponse {
  incident: IncidentRecord;
  stats: QueueStats;
}

export interface ClearIncidentsResponse {
  ok: boolean;
  stats: QueueStats;
}

export interface SimulateResetResponse {
  ok: boolean;
  index: number;
  total: number;
  completed: boolean;
  stats: QueueStats;
}

export interface SimulateStepResponse {
  done: boolean;
  index: number;
  total: number;
  completed: boolean;
  event: SimulateNightEvent | null;
  incident: IncidentRecord | null;
  incidents: IncidentRecord[];
  stats: QueueStats;
}

/**
 * Returns Authorization headers for API calls. The token is NEVER compiled
 * into the bundle: any VITE_* variable becomes public JavaScript, so the
 * only supported path is the operator entering the token at runtime, stored
 * in localStorage via the header token dialog (crisissense.apiToken).
 */
function authHeaders(): Record<string, string> {
  let token: string | null = null;
  try {
    token = globalThis.localStorage?.getItem('crisissense.apiToken') ?? null;
  } catch {
    // localStorage unavailable (SSR/privacy mode) — no token header.
  }
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  let payload: unknown;
  try {
    payload = await res.json();
  } catch {
    if (!res.ok) {
      throw new Error(`Request failed (${res.status} ${res.statusText})`);
    }
    throw new Error('Server returned invalid JSON');
  }

  if (!res.ok) {
    const errMsg =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof (payload as { error: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Request failed (${res.status} ${res.statusText})`;
    throw new Error(errMsg);
  }

  return payload as T;
}

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  return parseJsonOrThrow<HealthResponse>(res);
}

export async function fetchIncidents(): Promise<IncidentsResponse> {
  // Auth-enabled deployments protect GET endpoints too; the token is sent
  // when the operator stored one, and omitted in open demo mode.
  const res = await fetch('/api/incidents', { headers: authHeaders() });
  return parseJsonOrThrow<IncidentsResponse>(res);
}

export async function triageMessages(
  messages: TriageMessageInput[],
): Promise<TriageResponse> {
  const res = await fetch('/api/triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ messages }),
  });
  return parseJsonOrThrow<TriageResponse>(res);
}

export async function verifyIncident(
  id: string,
  actionPayload: VerifyAction,
): Promise<VerifyResponse> {
  const res = await fetch(`/api/incidents/${encodeURIComponent(id)}/verify`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(actionPayload),
  });
  return parseJsonOrThrow<VerifyResponse>(res);
}

export async function clearIncidents(): Promise<ClearIncidentsResponse> {
  const res = await fetch('/api/incidents', {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return parseJsonOrThrow<ClearIncidentsResponse>(res);
}

export async function resetSimulateNight(): Promise<SimulateResetResponse> {
  const res = await fetch('/api/simulate-night/reset', {
    method: 'POST',
    headers: authHeaders(),
  });
  return parseJsonOrThrow<SimulateResetResponse>(res);
}

export async function stepSimulateNight(): Promise<SimulateStepResponse> {
  const res = await fetch('/api/simulate-night/step', {
    method: 'POST',
    headers: authHeaders(),
  });
  return parseJsonOrThrow<SimulateStepResponse>(res);
}

export async function fetchTrustMetrics(
  mode: 'deterministic' | 'live' = 'deterministic',
): Promise<TrustMetricsReport> {
  // Live mode fans out to Gemini server-side and always requires the token.
  const res = await fetch(
    `/api/trust-metrics?mode=${encodeURIComponent(mode)}`,
    {
      headers: authHeaders(),
    },
  );
  return parseJsonOrThrow<TrustMetricsReport>(res);
}
