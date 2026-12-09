import type {} from '../src/speech.d.ts';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import App from '../src/App.js';
import { IncidentMap } from '../src/components/IncidentMap.js';
import { PipelineDrawer } from '../src/components/PipelineDrawer.js';
import { SafetyBanner } from '../src/components/SafetyBanner.js';
import { evaluateTrustMetrics } from '../server/services/evaluator.js';
import { IncidentStore } from '../server/services/incidentStore.js';
import { triageMessage } from '../server/services/triagePipeline.js';
import {
  UI_STRINGS,
  type IncidentRecord,
  type UILanguage,
} from '../shared/index.js';

async function buildSampleIncidents(): Promise<{
  verified: IncidentRecord;
  missingLoc: IncidentRecord;
  unverifiedLandmark: IncidentRecord;
  rejectedVerified: IncidentRecord;
}> {
  const store = new IncidentStore();

  const verified = await triageMessage(
    {
      id: 'ui-verified-1',
      text: 'Water rising rapidly in Salt Lake Sector V, 8 people trapped on terrace, need rescue boat!',
      source: 'manual',
    },
    store,
    { forceFallback: true },
  );

  const missingLoc = await triageMessage(
    {
      id: 'ui-missing-2',
      text: 'Help! Water entering my house fast, 4 of us stuck inside.',
      source: 'manual',
    },
    store,
    { forceFallback: true },
  );

  const unverifiedLandmark = await triageMessage(
    {
      id: 'ui-unverified-3',
      text: 'Flooded near Victoria Memorial gate, 3 people stranded, need boat!',
      source: 'manual',
    },
    store,
    { forceFallback: true },
  );

  const rejectedRaw = await triageMessage(
    {
      id: 'ui-rejected-4',
      text: 'Water rising at Howrah Station, 2 people stuck!',
      source: 'manual',
    },
    store,
    { forceFallback: true },
  );
  const rejectedVerified =
    store.verifyIncident(rejectedRaw.id, { action: 'reject' }) ?? rejectedRaw;

  return { verified, missingLoc, unverifiedLandmark, rejectedVerified };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

describe('CrisisSense UI SSR & Accessibility', () => {
  it('renders App cleanly in Node across EN, HI, and BN with SafetyBanner disclaimer and zero inline styles', async () => {
    const { verified, missingLoc } = await buildSampleIncidents();
    const trustReport = await evaluateTrustMetrics({ mode: 'deterministic' });
    const langs: UILanguage[] = ['en', 'hi', 'bn'];

    for (const lang of langs) {
      const commandHtml = renderToStaticMarkup(
        React.createElement(App, {
          initialUiLang: lang,
          initialIncidents: [verified, missingLoc],
          initialTab: 'command',
          initialTrustReport: trustReport,
        }),
      );

      expect(commandHtml).toContain(
        escapeHtml(UI_STRINGS[lang].safetyBanner.title),
      );
      expect(commandHtml).toContain(
        escapeHtml(UI_STRINGS[lang].safetyBanner.body),
      );
      expect(commandHtml).toContain(
        escapeHtml(UI_STRINGS[lang].aria.skipToWorkspace),
      );
      expect(commandHtml).toContain('aria-live="polite"');
      expect(commandHtml).not.toMatch(/\sstyle="/i);

      const trustHtml = renderToStaticMarkup(
        React.createElement(App, {
          initialUiLang: lang,
          initialIncidents: [verified],
          initialTab: 'trust',
          initialTrustReport: trustReport,
        }),
      );

      expect(trustHtml).toContain(
        escapeHtml(UI_STRINGS[lang].trustPanel.title),
      );
      expect(trustHtml).not.toMatch(/\sstyle="/i);
    }
  });

  it('renders SafetyBanner disclaimer standalone', () => {
    const html = renderToStaticMarkup(
      React.createElement(SafetyBanner, { uiLang: 'en' }),
    );
    expect(html).toContain('Decision-Support Prototype Only');
    expect(html).toContain('Not an official emergency dispatch service');
    expect(html).not.toMatch(/\sstyle="/i);
  });

  it('IncidentMap plots ONLY non-rejected verified-location incidents and lists unlocated/unverified separately', async () => {
    const { verified, missingLoc, unverifiedLandmark, rejectedVerified } =
      await buildSampleIncidents();

    const html = renderToStaticMarkup(
      React.createElement(IncidentMap, {
        incidents: [verified, missingLoc, unverifiedLandmark, rejectedVerified],
        uiLang: 'en',
        selectedIncidentId: verified.id,
        onSelectIncident: () => {},
      }),
    );

    // Only 1 verified non-rejected pin should be plotted on SVG
    const pinMatches = html.match(/class="map-pin-group/g) ?? [];
    expect(pinMatches).toHaveLength(1);
    expect(html).toContain(
      `aria-label="${UI_STRINGS.en.map.pinAriaPrefix} Salt Lake Sector V`,
    );
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('role="button"');

    // Rejected verified incident (Howrah Station) must NOT be plotted
    expect(html).not.toContain(
      `${UI_STRINGS.en.map.pinAriaPrefix} Howrah Station`,
    );

    // Unlocated/unverified list must contain the 2 non-rejected unplotted incidents
    expect(html).toContain(`${UI_STRINGS.en.map.legendVerified} (1)`);
    expect(html).toContain(`${UI_STRINGS.en.map.legendUnplotted} (2)`);
    expect(html).toContain('Victoria Memorial');
    expect(html).toContain(UI_STRINGS.en.queue.locationMissing);
    expect(html).not.toMatch(/\sstyle="/i);
  });

  it('PipelineDrawer renders accessible dialog semantics without inline styles', async () => {
    const { verified } = await buildSampleIncidents();

    const html = renderToStaticMarkup(
      React.createElement(PipelineDrawer, {
        incident: verified,
        uiLang: 'en',
        returnFocusTo: null,
        onClose: () => {},
      }),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="pipeline-drawer-title"');
    expect(html).toContain('Extractor');
    expect(html).toContain('Auditor');
    expect(html).not.toMatch(/\sstyle="/i);
  });
});
