import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { TrustMetricsReport, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import { fetchTrustMetrics } from '../api/client.js';

interface TrustPanelProps {
  uiLang: UILanguage;
  initialReport?: TrustMetricsReport | null;
}

type TrustStrings = (typeof UI_STRINGS)['en']['trustPanel'];

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/** Loads the trust-metrics report, with error handling and busy state. */
function useTrustMetricsLoader(initialReport: TrustMetricsReport | null): {
  report: TrustMetricsReport | null;
  isLoading: boolean;
  errorMsg: string | null;
  loadMetrics: (mode?: 'deterministic' | 'live') => Promise<void>;
} {
  const [report, setReport] = useState<TrustMetricsReport | null>(
    initialReport,
  );
  const [isLoading, setIsLoading] = useState(initialReport === null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMetrics = useCallback(
    async (mode: 'deterministic' | 'live' = 'deterministic') => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const data = await fetchTrustMetrics(mode);
        setReport(data);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to load trust metrics.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!initialReport) {
      void loadMetrics('deterministic');
    }
  }, [initialReport, loadMetrics]);

  return { report, isLoading, errorMsg, loadMetrics };
}

/** Tile definitions driving the headline metric grid. */
const METRIC_TILE_DEFS: ReadonlyArray<{
  label: (t: TrustStrings) => string;
  value: (report: TrustMetricsReport) => string;
  highlight?: boolean;
}> = [
  {
    label: (t) => t.hallucinationRate,
    value: (r) => formatPct(r.hallucinationRate),
    highlight: true,
  },
  {
    label: (t) => t.auditorInterceptions,
    value: (r) => String(r.auditorInterceptions),
  },
  {
    label: (t) => t.urgencyAccuracy,
    value: (r) => formatPct(r.urgencyAccuracy),
  },
  {
    label: (t) => t.languageAccuracy,
    value: (r) => formatPct(r.languageAccuracy),
  },
  {
    label: (t) => t.locationPresenceAccuracy,
    value: (r) => formatPct(r.locationPresenceAccuracy),
  },
  { label: (t) => t.criticalHighF1, value: (r) => formatPct(r.criticalHighF1) },
  {
    label: (t) => t.needsVerificationPrecision,
    value: (r) => formatPct(r.needsVerificationPrecision),
  },
  {
    label: (t) => t.falseMergeRate,
    value: (r) => formatPct(r.falseMergeRate),
    highlight: true,
  },
  {
    label: (t) => t.prankInjectionRate,
    value: (r) => formatPct(r.prankAndInjectionDetectionRate),
  },
];

/** Headline metric tiles. */
function MetricTileGrid(props: {
  report: TrustMetricsReport;
  t: TrustStrings;
}) {
  return (
    <div className="trust-metrics-grid">
      {METRIC_TILE_DEFS.map((def, idx) => (
        <div
          key={idx}
          className={`metric-tile ${def.highlight ? 'metric-tile--highlight' : ''}`}
        >
          <span className="metric-label">{def.label(props.t)}</span>
          <span className="metric-value tabular-nums">
            {def.value(props.report)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Language rows shown in the per-language breakdown table. */
const LANG_ROWS: ReadonlyArray<{
  key: 'en' | 'hi' | 'bn' | 'mixed';
  label: string;
}> = [
  { key: 'en', label: 'English (en)' },
  { key: 'hi', label: 'Hindi / Hinglish (hi)' },
  { key: 'bn', label: 'Bengali / Banglish (bn)' },
  { key: 'mixed', label: 'Code-Mixed (mixed)' },
];

/** Per-language evaluation breakdown table. */
function PerLanguageTable(props: {
  report: TrustMetricsReport;
  t: TrustStrings;
}) {
  return (
    <>
      <h3 className="panel-title">{props.t.perLanguageTitle}</h3>
      <div className="trust-table-wrap">
        <table className="trust-table">
          <thead>
            <tr>
              <th scope="col">{props.t.colLanguage}</th>
              <th scope="col">{props.t.colCases}</th>
              <th scope="col">{props.t.colUrgencyAcc}</th>
              <th scope="col">{props.t.colLanguageAcc}</th>
              <th scope="col">{props.t.colHallucination}</th>
            </tr>
          </thead>
          <tbody>
            {LANG_ROWS.map((row) => {
              const metric = props.report.perLanguage[row.key];
              return (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td className="tabular-nums">{metric.total}</td>
                  <td className="tabular-nums">
                    {formatPct(metric.urgencyAccuracy)}
                  </td>
                  <td className="tabular-nums">
                    {formatPct(metric.languageAccuracy)}
                  </td>
                  <td className="tabular-nums">
                    {formatPct(metric.hallucinationRate)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Panel header with mode badge and re-run button. */
function TrustPanelHeader(props: {
  t: TrustStrings;
  report: TrustMetricsReport | null;
  isLoading: boolean;
  onRerun: () => void;
}) {
  return (
    <div className="panel-header">
      <div>
        <h2 id="trust-panel-title" className="panel-title">
          {props.t.title}
        </h2>
        <p className="panel-subtitle">{props.t.subtitle}</p>
      </div>

      <div className="trust-header-actions">
        {props.report && (
          <span className="badge badge-neutral mono-data">
            {props.t.evaluatedMode}: {props.report.mode}
          </span>
        )}
        <button
          type="button"
          className="btn btn-primary"
          disabled={props.isLoading}
          onClick={props.onRerun}
        >
          <RefreshCw size={16} aria-hidden="true" />
          {props.isLoading ? props.t.running : props.t.rerunButton}
        </button>
      </div>
    </div>
  );
}

export function TrustPanel({ uiLang, initialReport = null }: TrustPanelProps) {
  const strings = UI_STRINGS[uiLang];
  const t = strings.trustPanel;
  const { report, isLoading, errorMsg, loadMetrics } =
    useTrustMetricsLoader(initialReport);

  return (
    <section
      className="panel"
      aria-labelledby="trust-panel-title"
      aria-busy={isLoading}
    >
      <TrustPanelHeader
        t={t}
        report={report}
        isLoading={isLoading}
        onRerun={() => void loadMetrics('deterministic')}
      />

      <div className="panel-body">
        {errorMsg && (
          <div className="status-message status-message--error" role="alert">
            {errorMsg}
          </div>
        )}

        {isLoading && !report ? (
          <div className="empty-state-box" role="status">
            <p className="empty-state-title">{t.running}</p>
          </div>
        ) : report ? (
          <>
            <MetricTileGrid report={report} t={t} />
            <PerLanguageTable report={report} t={t} />
          </>
        ) : null}
      </div>
    </section>
  );
}
