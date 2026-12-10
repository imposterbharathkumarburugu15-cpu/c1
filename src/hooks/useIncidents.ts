import { useCallback, useEffect, useState } from 'react';
import type {
  IncidentRecord,
  QueueStats,
  VerifyAction,
} from '../../shared/schemas.js';
import {
  fetchHealth,
  fetchIncidents,
  verifyIncident,
  type TriageResponse,
} from '../api/client.js';

export interface UseIncidentsOptions {
  initialIncidents?: IncidentRecord[];
}

/**
 * Owns all incident-queue data flow: initial load, queue refresh, triage
 * success application, and operator verification. Extracted from App.tsx
 * so the shell component stays focused on layout and navigation.
 */
export function useIncidents({
  initialIncidents = [],
}: UseIncidentsOptions = {}) {
  const [incidents, setIncidents] =
    useState<IncidentRecord[]>(initialIncidents);
  const [stats, setStats] = useState<QueueStats | null>(null);
  const [pipelineMode, setPipelineMode] = useState<
    'gemini' | 'fallback' | 'mixed'
  >('fallback');
  const [isLoading, setIsLoading] = useState(initialIncidents.length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [healthRes, incidentsRes] = await Promise.all([
        fetchHealth(),
        fetchIncidents(),
      ]);
      setPipelineMode(healthRes.mode);
      setIncidents(incidentsRes.incidents);
      setStats(incidentsRes.stats);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to reach CrisisSense backend.',
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialIncidents.length === 0) {
      void loadWorkspaceData();
    }
  }, [initialIncidents.length, loadWorkspaceData]);

  const refreshQueue = useCallback(async () => {
    const res = await fetchIncidents();
    setIncidents(res.incidents);
    setStats(res.stats);
  }, []);

  const handleTriageSuccess = useCallback(
    (res: TriageResponse) => {
      setPipelineMode(res.mode);
      setStats(res.stats);
      if (res.allIncidents) {
        setIncidents(res.allIncidents);
      } else {
        void refreshQueue();
      }
    },
    [refreshQueue],
  );

  const handleVerifyIncident = useCallback(
    async (id: string, payload: VerifyAction) => {
      const res = await verifyIncident(id, payload);
      setStats(res.stats);
      await refreshQueue();
    },
    [refreshQueue],
  );

  /** Applies a server snapshot that already contains incidents + stats. */
  const applySnapshot = useCallback(
    (nextIncidents: IncidentRecord[], nextStats: QueueStats | null) => {
      setIncidents(nextIncidents);
      if (nextStats) {
        setStats(nextStats);
      }
    },
    [],
  );

  return {
    incidents,
    stats,
    pipelineMode,
    isLoading,
    loadError,
    loadWorkspaceData,
    refreshQueue,
    handleTriageSuccess,
    handleVerifyIncident,
    applySnapshot,
    /** Lets the shell surface operation failures (e.g. clear-queue) in the same banner. */
    setLoadError,
  };
}
