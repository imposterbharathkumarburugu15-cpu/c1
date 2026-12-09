import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  HelpCircle,
  Info,
  Lock,
  MapPin,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  IncidentRecord,
  UILanguage,
  UrgencyLevel,
  VerifyAction,
} from '../../shared/schemas.js';
import { GAZETTEER_PLACES } from '../../shared/gazetteer.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface IncidentCardProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onVerify: (id: string, payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
}

const URGENCY_OPTIONS: ReadonlyArray<UrgencyLevel> = [
  'Critical',
  'High',
  'Medium',
  'Low',
];

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function IncidentCard({
  incident,
  uiLang,
  isSelected,
  onSelect,
  onVerify,
  onInspectPipeline,
}: IncidentCardProps) {
  const strings = UI_STRINGS[uiLang];
  const q = strings.queue;
  const { extracted, securityFlags, piiMetadata } = incident;

  const [isEditing, setIsEditing] = useState(false);
  const [showMergedSources, setShowMergedSources] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    people?: string;
    reason?: string;
  }>({});
  const editLocInputRef = useRef<HTMLInputElement | null>(null);

  const [editLocation, setEditLocation] = useState(extracted.location ?? '');
  const [editPeople, setEditPeople] = useState(
    extracted.peopleCount !== null ? String(extracted.peopleCount) : '',
  );
  const [editUrgency, setEditUrgency] = useState<UrgencyLevel>(extracted.urgency);
  const [editReason, setEditReason] = useState(extracted.reason);
  const [editNotes, setEditNotes] = useState(incident.operatorNotes ?? '');

  useEffect(() => {
    if (isEditing) {
      editLocInputRef.current?.focus();
    }
  }, [isEditing]);

  const hasSecurityFlag =
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected ||
    securityFlags.spamSuspected ||
    securityFlags.xssSanitized;

  const sortedSuggestions = [...incident.suggestedPlan.suggestions].sort(
    (a, b) => a.priority - b.priority,
  );

  const openEditForm = () => {
    setEditLocation(extracted.location ?? '');
    setEditPeople(
      extracted.peopleCount !== null ? String(extracted.peopleCount) : '',
    );
    setEditUrgency(extracted.urgency);
    setEditReason(extracted.reason);
    setEditNotes(incident.operatorNotes ?? '');
    setActionError(null);
    setFieldErrors({});
    setIsEditing(true);
  };

  const runAction = async (payload: VerifyAction) => {
    setIsMutating(true);
    setActionError(null);
    try {
      await onVerify(incident.id, payload);
      setIsEditing(false);
      setFieldErrors({});
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Verification update failed.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  const handleSaveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedLoc = editLocation.trim();
    const parsedPeople = editPeople.trim()
      ? Number.parseInt(editPeople.trim(), 10)
      : null;

    const nextErrors: { people?: string; reason?: string } = {};

    if (
      parsedPeople !== null &&
      (Number.isNaN(parsedPeople) || parsedPeople < 1 || parsedPeople > 10000)
    ) {
      nextErrors.people =
        'People count must be a whole number between 1 and 10000.';
    }

    const trimmedReason = editReason.trim();
    if (!trimmedReason) {
      nextErrors.reason = 'Reason cannot be empty.';
    }

    if (nextErrors.people || nextErrors.reason) {
      setFieldErrors(nextErrors);
      setActionError(nextErrors.people ?? nextErrors.reason ?? null);
      return;
    }

    setFieldErrors({});
    await runAction({
      action: 'edit',
      operatorNotes: editNotes.trim() || undefined,
      edits: {
        location: trimmedLoc.length > 0 ? trimmedLoc : null,
        peopleCount: parsedPeople,
        urgency: editUrgency,
        reason: trimmedReason,
      },
    });
  };

  const cardClasses = [
    'incident-card',
    `incident-card--${extracted.urgency}`,
    isSelected ? 'incident-card--selected' : '',
    incident.verificationStatus === 'rejected' ? 'incident-card--rejected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      className={cardClasses}
      id={`incident-${incident.id}`}
      onClick={() => onSelect(incident.id)}
    >
      <div className="incident-top-row">
        <div className="badge-strip">
          <span className={`badge badge-urgency--${extracted.urgency}`}>
            {extracted.urgency === 'Critical' && (
              <AlertOctagon size={13} aria-hidden="true" />
            )}
            {extracted.urgency === 'High' && (
              <AlertTriangle size={13} aria-hidden="true" />
            )}
            {extracted.urgency === 'Medium' && (
              <AlertCircle size={13} aria-hidden="true" />
            )}
            {extracted.urgency === 'Low' && (
              <Info size={13} aria-hidden="true" />
            )}
            {strings.urgency[extracted.urgency]}
          </span>

          <span className="badge badge-neutral tabular-nums">
            {q.priorityScoreLabel}: {Math.round(incident.priorityScore)}
          </span>

          <span className="badge badge-neutral tabular-nums">
            {q.confidenceLabel}: {Math.round(extracted.confidence * 100)}%
          </span>

          <span className="badge badge-neutral mono-data">
            {extracted.language.toUpperCase()}
          </span>

          <span
            className={`badge badge-status--${incident.verificationStatus}`}
          >
            {strings.verificationStatus[incident.verificationStatus]}
          </span>

          {incident.mergedCount > 1 && (
            <span className="badge badge-neutral tabular-nums">
              {q.mergedBadgePrefix}: {incident.mergedCount}
            </span>
          )}

          {piiMetadata.hasPII && (
            <span className="badge badge-pii">
              <Lock size={12} aria-hidden="true" />
              {q.piiRedactedBadge} ({piiMetadata.redactedCount})
            </span>
          )}

          {hasSecurityFlag && (
            <span className="badge badge-security">
              <ShieldAlert size={12} aria-hidden="true" />
              {q.securityAlertBadge}
            </span>
          )}
        </div>

        <span className="mono-data ingestion-hint">
          {formatShortTime(incident.createdAt)}
        </span>
      </div>

      {incident.needsVerification && (
        <div className="verification-alert" role="status">
          <div className="verification-alert-title">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{q.needsVerificationBanner}</span>
          </div>
          {incident.verificationReasons.length > 0 && (
            <ul className="verification-reasons-list">
              {incident.verificationReasons.map((reason, idx) => (
                <li key={`${incident.id}-vr-${idx}`}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="incident-message">{incident.maskedText}</p>

      <div className="incident-reason-box">
        <span className="incident-reason-label">{q.reasonLabel}:</span>
        <span>{extracted.reason}</span>
      </div>

      <div className="incident-facts-grid">
        <div className="fact-cell">
          <span className="fact-label">{q.locationLabel}</span>
          <div className="fact-value">
            {extracted.location ? (
              <>
                {extracted.locationVerified && extracted.coordinates ? (
                  <button
                    type="button"
                    className="location-focus-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(incident.id);
                    }}
                    aria-pressed={isSelected}
                    aria-label={`${strings.map.pinAriaPrefix} ${extracted.location}`}
                  >
                    <MapPin size={14} aria-hidden="true" />
                    <span>{extracted.location}</span>
                  </button>
                ) : (
                  <>
                    <MapPin size={14} aria-hidden="true" />
                    <span>{extracted.location}</span>
                  </>
                )}
                <span
                  className={`badge ${
                    extracted.locationVerified
                      ? 'badge-verified'
                      : 'badge-unverified'
                  }`}
                >
                  {extracted.locationVerified ? (
                    <CheckCircle2 size={12} aria-hidden="true" />
                  ) : (
                    <HelpCircle size={12} aria-hidden="true" />
                  )}
                  {extracted.locationVerified
                    ? q.locationVerifiedBadge
                    : q.locationUnverifiedBadge}
                </span>
              </>
            ) : (
              <>
                <MapPin size={14} aria-hidden="true" />
                <span>{q.locationMissing}</span>
              </>
            )}
          </div>
        </div>

        <div className="fact-cell">
          <span className="fact-label">{q.peopleLabel}</span>
          <div className="fact-value tabular-nums">
            {extracted.peopleCount !== null
              ? extracted.peopleCount
              : q.noneLabel}
          </div>
        </div>

        <div className="fact-cell">
          <span className="fact-label">{q.injuriesLabel}</span>
          <div className="fact-value">
            {extracted.injuries && extracted.injuries.length > 0
              ? extracted.injuries.join(', ')
              : q.noneLabel}
          </div>
        </div>

        <div className="fact-cell">
          <span className="fact-label">{q.resourcesLabel}</span>
          <div className="fact-value">
            {extracted.resourcesNeeded.length > 0
              ? extracted.resourcesNeeded.join(', ')
              : q.noneLabel}
          </div>
        </div>
      </div>

      {incident.mergedSources.length > 1 && (
        <div className="merged-sources-box">
          <button
            type="button"
            className="btn btn-sm"
            onClick={(e) => {
              e.stopPropagation();
              setShowMergedSources((prev) => !prev);
            }}
            aria-expanded={showMergedSources}
          >
            {showMergedSources ? (
              <ChevronUp size={15} aria-hidden="true" />
            ) : (
              <ChevronDown size={15} aria-hidden="true" />
            )}
            {q.mergedSourcesToggle} ({incident.mergedSources.length})
          </button>

          {showMergedSources && (
            <ul className="merged-sources-list">
              {incident.mergedSources.map((src) => (
                <li key={src.reportId} className="merged-source-item">
                  <div className="mono-data ingestion-hint">
                    {formatShortTime(src.receivedAt)} · {src.language.toUpperCase()}
                  </div>
                  <div>{src.maskedText}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {sortedSuggestions.length > 0 && (
        <div className="advisory-box">
          <div className="advisory-header-row">
            <h3 className="advisory-title">{q.advisoryHeader}</h3>
            <span className="advisory-notice-badge">{q.advisoryBadge}</span>
          </div>
          <ul className="advisory-list">
            {sortedSuggestions.map((item) => (
              <li
                key={`${incident.id}-plan-${item.priority}-${item.teamType}`}
                className="advisory-item"
              >
                <div className="advisory-item-head tabular-nums">
                  #{item.priority} {item.teamType}
                  {item.resources.length > 0
                    ? `: ${item.resources.join(', ')}`
                    : ''}
                </div>
                <div className="advisory-item-rationale">{item.rationale}</div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {incident.operatorNotes && !isEditing && (
        <div className="operator-note-display">
          <strong>{q.operatorNotesLabel}:</strong> {incident.operatorNotes}
        </div>
      )}

      {isEditing && (
        <form
          className="edit-form-box"
          noValidate
          onSubmit={(e) => void handleSaveEdit(e)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIsEditing(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="edit-form-grid">
            <div className="form-field">
              <label
                htmlFor={`edit-loc-${incident.id}`}
                className="form-label"
              >
                {q.editLocationLabel}
              </label>
              <input
                ref={editLocInputRef}
                id={`edit-loc-${incident.id}`}
                type="text"
                className="form-control"
                list={`gazetteer-list-${incident.id}`}
                value={editLocation}
                onChange={(e) => setEditLocation(e.target.value)}
                aria-describedby={`edit-loc-hint-${incident.id}`}
              />
              <span
                id={`edit-loc-hint-${incident.id}`}
                className="sr-only"
              >
                {q.editLocationLabel}
              </span>
              <datalist id={`gazetteer-list-${incident.id}`}>
                {GAZETTEER_PLACES.map((place) => (
                  <option key={place.canonicalKey} value={place.name} />
                ))}
              </datalist>
            </div>

            <div className="form-field">
              <label
                htmlFor={`edit-people-${incident.id}`}
                className="form-label"
              >
                {q.editPeopleLabel}
              </label>
              <input
                id={`edit-people-${incident.id}`}
                type="number"
                min={1}
                max={10000}
                className="form-control tabular-nums"
                value={editPeople}
                onChange={(e) => {
                  setEditPeople(e.target.value);
                  if (fieldErrors.people) {
                    setFieldErrors((prev) => ({ ...prev, people: undefined }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.people)}
                aria-describedby={
                  fieldErrors.people
                    ? `edit-people-error-${incident.id}`
                    : undefined
                }
              />
              {fieldErrors.people && (
                <div
                  id={`edit-people-error-${incident.id}`}
                  className="field-error-text"
                  role="alert"
                >
                  {fieldErrors.people}
                </div>
              )}
            </div>

            <div className="form-field">
              <label
                htmlFor={`edit-urgency-${incident.id}`}
                className="form-label"
              >
                {q.editUrgencyLabel}
              </label>
              <select
                id={`edit-urgency-${incident.id}`}
                className="form-control"
                value={editUrgency}
                onChange={(e) =>
                  setEditUrgency(e.target.value as UrgencyLevel)
                }
              >
                {URGENCY_OPTIONS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {strings.urgency[lvl]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-field">
            <label
              htmlFor={`edit-reason-${incident.id}`}
              className="form-label"
            >
              {q.editReasonLabel}
            </label>
            <input
              id={`edit-reason-${incident.id}`}
              type="text"
              className="form-control"
              value={editReason}
              onChange={(e) => {
                setEditReason(e.target.value);
                if (fieldErrors.reason) {
                  setFieldErrors((prev) => ({ ...prev, reason: undefined }));
                }
              }}
              aria-invalid={Boolean(fieldErrors.reason)}
              aria-describedby={
                fieldErrors.reason
                  ? `edit-reason-error-${incident.id}`
                  : undefined
              }
            />
            {fieldErrors.reason && (
              <div
                id={`edit-reason-error-${incident.id}`}
                className="field-error-text"
                role="alert"
              >
                {fieldErrors.reason}
              </div>
            )}
          </div>

          <div className="form-field">
            <label
              htmlFor={`edit-notes-${incident.id}`}
              className="form-label"
            >
              {q.operatorNotesLabel}
            </label>
            <input
              id={`edit-notes-${incident.id}`}
              type="text"
              className="form-control"
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
            />
          </div>

          <div className="card-verify-buttons">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isMutating}
            >
              <Check size={15} aria-hidden="true" />
              {q.saveEditBtn}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setIsEditing(false)}
              disabled={isMutating}
            >
              {q.cancelEditBtn}
            </button>
          </div>
        </form>
      )}

      {actionError && (
        <div className="status-message status-message--error" role="alert">
          {actionError}
        </div>
      )}

      <div
        className="card-actions-row"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-verify-buttons">
          <button
            type="button"
            className="btn btn-sm btn-confirm"
            disabled={isMutating}
            onClick={() =>
              void runAction({
                action: 'confirm',
                operatorNotes: incident.operatorNotes ?? undefined,
              })
            }
          >
            <Check size={15} aria-hidden="true" />
            {q.confirmBtn}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            disabled={isMutating}
            onClick={openEditForm}
          >
            <Edit3 size={15} aria-hidden="true" />
            {q.editBtn}
          </button>

          <button
            type="button"
            className="btn btn-sm btn-reject"
            disabled={isMutating}
            onClick={() =>
              void runAction({
                action: 'reject',
                operatorNotes: incident.operatorNotes ?? undefined,
              })
            }
          >
            <X size={15} aria-hidden="true" />
            {q.rejectBtn}
          </button>
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={(e) => onInspectPipeline(incident, e.currentTarget)}
        >
          <Eye size={15} aria-hidden="true" />
          {q.inspectPipelineBtn}
        </button>
      </div>
    </article>
  );
}
