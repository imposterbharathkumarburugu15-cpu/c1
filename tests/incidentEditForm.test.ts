import type {} from '../src/speech.d.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  buildEditPayload,
  IncidentEditForm,
} from '../src/components/IncidentEditForm.js';
import { IncidentStore } from '../server/services/incidentStore.js';
import { triageMessage } from '../server/services/triagePipeline.js';
import { UI_STRINGS, type IncidentRecord } from '../shared/index.js';

const q = UI_STRINGS.en.queue;

async function buildEditableIncident(): Promise<IncidentRecord> {
  const store = new IncidentStore();
  return triageMessage(
    {
      text: 'Water rising rapidly in Salt Lake Sector V, 8 people trapped on terrace, need rescue boat!',
      source: 'manual',
    },
    store,
    { forceFallback: true },
  );
}

function renderForm(incident: IncidentRecord, uiLang = 'en'): string {
  return renderToStaticMarkup(
    React.createElement(IncidentEditForm, {
      incident,
      uiLang,
      isMutating: false,
      onSave: async () => {},
      onCancel: () => {},
      onValidationError: () => {},
    }),
  );
}

describe('IncidentEditForm validation (buildEditPayload)', () => {
  it('builds a trimmed edit payload from valid inputs', () => {
    const { payload, errors } = buildEditPayload(
      '  Canning  ',
      '12',
      'High',
      '  Confirmed on call with local council  ',
      '  called back  ',
      q,
    );
    expect(errors).toEqual({});
    expect(payload).toEqual({
      action: 'edit',
      operatorNotes: 'called back',
      edits: {
        location: 'Canning',
        peopleCount: 12,
        urgency: 'High',
        reason: 'Confirmed on call with local council',
      },
    });
  });

  it('requires a reason and rejects out-of-range or non-numeric people counts', () => {
    const missingReason = buildEditPayload(
      'Canning',
      '5',
      'High',
      '   ',
      '',
      q,
    );
    expect(missingReason.payload).toBeUndefined();
    expect(missingReason.errors.reason).toBe(q.editReasonError);

    for (const badPeople of ['0', '-3', '20000', 'abc']) {
      const result = buildEditPayload(
        'Canning',
        badPeople,
        'High',
        'ok',
        '',
        q,
      );
      expect(result.payload, badPeople).toBeUndefined();
      expect(result.errors.people, badPeople).toBe(q.editPeopleError);
    }
  });

  it('treats blank location and blank notes as null/undefined, not errors', () => {
    const { payload, errors } = buildEditPayload('', '', 'Low', 'ok', '', q);
    expect(errors).toEqual({});
    expect(payload?.edits.location).toBeNull();
    expect(payload?.edits.peopleCount).toBeNull();
    expect(payload?.operatorNotes).toBeUndefined();
  });
});

describe('IncidentEditForm SSR & accessibility', () => {
  it('renders labeled, hint-linked fields with the gazetteer datalist and no inline styles', async () => {
    const incident = await buildEditableIncident();
    const html = renderForm(incident);

    expect(html).toContain('edit-form-box');
    expect(html).toContain(`>${q.editLocationLabel}</label>`);
    expect(html).toContain(`>${q.editPeopleLabel}</label>`);
    expect(html).toContain(`>${q.editUrgencyLabel}</label>`);
    expect(html).toContain(`>${q.editReasonLabel}</label>`);
    expect(html).toContain(`>${q.operatorNotesLabel}</label>`);
    expect(html).toContain('type="number"');
    expect(html).toContain('min="1"');
    expect(html).toContain('max="10000"');
    expect(html).toContain('list="gazetteer-list-');
    expect(html).toContain('aria-describedby');
    expect(html).toContain(`>${q.saveEditBtn}</button>`);
    expect(html).toContain(`>${q.cancelEditBtn}</button>`);
    // No validation errors are visible before an invalid submit.
    expect(html).not.toContain('role="alert"');
    expect(html).not.toMatch(/\sstyle="/i);
  });

  it('localizes urgency options across EN, HI, and BN', async () => {
    const incident = await buildEditableIncident();
    for (const lang of ['en', 'hi', 'bn'] as const) {
      const html = renderForm(incident, lang);
      for (const level of ['Critical', 'High', 'Medium', 'Low'] as const) {
        expect(html, `${lang}/${level}`).toContain(
          `>${UI_STRINGS[lang].urgency[level]}</option>`,
        );
      }
      expect(html).not.toMatch(/\sstyle="/i);
    }
  });
});
