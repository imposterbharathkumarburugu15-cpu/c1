import { useEffect, useRef } from 'react';
import { CheckCircle2, ShieldCheck, X } from 'lucide-react';
import type { IncidentRecord, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface PipelineDrawerProps {
  incident: IncidentRecord | null;
  uiLang: UILanguage;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
}

export function PipelineDrawer({
  incident,
  uiLang,
  returnFocusTo,
  onClose,
}: PipelineDrawerProps) {
  const strings = UI_STRINGS[uiLang];
  const d = strings.pipelineDrawer;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (incident) {
      wasOpenRef.current = true;
      closeBtnRef.current?.focus();
      if (typeof document !== 'undefined') {
        document.body.classList.add('drawer-open');
      }
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      if (typeof document !== 'undefined') {
        document.body.classList.remove('drawer-open');
      }
      if (returnFocusTo && typeof returnFocusTo.focus === 'function') {
        returnFocusTo.focus();
      }
    }

    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('drawer-open');
      }
    };
  }, [incident, returnFocusTo]);

  useEffect(() => {
    if (!incident || typeof document === 'undefined') return;

    const getFocusableElements = (): HTMLElement[] => {
      const dialogEl = dialogRef.current;
      if (!dialogEl) return [];
      const selector =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      return Array.from(dialogEl.querySelectorAll<HTMLElement>(selector));
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'Tab') {
        const focusables = getFocusableElements();
        if (focusables.length === 0) {
          event.preventDefault();
          dialogRef.current?.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (
            !active ||
            active === first ||
            !dialogRef.current?.contains(active)
          ) {
            event.preventDefault();
            last.focus();
          }
        } else if (
          !active ||
          active === last ||
          !dialogRef.current?.contains(active)
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [incident, onClose]);

  if (!incident) return null;

  const { audit } = incident;
  const auditorClean = audit.passed && !audit.hallucinationDetected;

  return (
    <div
      className="drawer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="drawer-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pipeline-drawer-title"
        aria-describedby="pipeline-drawer-desc"
        tabIndex={-1}
      >
        <div className="drawer-header">
          <h2 id="pipeline-drawer-title" className="drawer-title">
            {d.title}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="drawer-close-btn"
            onClick={onClose}
            aria-label={d.close}
          >
            <X size={16} aria-hidden="true" />
            {d.close}
          </button>
        </div>

        <div className="drawer-body">
          <div id="pipeline-drawer-desc" className="incident-reason-box">
            <strong>
              {incident.extracted.location ?? strings.queue.locationMissing} ·{' '}
              {strings.urgency[incident.extracted.urgency]}
            </strong>
            <div>{incident.maskedText}</div>
          </div>

          <div
            className={`auditor-box ${
              auditorClean ? 'auditor-box--clean' : 'auditor-box--intervened'
            }`}
          >
            <div className="advisory-header-row">
              <strong className="auditor-heading">
                {auditorClean ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={16} aria-hidden="true" />
                )}
                <span>{d.auditorTitle}</span>
              </strong>
              <span className="badge badge-neutral">
                {audit.hallucinationDetected
                  ? d.hallucinationDetected
                  : d.noHallucination}
              </span>
            </div>

            <div>{auditorClean ? d.auditorPassed : d.auditorCorrected}</div>
            <div>{audit.auditNotes}</div>

            {audit.correctionsApplied.length > 0 && (
              <div>
                <strong>{d.correctionsLabel}:</strong>
                <ul className="verification-reasons-list">
                  {audit.correctionsApplied.map((corr, idx) => (
                    <li key={`corr-${idx}`}>{corr}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="stage-list">
            {incident.pipelineTrace.map((stage) => (
              <div
                key={`${stage.agent}-${stage.promptVersion}`}
                className="stage-item"
              >
                <div className="stage-item-header">
                  <span className="stage-name">{stage.agent}</span>
                  <span className="stage-meta mono-data">
                    {d.promptVersion}: {stage.promptVersion} ·{' '}
                    {d.modeLabels[stage.mode]} · {d.durationMs}:{' '}
                    {stage.durationMs}ms
                  </span>
                </div>

                <p className="stage-summary">{stage.summary}</p>

                {stage.warnings.length > 0 && (
                  <div>
                    <strong className="stage-meta">{d.warnings}:</strong>
                    <ul className="stage-warnings">
                      {stage.warnings.map((w, idx) => (
                        <li key={`${stage.agent}-w-${idx}`}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
