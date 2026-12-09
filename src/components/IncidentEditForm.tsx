import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type {
  IncidentRecord,
  UILanguage,
  UrgencyLevel,
  VerifyAction,
} from '../../shared/schemas.js';
import { GAZETTEER_PLACES } from '../../shared/gazetteer.js';
import { UI_STRINGS } from '../../shared/i18n.js';

interface IncidentEditFormProps {
  incident: IncidentRecord;
  uiLang: UILanguage;
  isMutating: boolean;
  onSave: (payload: VerifyAction) => Promise<void>;
  onCancel: () => void;
  onValidationError: (message: string | null) => void;
}

const URGENCY_OPTIONS: ReadonlyArray<UrgencyLevel> = [
  'Critical',
  'High',
  'Medium',
  'Low',
];

/**
 * Inline operator verification edit form for correcting extracted incident fields.
 */
export function IncidentEditForm({
  incident,
  uiLang,
  isMutating,
  onSave,
  onCancel,
  onValidationError,
}: IncidentEditFormProps) {
  const strings = UI_STRINGS[uiLang];
  const q = strings.queue;
  const { extracted } = incident;

  const editLocInputRef = useRef<HTMLInputElement | null>(null);
  const [editLocation, setEditLocation] = useState(extracted.location ?? '');
  const [editPeople, setEditPeople] = useState(
    extracted.peopleCount !== null ? String(extracted.peopleCount) : '',
  );
  const [editUrgency, setEditUrgency] = useState<UrgencyLevel>(
    extracted.urgency,
  );
  const [editReason, setEditReason] = useState(extracted.reason);
  const [editNotes, setEditNotes] = useState(incident.operatorNotes ?? '');
  const [fieldErrors, setFieldErrors] = useState<{
    people?: string;
    reason?: string;
  }>({});

  useEffect(() => {
    editLocInputRef.current?.focus();
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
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
      onValidationError(nextErrors.people ?? nextErrors.reason ?? null);
      return;
    }

    setFieldErrors({});
    onValidationError(null);
    await onSave({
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

  return (
    <form
      className="edit-form-box"
      noValidate
      onSubmit={(e) => void handleSubmit(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="edit-form-grid">
        <div className="form-field">
          <label htmlFor={`edit-loc-${incident.id}`} className="form-label">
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
          <span id={`edit-loc-hint-${incident.id}`} className="sr-only">
            {q.editLocationLabel}
          </span>
          <datalist id={`gazetteer-list-${incident.id}`}>
            {GAZETTEER_PLACES.map((place) => (
              <option key={place.canonicalKey} value={place.name} />
            ))}
          </datalist>
        </div>

        <div className="form-field">
          <label htmlFor={`edit-people-${incident.id}`} className="form-label">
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
          <label htmlFor={`edit-urgency-${incident.id}`} className="form-label">
            {q.editUrgencyLabel}
          </label>
          <select
            id={`edit-urgency-${incident.id}`}
            className="form-control"
            value={editUrgency}
            onChange={(e) => setEditUrgency(e.target.value as UrgencyLevel)}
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
        <label htmlFor={`edit-reason-${incident.id}`} className="form-label">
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
            fieldErrors.reason ? `edit-reason-error-${incident.id}` : undefined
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
        <label htmlFor={`edit-notes-${incident.id}`} className="form-label">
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
        <button type="submit" className="btn btn-primary" disabled={isMutating}>
          <Check size={15} aria-hidden="true" />
          {q.saveEditBtn}
        </button>
        <button
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={isMutating}
        >
          {q.cancelEditBtn}
        </button>
      </div>
    </form>
  );
}
