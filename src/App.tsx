import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Layers, Trash2 } from 'lucide-react';
import type {
  IncidentRecord,
  SimulateNightEvent,
  TrustMetricsReport,
  UILanguage,
} from '../shared/schemas.js';
import { SIMULATE_NIGHT_MESSAGES } from '../shared/simulateNight.js';
import { UI_STRINGS } from '../shared/i18n.js';
import {
  clearIncidents,
  resetSimulateNight,
  type SimulateResetResponse,
  type SimulateStepResponse,
} from './api/client.js';
import { useIncidents } from './hooks/useIncidents.js';
import { ApiTokenControls } from './components/ApiTokenControls.js';
import { SafetyBanner } from './components/SafetyBanner.js';
import { IngestionPanel } from './components/IngestionPanel.js';
import { SimulateNightBar } from './components/SimulateNightBar.js';
import { IncidentQueue } from './components/IncidentQueue.js';
import { IncidentMap } from './components/IncidentMap.js';
import { PipelineDrawer } from './components/PipelineDrawer.js';
import { TrustPanel } from './components/TrustPanel.js';

export interface AppProps {
  initialUiLang?: UILanguage;
  initialIncidents?: IncidentRecord[];
  initialTab?: 'command' | 'trust';
  initialTrustReport?: TrustMetricsReport | null;
}

const LANG_OPTIONS: ReadonlyArray<{ code: UILanguage; label: string }> = [
  { code: 'en', label: 'EN' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'bn', label: 'বাংলা' },
];

