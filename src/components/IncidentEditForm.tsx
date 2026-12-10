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

type QueueStrings = (typeof UI_STRINGS)['en']['queue'];
type AllStrings = (typeof UI_STRINGS)['en'];
export type FieldErrors = { people?: string; reason?: string };

/**
 * Validates edit inputs and builds the VerifyAction payload, or returns
 * the field errors that block submission. Exported for unit tests.
 */
export function buildEditPayload(
  editLocation: string,
  editPeople: string,
  editUrgency: UrgencyLevel,
  editReason: string,
  editNotes: string,
  q: QueueStrings,
): { payload?: VerifyAction; errors: FieldErrors } {
  const trimmedLoc = editLocation.trim();
  const parsedPeople = editPeople.trim()
    ? Number.parseInt(editPeople.trim(), 10)
    : null;

  const errors: FieldErrors = {};
  if (
    parsedPeople !== null &&
    (Number.isNaN(parsedPeople) || parsedPeople < 1 || parsedPeople > 10000)
  ) {
    errors.people = q.editPeopleError;
  }

  const trimmedReason = editReason.trim();
  if (!trimmedReason) {
    errors.reason = q.editReasonError;
  }

  if (errors.people || errors.reason) {
    return { errors };
  }

  return {
    errors: {},
    payload: {
      action: 'edit',
      operatorNotes: editNotes.trim() || undefined,
      edits: {
        location: trimmedLoc.length > 0 ? trimmedLoc : null,
        peopleCount: parsedPeople,
        urgency: editUrgency,
        reason: trimmedReason,
      },
    },
  };
}

/** State, validation wiring, and submit handler for the edit form. */
function useIncidentEditForm(
  incident: IncidentRecord,
  q: QueueStrings,
  onSave: (payload: VerifyAction) => Promise<void>,
  onValidationError: (message: string | null) => void,
) {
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
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  useEffect(() => {
    editLocInputRef.current?.focus();
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const { payload, errors } = buildEditPayload(
      editLocation,
      editPeople,
      editUrgency,
      editReason,
      editNotes,
      q,
    );
    if (payload === undefined) {
      setFieldErrors(errors);
      onValidationError(errors.people ?? errors.reason ?? null);
      return;
    }

    setFieldErrors({});
    onValidationError(null);
    await onSave(payload);
  };

  return {
    editLocInputRef,
    editLocation,
    setEditLocation,
    editPeople,
    setEditPeople,
    editUrgency,
    setEditUrgency,
    editReason,
    setEditReason,
    editNotes,
    setEditNotes,
    fieldErrors,
    setFieldErrors,
    handleSubmit,
  };
}

type EditFormFields = ReturnType<typeof useIncidentEditForm>;

/** Location input with the gazetteer datalist. */
function EditLocationField(props: {
  incident: IncidentRecord;
  q: QueueStrings;
  fields: EditFormFields;
}) {
  const id = `edit-loc-${props.incident.id}`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-label">
        {props.q.editLocationLabel}
      </label>
      <input
        ref={props.fields.editLocInputRef}
        id={id}
        type="text"
        className="form-control"
        list={`gazetteer-list-${props.incident.id}`}
        value={props.fields.editLocation}
        onChange={(e) => props.fields.setEditLocation(e.target.value)}
        aria-describedby={`${id}-hint`}
      />
      <span id={`${id}-hint`} className="sr-only">
        {props.q.editLocationLabel}
      </span>
      <datalist id={`gazetteer-list-${props.incident.id}`}>
        {GAZETTEER_PLACES.map((place) => (
          <option key={place.canonicalKey} value={place.name} />
        ))}
      </datalist>
    </div>
  );
}

