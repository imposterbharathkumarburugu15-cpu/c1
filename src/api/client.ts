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
  mode: 'gemini' | 'fallback';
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
  const res = await fetch('/api/incidents');
  return parseJsonOrThrow<IncidentsResponse>(res);
}

export async function triageMessages(
  messages: TriageMessageInput[],
): Promise<TriageResponse> {
  const res = await fetch('/api/triage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(actionPayload),
  });
  return parseJsonOrThrow<VerifyResponse>(res);
}

export async function clearIncidents(): Promise<ClearIncidentsResponse> {
  const res = await fetch('/api/incidents', {
    method: 'DELETE',
  });
  return parseJsonOrThrow<ClearIncidentsResponse>(res);
}

export async function resetSimulateNight(): Promise<SimulateResetResponse> {
  const res = await fetch('/api/simulate-night/reset', {
    method: 'POST',
  });
  return parseJsonOrThrow<SimulateResetResponse>(res);
}

export async function stepSimulateNight(): Promise<SimulateStepResponse> {
  const res = await fetch('/api/simulate-night/step', {
    method: 'POST',
  });
  return parseJsonOrThrow<SimulateStepResponse>(res);
}

export async function fetchTrustMetrics(
  mode: 'deterministic' | 'live' = 'deterministic',
): Promise<TrustMetricsReport> {
  const res = await fetch(
    `/api/trust-metrics?mode=${encodeURIComponent(mode)}`,
  );
  return parseJsonOrThrow<TrustMetricsReport>(res);
}
