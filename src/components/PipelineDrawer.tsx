import { useEffect, useRef, type RefObject } from 'react';
import { CheckCircle2, ShieldCheck, X } from 'lucide-react';
import type {
  IncidentRecord,
  PipelineStageTrace,
  UILanguage,
} from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface PipelineDrawerProps {
  incident: IncidentRecord | null;
  uiLang: UILanguage;
  returnFocusTo: HTMLElement | null;
  onClose: () => void;
}

type DrawerStrings = (typeof UI_STRINGS)['en']['pipelineDrawer'];
type QueueStrings = (typeof UI_STRINGS)['en'];

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Adds/removes the body scroll-lock class and restores focus to the
 * triggering element when the drawer closes.
 */
function useDrawerLifecycle(
  incident: IncidentRecord | null,
  returnFocusTo: HTMLElement | null,
): void {
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (incident) {
      wasOpenRef.current = true;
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
}

/** Traps Tab focus inside the dialog and closes it on Escape. */
function useDrawerFocusTrap(
  dialogRef: RefObject<HTMLDivElement | null>,
  incident: IncidentRecord | null,
  onClose: () => void,
): void {
  useEffect(() => {
    if (!incident || typeof document === 'undefined') return;

    const getFocusableElements = (): HTMLElement[] => {
      const dialogEl = dialogRef.current;
      if (!dialogEl) return [];
      return Array.from(
        dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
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
  }, [dialogRef, incident, onClose]);
}

/** Drawer title bar with the focus-target close button. */
function DrawerHeader(props: {
  d: DrawerStrings;
  closeBtnRef: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  return (
    <div className="drawer-header">
      <h2 id="pipeline-drawer-title" className="drawer-title">
        {props.d.title}
      </h2>
      <button
        ref={props.closeBtnRef}
        type="button"
        className="drawer-close-btn"
        onClick={props.onClose}
        aria-label={props.d.close}
      >
        <X size={16} aria-hidden="true" />
        {props.d.close}
      </button>
    </div>
  );
}

/** Location, urgency, and masked report text summary at the drawer top. */
function IncidentSummaryBox(props: {
  incident: IncidentRecord;
  strings: QueueStrings;
}) {
  return (
    <div id="pipeline-drawer-desc" className="incident-reason-box">
      <strong>
        {props.incident.extracted.location ??
          props.strings.queue.locationMissing}{' '}
        · {props.strings.urgency[props.incident.extracted.urgency]}
      </strong>
      <div>{props.incident.maskedText}</div>
    </div>
  );
}

/** Auditor verdict box with hallucination badge and applied corrections. */
function AuditorBox(props: {
  audit: IncidentRecord['audit'];
  d: DrawerStrings;
}) {
  const auditorClean = props.audit.passed && !props.audit.hallucinationDetected;
  return (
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
          <span>{props.d.auditorTitle}</span>
        </strong>
        <span className="badge badge-neutral">
          {props.audit.hallucinationDetected
            ? props.d.hallucinationDetected
            : props.d.noHallucination}
        </span>
      </div>

      <div>
        {auditorClean ? props.d.auditorPassed : props.d.auditorCorrected}
      </div>
      <div>{props.audit.auditNotes}</div>

      {props.audit.correctionsApplied.length > 0 && (
        <div>
          <strong>{props.d.correctionsLabel}:</strong>
          <ul className="verification-reasons-list">
            {props.audit.correctionsApplied.map((corr, idx) => (
              <li key={`corr-${idx}`}>{corr}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** One pipeline stage row: execution order, metadata, summary, warnings. */
function StageItem(props: { stage: PipelineStageTrace; d: DrawerStrings }) {
  const stage = props.stage;
  return (
    <div className="stage-item">
      <div className="stage-item-header">
        <span className="stage-name">
          {stage.step}. {stage.agent}
        </span>
        <span className="stage-meta mono-data">
          {props.d.promptVersion}: {stage.promptVersion} ·{' '}
          {props.d.modeLabels[stage.mode]} · {props.d.durationMs}:{' '}
          {stage.durationMs}ms
        </span>
      </div>

      <p className="stage-summary">{stage.summary}</p>

      {stage.warnings.length > 0 && (
        <div>
          <strong className="stage-meta">{props.d.warnings}:</strong>
          <ul className="stage-warnings">
            {stage.warnings.map((w, idx) => (
              <li key={`${stage.agent}-w-${idx}`}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Pipeline stages sorted by their actual runtime execution step. */
function StageList(props: { trace: PipelineStageTrace[]; d: DrawerStrings }) {
  return (
    <div className="stage-list">
      {[...props.trace]
        .sort((a, b) => a.step - b.step)
        .map((stage) => (
          <StageItem
            key={`${stage.agent}-${stage.promptVersion}`}
            stage={stage}
            d={props.d}
          />
        ))}
    </div>
  );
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

  useDrawerLifecycle(incident, returnFocusTo);
  useDrawerFocusTrap(dialogRef, incident, onClose);

  if (!incident) return null;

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
        <DrawerHeader d={d} closeBtnRef={closeBtnRef} onClose={onClose} />

        <div className="drawer-body">
          <IncidentSummaryBox incident={incident} strings={strings} />
          <AuditorBox audit={incident.audit} d={d} />
          <StageList trace={incident.pipelineTrace} d={d} />
        </div>
      </div>
    </div>
  );
}
