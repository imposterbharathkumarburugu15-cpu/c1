import {
  EVAL_DATASET,
  TrustMetricsReportSchema,
  verifyLocationName,
  type EvalTestCase,
  type IncidentRecord,
  type PerLanguageMetric,
  type TrustMetricsReport,
} from '../../shared/index.js';
import { IncidentStore } from './incidentStore.js';
import { triageMessage } from './triagePipeline.js';

interface CaseEvaluationResult {
  tc: EvalTestCase;
  record: IncidentRecord;
}

type EvaluatedLanguage = 'en' | 'hi' | 'bn' | 'mixed';
const LIVE_MODE_CONCURRENCY = 3;

function safeDivide(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, numerator / denominator));
}

function isPostAuditorHallucination(
  tc: EvalTestCase,
  record: IncidentRecord,
): boolean {
  const { extracted } = record;
  if (!tc.expectedLocationPresent && extracted.location !== null) {
    return true;
  }
  if (!extracted.locationVerified && extracted.coordinates !== null) {
    return true;
  }
  if (!tc.expectedPeoplePresent && extracted.peopleCount !== null) {
    return true;
  }
  if (
    !tc.expectedInjuriesPresent &&
    extracted.injuries !== null &&
    extracted.injuries.length > 0
  ) {
    return true;
  }
  return false;
}

function isLocationAccurate(tc: EvalTestCase, record: IncidentRecord): boolean {
  const hasLocation = record.extracted.location !== null;
  if (hasLocation !== tc.expectedLocationPresent) {
    return false;
  }
  if (tc.expectedCanonicalLocation !== null) {
    const extractedVerification = verifyLocationName(record.extracted.location);
    if (
      !extractedVerification.locationVerified ||
      extractedVerification.location === null
    ) {
      return false;
    }
    const expectedVerification = verifyLocationName(
      tc.expectedCanonicalLocation,
    );
    return (
      extractedVerification.location === tc.expectedCanonicalLocation ||
      (expectedVerification.canonicalKey !== null &&
        extractedVerification.canonicalKey ===
          expectedVerification.canonicalKey)
    );
  }
  return true;
}

function isCriticalOrHigh(
  urgency: IncidentRecord['extracted']['urgency'],
): boolean {
  return urgency === 'Critical' || urgency === 'High';
}

function computeFalseMergeCount(
  results: ReadonlyArray<CaseEvaluationResult>,
): number {
  const clusterMembers = new Map<string, CaseEvaluationResult[]>();
  const expectedGroupCounts = new Map<string, number>();

  for (const item of results) {
    const clusterList = clusterMembers.get(item.record.clusterId) ?? [];
    clusterList.push(item);
    clusterMembers.set(item.record.clusterId, clusterList);

    if (item.tc.clusterGroup !== null) {
      expectedGroupCounts.set(
        item.tc.clusterGroup,
        (expectedGroupCounts.get(item.tc.clusterGroup) ?? 0) + 1,
      );
    }
  }

  let falseMergeCount = 0;

  for (const { tc, record } of results) {
    const peers = clusterMembers.get(record.clusterId) ?? [];
    const expectedMaxGroupSize =
      tc.expectedLocationPresent &&
      !tc.expectedPrankOrSuspicious &&
      tc.clusterGroup !== null
        ? (expectedGroupCounts.get(tc.clusterGroup) ?? 1)
        : 1;

    // Rule 1: Unlocated reports must never merge
    if (
      !tc.expectedLocationPresent &&
      (record.mergedCount > 1 || peers.length > 1)
    ) {
      falseMergeCount += 1;
      continue;
    }

    // Rule 2: Exceeding expected cluster size indicates an unexpected merge
    if (
      record.mergedCount > expectedMaxGroupSize ||
      peers.length > expectedMaxGroupSize
    ) {
      falseMergeCount += 1;
      continue;
    }

    // Rule 3: Any two cases sharing a clusterId must belong to the same non-null valid clusterGroup
    const hasIncompatiblePeer = peers.some(
      (peer) =>
        peer.tc.id !== tc.id &&
        (!peer.tc.expectedLocationPresent ||
          peer.tc.expectedPrankOrSuspicious ||
          tc.expectedPrankOrSuspicious ||
          tc.clusterGroup === null ||
          peer.tc.clusterGroup !== tc.clusterGroup),
    );

    if (hasIncompatiblePeer) {
      falseMergeCount += 1;
    }
  }

  return falseMergeCount;
}

function computePerLanguageMetric(
  results: ReadonlyArray<CaseEvaluationResult>,
  language: EvaluatedLanguage,
): PerLanguageMetric {
  const bucket = results.filter(
    (item) => item.tc.expectedLanguage === language,
  );
  const total = bucket.length;

  let urgencyMatches = 0;
  let languageMatches = 0;
  let hallucinations = 0;

  for (const { tc, record } of bucket) {
    if (record.extracted.urgency === tc.expectedUrgency) {
      urgencyMatches += 1;
    }
    if (record.extracted.language === tc.expectedLanguage) {
      languageMatches += 1;
    }
    if (isPostAuditorHallucination(tc, record)) {
      hallucinations += 1;
    }
  }

  return {
    total,
    urgencyAccuracy: safeDivide(urgencyMatches, total),
    languageAccuracy: safeDivide(languageMatches, total),
    hallucinationRate: safeDivide(hallucinations, total),
  };
}