export default function App({
  initialUiLang = 'en',
  initialIncidents = [],
  initialTab = 'command',
  initialTrustReport = null,
}: AppProps) {
  const [uiLang, setUiLang] = useState<UILanguage>(initialUiLang);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = uiLang;
    }
  }, [uiLang]);
  const [activeTab, setActiveTab] = useState<'command' | 'trust'>(initialTab);

  const {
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
    setLoadError,
  } = useIncidents({ initialIncidents });

  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(
    null,
  );
  const [inspectedIncidentId, setInspectedIncidentId] = useState<string | null>(
    null,
  );
  const [drawerReturnFocusEl, setDrawerReturnFocusEl] =
    useState<HTMLElement | null>(null);
  const [isClearing, setIsClearing] = useState(false);

  const [simulateIndex, setSimulateIndex] = useState(0);
  const [simulateTotal, setSimulateTotal] = useState(
    SIMULATE_NIGHT_MESSAGES.length,
  );
  const [simulateCompleted, setSimulateCompleted] = useState(false);
  const [simulateLastEvent, setSimulateLastEvent] =
    useState<SimulateNightEvent | null>(null);

  const strings = UI_STRINGS[uiLang];

  const handleStepComplete = useCallback(
    (res: SimulateStepResponse) => {
      applySnapshot(res.incidents, res.stats);
      setSimulateIndex(res.index);
      setSimulateTotal(res.total);
      setSimulateCompleted(res.completed || res.done);
      if (res.event) {
        setSimulateLastEvent(res.event);
      }
      if (res.incident) {
        setSelectedIncidentId(res.incident.id);
      }
    },
    [applySnapshot],
  );

  const handleResetComplete = useCallback(
    (res: SimulateResetResponse) => {
      setSimulateIndex(res.index);
      setSimulateTotal(res.total);
      setSimulateCompleted(res.completed);
      setSimulateLastEvent(null);
      setSelectedIncidentId(null);
      setInspectedIncidentId(null);
      void refreshQueue();
    },
    [refreshQueue],
  );

  const handleClearQueue = async () => {
    setIsClearing(true);
    try {
      const [clearRes, simResetRes] = await Promise.all([
        clearIncidents(),
        resetSimulateNight(),
      ]);
      applySnapshot([], clearRes.stats);
      setSimulateIndex(simResetRes.index);
      setSimulateTotal(simResetRes.total);
      setSimulateCompleted(simResetRes.completed);
      setSimulateLastEvent(null);
      setSelectedIncidentId(null);
      setInspectedIncidentId(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to clear queue.',
      );
    } finally {
      setIsClearing(false);
    }
  };

  const handleInspectPipeline = useCallback(
    (incident: IncidentRecord, triggerEl: HTMLElement) => {
      setDrawerReturnFocusEl(triggerEl);
      setInspectedIncidentId(incident.id);
    },
    [],
  );

  const inspectedIncident = useMemo(
    () => incidents.find((i) => i.id === inspectedIncidentId) ?? null,
    [incidents, inspectedIncidentId],
  );

  return (
    <div className="app-shell">
      <a href="#main-workspace" className="skip-link">
        {strings.aria.skipToWorkspace}
      </a>

      <SafetyBanner uiLang={uiLang} />

      <header className="command-header">
        <div className="command-header-inner">
          <div className="brand-block">
            <div className="brand-title-row">
              <h1 className="brand-title">{strings.appName}</h1>
              <span
                className={`mode-pill ${
                  pipelineMode === 'gemini'
                    ? 'mode-pill--gemini'
                    : pipelineMode === 'mixed'
                      ? 'mode-pill--mixed'
                      : 'mode-pill--fallback'
                }`}
              >
                {pipelineMode === 'gemini'
                  ? strings.header.modeGemini
                  : pipelineMode === 'mixed'
                    ? strings.header.modeMixed
                    : strings.header.modeFallback}
              </span>
            </div>
            <p className="brand-subtitle">{strings.appSubtitle}</p>
          </div>

          <div className="header-controls">
            <nav className="nav-tabs" aria-label={strings.aria.mainNav}>
              <button
                type="button"
                className={`nav-tab ${
                  activeTab === 'command' ? 'nav-tab--active' : ''
                }`}
                aria-current={activeTab === 'command' ? 'page' : undefined}
                onClick={() => setActiveTab('command')}
              >
                <Layers size={16} aria-hidden="true" />
                {strings.header.tabCommandDesk}
              </button>
              <button
                type="button"
                className={`nav-tab ${
                  activeTab === 'trust' ? 'nav-tab--active' : ''
                }`}
                aria-current={activeTab === 'trust' ? 'page' : undefined}
                onClick={() => setActiveTab('trust')}
              >
                <BarChart3 size={16} aria-hidden="true" />
                {strings.header.tabTrustPanel}
              </button>
            </nav>

            <div
              className="lang-switcher"
              role="group"
              aria-label={strings.aria.languageSelect}
            >
              {LANG_OPTIONS.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  className={`lang-btn ${
                    uiLang === lang.code ? 'lang-btn--active' : ''
                  }`}
                  aria-pressed={uiLang === lang.code}
                  onClick={() => setUiLang(lang.code)}
                >
                  {lang.label}
                </button>
              ))}
            </div>

            <ApiTokenControls
              uiLang={uiLang}
              onTokenChanged={() => void loadWorkspaceData()}
            />

            <button
              type="button"
              className="btn-header-danger"
              disabled={isClearing || incidents.length === 0}
              onClick={() => void handleClearQueue()}
            >
              <Trash2 size={15} aria-hidden="true" />
              {strings.header.clearQueue}
            </button>
          </div>
        </div>
      </header>

      <main id="main-workspace" className="workspace-main" tabIndex={-1}>
        {activeTab === 'command' ? (
          <>
            <SimulateNightBar
              uiLang={uiLang}
              index={simulateIndex}
              total={simulateTotal}
              completed={simulateCompleted}
              lastEvent={simulateLastEvent}
              onStepComplete={handleStepComplete}
              onResetComplete={handleResetComplete}
            />

            <div className="command-grid">
              <div className="command-left">
                <IngestionPanel
                  uiLang={uiLang}
                  onTriageSuccess={handleTriageSuccess}
                />

                <IncidentQueue
                  incidents={incidents}
                  stats={stats}
                  uiLang={uiLang}
                  isLoading={isLoading}
                  loadError={loadError}
                  selectedIncidentId={selectedIncidentId}
                  onSelectIncident={setSelectedIncidentId}
                  onVerifyIncident={handleVerifyIncident}
                  onInspectPipeline={handleInspectPipeline}
                  onRetryLoad={() => void loadWorkspaceData()}
                />
              </div>

              <aside
                className="command-right"
                aria-label={strings.aria.sectorMap}
              >
                <IncidentMap
                  incidents={incidents}
                  uiLang={uiLang}
                  selectedIncidentId={selectedIncidentId}
                  onSelectIncident={setSelectedIncidentId}
                />
              </aside>
            </div>
          </>
        ) : (
          <TrustPanel uiLang={uiLang} initialReport={initialTrustReport} />
        )}
      </main>

      <PipelineDrawer
        incident={inspectedIncident}
        uiLang={uiLang}
        returnFocusTo={drawerReturnFocusEl}
        onClose={() => setInspectedIncidentId(null)}
      />
    </div>
  );
}
