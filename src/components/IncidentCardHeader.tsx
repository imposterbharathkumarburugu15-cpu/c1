import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  Lock,
  MapPin,
  ShieldAlert,
} from 'lucide-react';
import type { IncidentRecord, UILanguage } from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';

const URGENCY_ICONS = {
  Critical: AlertOctagon,
  High: AlertTriangle,
  Medium: AlertCircle,
  Low: Info,
} as const;

export function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function hasAnySecurityFlag(flags: IncidentRecord['securityFlags']): boolean {
  return (
    flags.promptInjectionDetected ||
    flags.prankSuspected ||
    flags.spamSuspected ||
    flags.xssSanitized
  );
}

interface IncidentHeaderProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
}

function IncidentStatusBadges({ incident, uiLang }: IncidentHeaderProps) {
  const strings = UI_STRINGS[uiLang];
  const q = strings.queue;
  const { extracted, securityFlags, piiMetadata } = incident;
  const UrgencyIcon = URGENCY_ICONS[extracted.urgency];

  return (
    <div className="badge-strip">
      <span className={`badge badge-urgency--${extracted.urgency}`}>
        <UrgencyIcon size={13} aria-hidden="true" />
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
      <span className={`badge badge-status--${incident.verificationStatus}`}>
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
      {hasAnySecurityFlag(securityFlags) && (
        <span className="badge badge-security">
          <ShieldAlert size={12} aria-hidden="true" />
          {q.securityAlertBadge}
        </span>
      )}
    </div>
  );
}

/**
 * Renders urgency, priority, confidence, language, verification, and safety badges.
 */
export function IncidentCardHeader({ incident, uiLang }: IncidentHeaderProps) {
  return (
    <div className="incident-top-row">
      <IncidentStatusBadges incident={incident} uiLang={uiLang} />
      <span className="mono-data ingestion-hint">
        {formatShortTime(incident.createdAt)}
      </span>
    </div>
  );
}

/**
 * Renders the verification warning banner when an incident requires review.
 */
export function VerificationAlertBanner({
  incident,
  uiLang,
}: {
  incident: IncidentRecord;
  uiLang: UILanguage;
}) {
  if (!incident.needsVerification) return null;
  const q = UI_STRINGS[uiLang].queue;

  return (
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
  );
}

function LocationVerifiedBadge({
  verified,
  uiLang,
}: {
  verified: boolean;
  uiLang: UILanguage;
}) {
  const q = UI_STRINGS[uiLang].queue;
  return (
    <span
      className={`badge ${verified ? 'badge-verified' : 'badge-unverified'}`}
    >
      {verified ? (
        <CheckCircle2 size={12} aria-hidden="true" />
      ) : (
        <HelpCircle size={12} aria-hidden="true" />
      )}
      {verified ? q.locationVerifiedBadge : q.locationUnverifiedBadge}
    </span>
  );
}

interface LocationCellProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isSelected: boolean;
  onSelect: (id: string) => void;
}

function LocationValue({
  incident,
  uiLang,
  isSelected,
  onSelect,
}: LocationCellProps) {
  const strings = UI_STRINGS[uiLang];
  const { extracted } = incident;
  if (!extracted.location) {
    return (
      <>
        <MapPin size={14} aria-hidden="true" />
        <span>{strings.queue.locationMissing}</span>
      </>
    );
  }
  const canFocusPin = Boolean(
    extracted.locationVerified && extracted.coordinates,
  );
  return (
    <>
      {canFocusPin ? (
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
      <LocationVerifiedBadge
        verified={extracted.locationVerified}
        uiLang={uiLang}
      />
    </>
  );
}

export function LocationFactCell(props: LocationCellProps) {
  const q = UI_STRINGS[props.uiLang].queue;
  return (
    <div className="fact-cell">
      <span className="fact-label">{q.locationLabel}</span>
      <div className="fact-value">
        <LocationValue {...props} />
      </div>
    </div>
  );
}
