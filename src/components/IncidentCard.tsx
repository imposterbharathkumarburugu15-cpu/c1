import { useState } from 'react';
import type {
  IncidentRecord,
  UILanguage,
  VerifyAction,
} from '../../shared/schemas.js';
import { UI_STRINGS } from '../../shared/i18n.js';
import { IncidentEditForm } from './IncidentEditForm.js';
import {
  AdvisorySuggestionsSection,
  IncidentCardActions,
  IncidentCardHeader,
  IncidentFactsGrid,
  MergedSourcesSection,
  VerificationAlertBanner,
} from './IncidentCardSections.js';

interface IncidentCardProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onVerify: (id: string, payload: VerifyAction) => Promise<void>;
  onInspectPipeline: (incident: IncidentRecord, triggerEl: HTMLElement) => void;
}

function getCardClasses(incident: IncidentRecord, isSelected: boolean): string {
  return [
    'incident-card',
    `incident-card--${incident.extracted.urgency}`,
    isSelected ? 'incident-card--selected' : '',
    incident.verificationStatus === 'rejected' ? 'incident-card--rejected' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

function useIncidentCardState(
  incidentId: string,
  onVerify: IncidentCardProps['onVerify'],
) {
  const [isEditing, setIsEditing] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const openEditForm = () => {
    setActionError(null);
    setIsEditing(true);
  };

  const runAction = async (payload: VerifyAction) => {
    setIsMutating(true);
    setActionError(null);
    try {
      await onVerify(incidentId, payload);
      setIsEditing(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Verification update failed.',
      );
    } finally {
      setIsMutating(false);
    }
  };

  return {
    isEditing,
    isMutating,
    actionError,
    openEditForm,
    closeEditForm: () => setIsEditing(false),
    setActionError,
    runAction,
  };
}

function IncidentCardFooter({
  incident,
  uiLang,
  state,
  onInspectPipeline,
}: {
  incident: IncidentRecord;
  uiLang: UILanguage;
  state: ReturnType<typeof useIncidentCardState>;
  onInspectPipeline: IncidentCardProps['onInspectPipeline'];
}) {
  const q = UI_STRINGS[uiLang].queue;

  return (
    <>
      {incident.operatorNotes && !state.isEditing && (
        <div className="operator-note-display">
          <strong>{q.operatorNotesLabel}:</strong> {incident.operatorNotes}
        </div>
      )}
      {state.isEditing && (
        <IncidentEditForm
          incident={incident}
          uiLang={uiLang}
          isMutating={state.isMutating}
          onSave={state.runAction}
          onCancel={state.closeEditForm}
          onValidationError={state.setActionError}
        />
      )}
      {state.actionError && (
        <div className="status-message status-message--error" role="alert">
          {state.actionError}
        </div>
      )}
      <IncidentCardActions
        incident={incident}
        uiLang={uiLang}
        isMutating={state.isMutating}
        onEdit={state.openEditForm}
        onRunAction={state.runAction}
        onInspectPipeline={onInspectPipeline}
      />
    </>
  );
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
  const q = UI_STRINGS[uiLang].queue;
  const state = useIncidentCardState(incident.id, onVerify);

  return (
    <article
      className={getCardClasses(incident, isSelected)}
      id={`incident-${incident.id}`}
      onClick={() => onSelect(incident.id)}
    >
      <IncidentCardHeader incident={incident} uiLang={uiLang} />
      <VerificationAlertBanner incident={incident} uiLang={uiLang} />
      <p className="incident-message">{incident.maskedText}</p>
      <div className="incident-reason-box">
        <span className="incident-reason-label">{q.reasonLabel}:</span>
        <span>{incident.extracted.reason}</span>
      </div>
      <IncidentFactsGrid
        incident={incident}
        uiLang={uiLang}
        isSelected={isSelected}
        onSelect={onSelect}
      />
      <MergedSourcesSection
        mergedSources={incident.mergedSources}
        uiLang={uiLang}
      />
      <AdvisorySuggestionsSection
        incidentId={incident.id}
        suggestions={incident.suggestedPlan.suggestions}
        uiLang={uiLang}
      />
      <IncidentCardFooter
        incident={incident}
        uiLang={uiLang}
        state={state}
        onInspectPipeline={onInspectPipeline}
      />
    </article>
  );
}