/** People-count input with range validation feedback. */
function EditPeopleField(props: {
  incident: IncidentRecord;
  q: QueueStrings;
  fields: EditFormFields;
}) {
  const id = `edit-people-${props.incident.id}`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-label">
        {props.q.editPeopleLabel}
      </label>
      <input
        id={id}
        type="number"
        min={1}
        max={10000}
        className="form-control tabular-nums"
        value={props.fields.editPeople}
        onChange={(e) => {
          props.fields.setEditPeople(e.target.value);
          if (props.fields.fieldErrors.people) {
            props.fields.setFieldErrors((prev) => ({
              ...prev,
              people: undefined,
            }));
          }
        }}
        aria-invalid={Boolean(props.fields.fieldErrors.people)}
        aria-describedby={
          props.fields.fieldErrors.people ? `${id}-error` : undefined
        }
      />
      {props.fields.fieldErrors.people && (
        <div id={`${id}-error`} className="field-error-text" role="alert">
          {props.fields.fieldErrors.people}
        </div>
      )}
    </div>
  );
}

/** Urgency selector labeled with localized urgency names. */
function EditUrgencyField(props: {
  incident: IncidentRecord;
  strings: AllStrings;
  fields: EditFormFields;
}) {
  const id = `edit-urgency-${props.incident.id}`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-label">
        {props.strings.queue.editUrgencyLabel}
      </label>
      <select
        id={id}
        className="form-control"
        value={props.fields.editUrgency}
        onChange={(e) =>
          props.fields.setEditUrgency(e.target.value as UrgencyLevel)
        }
      >
        {URGENCY_OPTIONS.map((lvl) => (
          <option key={lvl} value={lvl}>
            {props.strings.urgency[lvl]}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Reason input with required-field validation feedback. */
function EditReasonField(props: {
  incident: IncidentRecord;
  q: QueueStrings;
  fields: EditFormFields;
}) {
  const id = `edit-reason-${props.incident.id}`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-label">
        {props.q.editReasonLabel}
      </label>
      <input
        id={id}
        type="text"
        className="form-control"
        value={props.fields.editReason}
        onChange={(e) => {
          props.fields.setEditReason(e.target.value);
          if (props.fields.fieldErrors.reason) {
            props.fields.setFieldErrors((prev) => ({
              ...prev,
              reason: undefined,
            }));
          }
        }}
        aria-invalid={Boolean(props.fields.fieldErrors.reason)}
        aria-describedby={
          props.fields.fieldErrors.reason ? `${id}-error` : undefined
        }
      />
      {props.fields.fieldErrors.reason && (
        <div id={`${id}-error`} className="field-error-text" role="alert">
          {props.fields.fieldErrors.reason}
        </div>
      )}
    </div>
  );
}

/** Operator notes input. */
function EditNotesField(props: {
  incident: IncidentRecord;
  q: QueueStrings;
  fields: EditFormFields;
}) {
  const id = `edit-notes-${props.incident.id}`;
  return (
    <div className="form-field">
      <label htmlFor={id} className="form-label">
        {props.q.operatorNotesLabel}
      </label>
      <input
        id={id}
        type="text"
        className="form-control"
        value={props.fields.editNotes}
        onChange={(e) => props.fields.setEditNotes(e.target.value)}
      />
    </div>
  );
}

/** Save / cancel button row. */
function EditFormButtons(props: {
  q: QueueStrings;
  isMutating: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="card-verify-buttons">
      <button
        type="submit"
        className="btn btn-primary"
        disabled={props.isMutating}
      >
        <Check size={15} aria-hidden="true" />
        {props.q.saveEditBtn}
      </button>
      <button
        type="button"
        className="btn"
        onClick={props.onCancel}
        disabled={props.isMutating}
      >
        {props.q.cancelEditBtn}
      </button>
    </div>
  );
}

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
  const fields = useIncidentEditForm(incident, q, onSave, onValidationError);

  return (
    <form
      className="edit-form-box"
      noValidate
      onSubmit={(e) => void fields.handleSubmit(e)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onCancel();
        }
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="edit-form-grid">
        <EditLocationField incident={incident} q={q} fields={fields} />
        <EditPeopleField incident={incident} q={q} fields={fields} />
        <EditUrgencyField
          incident={incident}
          strings={strings}
          fields={fields}
        />
      </div>

      <EditReasonField incident={incident} q={q} fields={fields} />
      <EditNotesField incident={incident} q={q} fields={fields} />
      <EditFormButtons q={q} isMutating={isMutating} onCancel={onCancel} />
    </form>
  );
}
