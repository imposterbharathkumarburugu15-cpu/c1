import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { TrustMetricsReport, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import { fetchTrustMetrics } from '../api/client.js';

interface TrustPanelProps {
  uiLang: UILanguage;
  initialReport?: TrustMetricsReport | null;
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function TrustPanel({ uiLang, initialReport = null }: TrustPanelProps) {
  const strings = UI_STRINGS[uiLang];
  const t = strings.trustPanel;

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

  const langRows: ReadonlyArray<{
    key: 'en' | 'hi' | 'bn' | 'mixed';
    label: string;
  }> = [
    { key: 'en', label: 'English (en)' },
    { key: 'hi', label: 'Hindi / Hinglish (hi)' },
    { key: 'bn', label: 'Bengali / Banglish (bn)' },
    { key: 'mixed', label: 'Code-Mixed (mixed)' },
  ];

  return (
    <section
      className="panel"
      aria-labelledby="trust-panel-title"
      aria-busy={isLoading}
    >
      <div className="panel-header">
        <div>
          <h2 id="trust-panel-title" className="panel-title">
            {t.title}
          </h2>
          <p className="panel-subtitle">{t.subtitle}</p>
        </div>

        <div className="trust-header-actions">
          {report && (
            <span className="badge badge-neutral mono-data">
              {t.evaluatedMode}: {report.mode}
            </span>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={isLoading}
            onClick={() => void loadMetrics('deterministic')}
          >
            <RefreshCw size={16} aria-hidden="true" />
            {isLoading ? t.running : t.rerunButton}
          </button>
        </div>
      </div>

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
            <div className="trust-metrics-grid">
              <div className="metric-tile metric-tile--highlight">
                <span className="metric-label">{t.hallucinationRate}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.hallucinationRate)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">{t.auditorInterceptions}</span>
                <span className="metric-value tabular-nums">
                  {report.auditorInterceptions}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">{t.urgencyAccuracy}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.urgencyAccuracy)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">{t.languageAccuracy}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.languageAccuracy)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">
                  {t.locationPresenceAccuracy}
                </span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.locationPresenceAccuracy)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">{t.criticalHighF1}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.criticalHighF1)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">
                  {t.needsVerificationPrecision}
                </span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.needsVerificationPrecision)}
                </span>
              </div>

              <div className="metric-tile metric-tile--highlight">
                <span className="metric-label">{t.falseMergeRate}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.falseMergeRate)}
                </span>
              </div>

              <div className="metric-tile">
                <span className="metric-label">{t.prankInjectionRate}</span>
                <span className="metric-value tabular-nums">
                  {formatPct(report.prankAndInjectionDetectionRate)}
                </span>
              </div>
            </div>

            <h3 className="panel-title">{t.perLanguageTitle}</h3>
            <div className="trust-table-wrap">
              <table className="trust-table">
                <thead>
                  <tr>
                    <th scope="col">{t.colLanguage}</th>
                    <th scope="col">{t.colCases}</th>
                    <th scope="col">{t.colUrgencyAcc}</th>
                    <th scope="col">{t.colLanguageAcc}</th>
                    <th scope="col">{t.colHallucination}</th>
                  </tr>
                </thead>
                <tbody>
                  {langRows.map((row) => {
                    const metric = report.perLanguage[row.key];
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
        ) : null}
      </div>
    </section>
  );
}
