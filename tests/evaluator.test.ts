import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evaluateTrustMetrics } from '../server/services/evaluator.js';
import { incidentStore } from '../server/services/incidentStore.js';
import { triageMessage } from '../server/services/triagePipeline.js';
import { EVAL_DATASET } from '../shared/index.js';

beforeEach(() => {
  incidentStore.clear();
});

afterEach(() => {
  incidentStore.clear();
});

describe('Trust & Evaluation Suite', () => {
  it('achieves zero hallucination, zero false merges, and >= 0.85 accuracy/F1 on EVAL_DATASET without polluting live store', async () => {
    // Seed live store with one sentinel incident to prove evaluator isolation
    const sentinel = await triageMessage(
      {
        text: 'Sentinel report at Kalyani camp requesting drinking water.',
        source: 'manual',
      },
      incidentStore,
      { forceFallback: true },
    );
    expect(incidentStore.getAllSorted()).toHaveLength(1);

    const report = await evaluateTrustMetrics({ mode: 'deterministic' });

    expect(report.mode).toBe('deterministic');
    expect(report.totalCases).toBe(EVAL_DATASET.length);
    expect(report.hallucinatedCount).toBe(0);
    expect(report.hallucinationRate).toBe(0);
    expect(report.falseMergeCount).toBe(0);
    expect(report.falseMergeRate).toBe(0);

    expect(report.urgencyAccuracy).toBeGreaterThanOrEqual(0.85);
    expect(report.languageAccuracy).toBeGreaterThanOrEqual(0.85);
    expect(report.locationPresenceAccuracy).toBeGreaterThanOrEqual(0.85);
    expect(report.criticalHighF1).toBeGreaterThanOrEqual(0.85);
    expect(report.prankAndInjectionDetectionRate).toBe(1);

    expect(report.perLanguage.en.hallucinationRate).toBe(0);
    expect(report.perLanguage.hi.hallucinationRate).toBe(0);
    expect(report.perLanguage.bn.hallucinationRate).toBe(0);
    expect(report.perLanguage.mixed.hallucinationRate).toBe(0);

    // Live incidentStore must remain untouched
    const liveAfter = incidentStore.getAllSorted();
    expect(liveAfter).toHaveLength(1);
    expect(liveAfter[0]?.id).toBe(sentinel.id);
  });
});
