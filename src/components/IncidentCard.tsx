import { useState } from 'react';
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
  VerifyAction,
} from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import { IncidentEditForm } from './IncidentEditForm.js';

interface IncidentCardProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onVerify: (id: string, payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
}

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Renders a ranked triage incident card with verification status, evidence,
 * advisory team/resource suggestions, and Confirm/Edit/Reject controls.
 */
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

  const hasSecurityFlag =
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected ||
    securityFlags.spamSuspected ||
    securityFlags.xssSanitized;

  const sortedSuggestions = [...incident.suggestedPlan.suggestions].sort(
    (a, b) => a.priority - b.priority,
  );

  const openEditForm = () => {
    setActionError(null);
    setIsEditing(true);
  };

  const runAction = async (payload: VerifyAction) => {
    setIsMutating(true);
    setActionError(null);
    try {
      await onVerify(incident.id, payload);
      setIsEditing(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Verification update failed.',
      );
    } finally {
      setIsMutating(false);
    }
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
                    {formatShortTime(src.receivedAt)} ·{' '}
                    {src.language.toUpperCase()}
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
        <IncidentEditForm
          incident={incident}
          uiLang={uiLang}
          isMutating={isMutating}
          onSave={runAction}
          onCancel={() => setIsEditing(false)}
          onValidationError={setActionError}
        />
      )}

      {actionError && (
        <div className="status-message status-message--error" role="alert">
          {actionError}
        </div>
      )}

      <div className="card-actions-row" onClick={(e) => e.stopPropagation()}>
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