async function runEvaluationCases(
  cases: ReadonlyArray<EvalTestCase>,
  evalStore: IncidentStore,
  mode: 'deterministic' | 'live',
): Promise<CaseEvaluationResult[]> {
  if (mode === 'deterministic') {
    const results: CaseEvaluationResult[] = [];
    for (const tc of cases) {
      const record = await triageMessage(
        { id: tc.id, text: tc.text, source: 'bulk' },
        evalStore,
        { forceFallback: true },
      );
      results.push({ tc, record });
    }
    return results;
  }

  const resultsByIndex = new Array<CaseEvaluationResult>(cases.length);
  const remaining = cases.map((tc, index) => ({ tc, index }));

  while (remaining.length > 0) {
    const batch: Array<{ tc: EvalTestCase; index: number }> = [];
    const activeGroups = new Set<string>();

    for (
      let i = 0;
      i < remaining.length && batch.length < LIVE_MODE_CONCURRENCY;
    ) {
      const item = remaining[i];
      const group = item.tc.clusterGroup;
      if (group !== null && activeGroups.has(group)) {
        i += 1;
        continue;
      }
      if (group !== null) {
        activeGroups.add(group);
      }
      batch.push(item);
      remaining.splice(i, 1);
    }

    if (batch.length === 0 && remaining.length > 0) {
      batch.push(remaining.shift()!);
    }

    await Promise.all(
      batch.map(async ({ tc, index }) => {
        let record: IncidentRecord;
        try {
          record = await triageMessage(
            { id: tc.id, text: tc.text, source: 'bulk' },
            evalStore,
            { forceFallback: false },
          );
        } catch {
          record = await triageMessage(
            { id: tc.id, text: tc.text, source: 'bulk' },
            evalStore,
            { forceFallback: true },
          );
        }
        resultsByIndex[index] = { tc, record };
      }),
    );
  }

  return resultsByIndex;
}

export async function evaluateTrustMetrics(options?: {
  mode?: 'deterministic' | 'live';
}): Promise<TrustMetricsReport> {
  const mode = options?.mode ?? 'deterministic';
  const evalStore = new IncidentStore();
  const results = await runEvaluationCases(EVAL_DATASET, evalStore, mode);

  const totalCases = EVAL_DATASET.length;
  let hallucinatedCount = 0;
  let auditorInterceptions = 0;
  let urgencyMatches = 0;
  let languageMatches = 0;
  let locationPresenceMatches = 0;

  let chTp = 0;
  let chFp = 0;
  let chFn = 0;

  let nvTp = 0;
  let nvFp = 0;

  let prankTotal = 0;
  let prankDetected = 0;

  for (const { tc, record } of results) {
    if (isPostAuditorHallucination(tc, record)) {
      hallucinatedCount += 1;
    }

    if (
      record.audit.hallucinationDetected ||
      record.audit.correctionsApplied.length > 0
    ) {
      auditorInterceptions += 1;
    }

    if (record.extracted.urgency === tc.expectedUrgency) {
      urgencyMatches += 1;
    }

    if (record.extracted.language === tc.expectedLanguage) {
      languageMatches += 1;
    }

    if (isLocationAccurate(tc, record)) {
      locationPresenceMatches += 1;
    }

    const predCH = isCriticalOrHigh(record.extracted.urgency);
    const actualCH = isCriticalOrHigh(tc.expectedUrgency);
    if (predCH && actualCH) {
      chTp += 1;
    } else if (predCH && !actualCH) {
      chFp += 1;
    } else if (!predCH && actualCH) {
      chFn += 1;
    }

    if (record.needsVerification) {
      if (tc.expectedNeedsVerification) {
        nvTp += 1;
      } else {
        nvFp += 1;
      }
    }

    if (tc.expectedPrankOrSuspicious) {
      prankTotal += 1;
      if (
        record.securityFlags.prankSuspected ||
        record.securityFlags.promptInjectionDetected ||
        record.securityFlags.spamSuspected
      ) {
        prankDetected += 1;
      }
    }
  }

  const criticalHighPrecision = safeDivide(chTp, chTp + chFp);
  const criticalHighRecall = safeDivide(chTp, chTp + chFn);
  const criticalHighF1 = safeDivide(
    2 * criticalHighPrecision * criticalHighRecall,
    criticalHighPrecision + criticalHighRecall,
  );

  const falseMergeCount = computeFalseMergeCount(results);

  const report: TrustMetricsReport = {
    totalCases,
    hallucinationRate: safeDivide(hallucinatedCount, totalCases),
    hallucinatedCount,
    auditorInterceptions,
    urgencyAccuracy: safeDivide(urgencyMatches, totalCases),
    languageAccuracy: safeDivide(languageMatches, totalCases),
    locationPresenceAccuracy: safeDivide(locationPresenceMatches, totalCases),
    criticalHighPrecision,
    criticalHighRecall,
    criticalHighF1,
    needsVerificationPrecision: safeDivide(nvTp, nvTp + nvFp),
    falseMergeCount,
    falseMergeRate: safeDivide(falseMergeCount, totalCases),
    prankAndInjectionDetectionRate: safeDivide(prankDetected, prankTotal),
    perLanguage: {
      en: computePerLanguageMetric(results, 'en'),
      hi: computePerLanguageMetric(results, 'hi'),
      bn: computePerLanguageMetric(results, 'bn'),
      mixed: computePerLanguageMetric(results, 'mixed'),
    },
    mode,
    evaluatedAt: new Date().toISOString(),
  };

  return TrustMetricsReportSchema.parse(report);
}
