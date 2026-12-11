import { useId, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Edit3, Eye, X } from 'lucide-react';
import type {
  IncidentRecord,
  UILanguage,
  VerifyAction,
} from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import {
  formatShortTime,
  IncidentCardHeader,
  LocationFactCell,
  VerificationAlertBanner,
} from './IncidentCardHeader.js';
export { formatShortTime, IncidentCardHeader, VerificationAlertBanner };

/**
 * Renders the extracted metadata grid (location, people, injuries, resources).
 */
export function IncidentFactsGrid({
  incident,
  uiLang,
  isSelected,
  onSelect,
}: {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isSelected: boolean;
  onSelect: (id: string) => void;
}) {
  const q = UI_STRINGS[uiLang].queue;
  const { extracted } = incident;
  const injuriesText =
    extracted.injuries && extracted.injuries.length > 0
      ? extracted.injuries.join(', ')
      : q.noneLabel;
  const resourcesText =
    extracted.resourcesNeeded.length > 0
      ? extracted.resourcesNeeded.join(', ')
      : q.noneLabel;

  return (
    <div className="incident-facts-grid">
      <LocationFactCell
        incident={incident}
        uiLang={uiLang}
        isSelected={isSelected}
        onSelect={onSelect}
      />
      <div className="fact-cell">
        <span className="fact-label">{q.peopleLabel}</span>
        <div className="fact-value tabular-nums">
          {extracted.peopleCount !== null ? extracted.peopleCount : q.noneLabel}
        </div>
      </div>
      <div className="fact-cell">
        <span className="fact-label">{q.injuriesLabel}</span>
        <div className="fact-value">{injuriesText}</div>
      </div>
      <div className="fact-cell">
        <span className="fact-label">{q.resourcesLabel}</span>
        <div className="fact-value">{resourcesText}</div>
      </div>
    </div>
  );
}

/**
 * Renders the collapsible list of merged duplicate report sources.
 */
export function MergedSourcesSection({
  mergedSources,
  uiLang,
}: {
  mergedSources: IncidentRecord['mergedSources'];
  uiLang: UILanguage;
}) {
  const [showMergedSources, setShowMergedSources] = useState(false);
  const mergedListId = useId();
  if (mergedSources.length <= 1) return null;
  const q = UI_STRINGS[uiLang].queue;

  return (
    <div className="merged-sources-box">
      <button
        type="button"
        className="btn btn-sm"
        onClick={(e) => {
          e.stopPropagation();
          setShowMergedSources((prev) => !prev);
        }}
        aria-expanded={showMergedSources}
        aria-controls={mergedListId}
      >
        {showMergedSources ? (
          <ChevronUp size={15} aria-hidden="true" />
        ) : (
          <ChevronDown size={15} aria-hidden="true" />
        )}
        {q.mergedSourcesToggle} ({mergedSources.length})
      </button>
      {showMergedSources && (
        <ul id={mergedListId} className="merged-sources-list">
          {mergedSources.map((src) => (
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
  );
}

/**
 * Renders priority-sorted advisory dispatch team and resource suggestions.
 */
export function AdvisorySuggestionsSection({
  incidentId,
  suggestions,
  uiLang,
}: {
  incidentId: string;
  suggestions: IncidentRecord['suggestedPlan']['suggestions'];
  uiLang: UILanguage;
}) {
  const sorted = [...suggestions].sort((a, b) => a.priority - b.priority);
  if (sorted.length === 0) return null;
  const q = UI_STRINGS[uiLang].queue;

  return (
    <div className="advisory-box">
      <div className="advisory-header-row">
        <h3 className="advisory-title">{q.advisoryHeader}</h3>
        <span className="advisory-notice-badge">{q.advisoryBadge}</span>
      </div>
      <ul className="advisory-list">
        {sorted.map((item) => (
          <li
            key={`${incidentId}-plan-${item.priority}-${item.teamType}`}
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
  );
}

interface IncidentCardActionsProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isMutating: boolean;
  onEdit: () => void;
  onRunAction: (payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
}

/** Confirm / Edit / Reject button group (mutating actions). */
function VerifyButtonGroup(props: {
  q: (typeof UI_STRINGS)['en']['queue'];
  isMutating: boolean;
  notes: string | undefined;
  onRunAction: (payload: VerifyAction) => void;
  onEdit: () => void;
}) {
  return (
    <div className="card-verify-buttons">
      <button
        type="button"
        className="btn btn-sm btn-confirm"
        disabled={props.isMutating}
        onClick={() =>
          void props.onRunAction({
            action: 'confirm',
            operatorNotes: props.notes,
          })
        }
      >
        <Check size={15} aria-hidden="true" />
        {props.q.confirmBtn}
      </button>
      <button
        type="button"
        className="btn btn-sm"
        disabled={props.isMutating}
        onClick={props.onEdit}
      >
        <Edit3 size={15} aria-hidden="true" />
        {props.q.editBtn}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-reject"
        disabled={props.isMutating}
        onClick={() =>
          void props.onRunAction({
            action: 'reject',
            operatorNotes: props.notes,
          })
        }
      >
        <X size={15} aria-hidden="true" />
        {props.q.rejectBtn}
      </button>
    </div>
  );
}

/**
 * Renders Confirm, Edit, Reject, and Inspect Pipeline action buttons.
 */
export function IncidentCardActions({
  incident,
  uiLang,
  isMutating,
  onEdit,
  onRunAction,
  onInspectPipeline,
}: IncidentCardActionsProps) {
  const q = UI_STRINGS[uiLang].queue;
  const notes = incident.operatorNotes ?? undefined;

  return (
    <div className="card-actions-row" onClick={(e) => e.stopPropagation()}>
      <VerifyButtonGroup
        q={q}
        isMutating={isMutating}
        notes={notes}
        onRunAction={onRunAction}
        onEdit={onEdit}
      />
      <button
        type="button"
        className="btn btn-sm"
        onClick={(e) => onInspectPipeline(incident, e.currentTarget)}
      >
        <Eye size={15} aria-hidden="true" />
        {q.inspectPipelineBtn}
      </button>
    </div>
  );
}
