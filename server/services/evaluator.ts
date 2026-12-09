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

interface IndexedEvalCase {
  tc: EvalTestCase;
  index: number;
}

interface ClusterIndex {
  clusterMembers: Map<string, CaseEvaluationResult[]>;
  expectedGroupCounts: Map<string, number>;
}

interface MetricsAccumulator {
  hallucinatedCount: number;
  auditorInterceptions: number;
  urgencyMatches: number;
  languageMatches: number;
  locationPresenceMatches: number;
  chTp: number;
  chFp: number;
  chFn: number;
  nvTp: number;
  nvFp: number;
  prankTotal: number;
  prankDetected: number;
}

type EvaluatedLanguage = 'en' | 'hi' | 'bn' | 'mixed';
const LIVE_MODE_CONCURRENCY = 3;

/** Safely divides two numbers and clamps the ratio to [0, 1]. */
function safeDivide(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, numerator / denominator));
}

/** Checks whether extracted location or coordinate fields were hallucinated. */
function hasUnexpectedLocationData(
  tc: EvalTestCase,
  extracted: IncidentRecord['extracted'],
): boolean {
  return (
    (!tc.expectedLocationPresent && extracted.location !== null) ||
    (!extracted.locationVerified && extracted.coordinates !== null)
  );
}

/** Checks whether extracted injury details were hallucinated. */
function hasUnexpectedInjuries(
  tc: EvalTestCase,
  extracted: IncidentRecord['extracted'],
): boolean {
  return (
    !tc.expectedInjuriesPresent &&
    extracted.injuries !== null &&
    extracted.injuries.length > 0
  );
}

/** Determines whether a triaged record still contains post-auditor hallucinations. */
function isPostAuditorHallucination(
  tc: EvalTestCase,
  record: IncidentRecord,
): boolean {
  const { extracted } = record;
  if (hasUnexpectedLocationData(tc, extracted)) {
    return true;
  }
  if (!tc.expectedPeoplePresent && extracted.peopleCount !== null) {
    return true;
  }
  return hasUnexpectedInjuries(tc, extracted);
}

/** Checks whether an extracted location matches the expected canonical location. */
function matchesExpectedCanonicalLocation(
  extractedLocation: string | null,
  expectedCanonicalLocation: string,
): boolean {
  const extractedVerification = verifyLocationName(extractedLocation);
  if (
    !extractedVerification.locationVerified ||
    extractedVerification.location === null
  ) {
    return false;
  }
  if (extractedVerification.location === expectedCanonicalLocation) {
    return true;
  }
  const expectedVerification = verifyLocationName(expectedCanonicalLocation);
  return (
    expectedVerification.canonicalKey !== null &&
    extractedVerification.canonicalKey === expectedVerification.canonicalKey
  );
}

/** Evaluates whether location presence and canonical identity match expectations. */
function isLocationAccurate(tc: EvalTestCase, record: IncidentRecord): boolean {
  const hasLocation = record.extracted.location !== null;
  if (hasLocation !== tc.expectedLocationPresent) {
    return false;
  }
  if (tc.expectedCanonicalLocation === null) {
    return true;
  }
  return matchesExpectedCanonicalLocation(
    record.extracted.location,
    tc.expectedCanonicalLocation,
  );
}

/** Returns true when urgency is Critical or High. */
function isCriticalOrHigh(
  urgency: IncidentRecord['extracted']['urgency'],
): boolean {
  return urgency === 'Critical' || urgency === 'High';
}

/** Indexes evaluated cases by clusterId and counts expected clusterGroup sizes. */
function buildClusterIndex(
  results: ReadonlyArray<CaseEvaluationResult>,
): ClusterIndex {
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

  return { clusterMembers, expectedGroupCounts };
}

/** Computes the maximum allowed cluster size for a test case. */
function getExpectedMaxGroupSize(
  tc: EvalTestCase,
  expectedGroupCounts: ReadonlyMap<string, number>,
): number {
  if (
    !tc.expectedLocationPresent ||
    tc.expectedPrankOrSuspicious ||
    tc.clusterGroup === null
  ) {
    return 1;
  }
  return expectedGroupCounts.get(tc.clusterGroup) ?? 1;
}

/** Checks whether a cluster peer is incompatible with the target test case. */
function isIncompatibleClusterPeer(
  tc: EvalTestCase,
  peer: CaseEvaluationResult,
): boolean {
  if (peer.tc.id === tc.id) {
    return false;
  }
  if (!peer.tc.expectedLocationPresent || peer.tc.expectedPrankOrSuspicious) {
    return true;
  }
  return (
    tc.expectedPrankOrSuspicious ||
    tc.clusterGroup === null ||
    peer.tc.clusterGroup !== tc.clusterGroup
  );
}

/** Checks whether mergedCount or peer count exceeds the allowed cluster size. */
function exceedsGroupSize(
  record: IncidentRecord,
  peers: ReadonlyArray<CaseEvaluationResult>,
  maxSize: number,
): boolean {
  return record.mergedCount > maxSize || peers.length > maxSize;
}

/** Determines whether a single evaluated case exhibits a false merge. */
function isCaseFalseMerge(
  { tc, record }: CaseEvaluationResult,
  clusterMembers: ReadonlyMap<string, CaseEvaluationResult[]>,
  expectedGroupCounts: ReadonlyMap<string, number>,
): boolean {
  const peers = clusterMembers.get(record.clusterId) ?? [];
  if (!tc.expectedLocationPresent && exceedsGroupSize(record, peers, 1)) {
    return true;
  }
  const expectedMaxGroupSize = getExpectedMaxGroupSize(tc, expectedGroupCounts);
  if (exceedsGroupSize(record, peers, expectedMaxGroupSize)) {
    return true;
  }
  return peers.some((peer) => isIncompatibleClusterPeer(tc, peer));
}

/** Counts evaluated cases that were falsely merged into another incident cluster. */
function computeFalseMergeCount(
  results: ReadonlyArray<CaseEvaluationResult>,
): number {
  const { clusterMembers, expectedGroupCounts } = buildClusterIndex(results);
  let falseMergeCount = 0;

  for (const item of results) {
    if (isCaseFalseMerge(item, clusterMembers, expectedGroupCounts)) {
      falseMergeCount += 1;
    }
  }

  return falseMergeCount;
}

/** Computes urgency, language, and hallucination metrics for one language bucket. */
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

/** Runs all evaluation cases sequentially in deterministic fallback mode. */
async function runDeterministicCases(
  cases: ReadonlyArray<EvalTestCase>,
  evalStore: IncidentStore,
): Promise<CaseEvaluationResult[]> {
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

/** Attempts live triage for a case and falls back to deterministic mode on error. */
async function triageLiveWithFallback(
  tc: EvalTestCase,
  evalStore: IncidentStore,
): Promise<IncidentRecord> {
  try {
    return await triageMessage(
      { id: tc.id, text: tc.text, source: 'bulk' },
      evalStore,
      { forceFallback: false },
    );
  } catch {
    return triageMessage(
      { id: tc.id, text: tc.text, source: 'bulk' },
      evalStore,
      { forceFallback: true },
    );
  }
}

/** Moves an item into the current batch if its clusterGroup is not already active. */
function tryTakeForBatch(
  remaining: IndexedEvalCase[],
  index: number,
  activeGroups: Set<string>,
  batch: IndexedEvalCase[],
): boolean {
  const item = remaining[index];
  const group = item.tc.clusterGroup;
  if (group !== null && activeGroups.has(group)) {
    return false;
  }
  if (group !== null) {
    activeGroups.add(group);
  }
  batch.push(item);
  remaining.splice(index, 1);
  return true;
}

/** Selects up to LIVE_MODE_CONCURRENCY cases with distinct non-null clusterGroups. */
function selectLiveBatch(remaining: IndexedEvalCase[]): IndexedEvalCase[] {
  const batch: IndexedEvalCase[] = [];
  const activeGroups = new Set<string>();
  let i = 0;

  while (i < remaining.length && batch.length < LIVE_MODE_CONCURRENCY) {
    if (!tryTakeForBatch(remaining, i, activeGroups, batch)) {
      i += 1;
    }
  }

  if (batch.length === 0 && remaining.length > 0) {
    batch.push(remaining.shift()!);
  }
  return batch;
}

/** Runs evaluation cases in bounded concurrent batches for live mode. */
async function runLiveCases(
  cases: ReadonlyArray<EvalTestCase>,
  evalStore: IncidentStore,
): Promise<CaseEvaluationResult[]> {
  const resultsByIndex = new Array<CaseEvaluationResult>(cases.length);
  const remaining: IndexedEvalCase[] = cases.map((tc, index) => ({
    tc,
    index,
  }));

  while (remaining.length > 0) {
    const batch = selectLiveBatch(remaining);
    await Promise.all(
      batch.map(async ({ tc, index }) => {
        const record = await triageLiveWithFallback(tc, evalStore);
        resultsByIndex[index] = { tc, record };
      }),
    );
  }

  return resultsByIndex;
}

/** Executes the evaluation dataset in either deterministic or live mode. */
async function runEvaluationCases(
  cases: ReadonlyArray<EvalTestCase>,
  evalStore: IncidentStore,
  mode: 'deterministic' | 'live',
): Promise<CaseEvaluationResult[]> {
  if (mode === 'deterministic') {
    return runDeterministicCases(cases, evalStore);
  }
  return runLiveCases(cases, evalStore);
}

/** Creates a zero-initialized metrics accumulator. */
function createMetricsAccumulator(): MetricsAccumulator {
  return {
    hallucinatedCount: 0,
    auditorInterceptions: 0,
    urgencyMatches: 0,
    languageMatches: 0,
    locationPresenceMatches: 0,
    chTp: 0,
    chFp: 0,
    chFn: 0,
    nvTp: 0,
    nvFp: 0,
    prankTotal: 0,
    prankDetected: 0,
  };
}

/** Returns true if any prank, injection, or spam security flag is set. */
function hasSecurityFlag(record: IncidentRecord): boolean {
  const { securityFlags } = record;
  return (
    securityFlags.prankSuspected ||
    securityFlags.promptInjectionDetected ||
    securityFlags.spamSuspected
  );
}

/** Returns true if the auditor flagged a hallucination or applied corrections. */
function hasAuditorInterception(record: IncidentRecord): boolean {
  return (
    record.audit.hallucinationDetected ||
    record.audit.correctionsApplied.length > 0
  );
}

/** Updates Critical/High urgency confusion-matrix counts for one case. */
function updateCriticalHighCounts(
  acc: MetricsAccumulator,
  tc: EvalTestCase,
  record: IncidentRecord,
): void {
  const predCH = isCriticalOrHigh(record.extracted.urgency);
  const actualCH = isCriticalOrHigh(tc.expectedUrgency);
  if (predCH && actualCH) {
    acc.chTp += 1;
    return;
  }
  if (predCH) {
    acc.chFp += 1;
    return;
  }
  if (actualCH) {
    acc.chFn += 1;
  }
}

/** Updates verification precision and prank/injection detection counts for one case. */
function updateVerificationAndSecurityCounts(
  acc: MetricsAccumulator,
  tc: EvalTestCase,
  record: IncidentRecord,
): void {
  if (record.needsVerification) {
    if (tc.expectedNeedsVerification) {
      acc.nvTp += 1;
    } else {
      acc.nvFp += 1;
    }
  }
  if (tc.expectedPrankOrSuspicious) {
    acc.prankTotal += 1;
    if (hasSecurityFlag(record)) {
      acc.prankDetected += 1;
    }
  }
}

/** Accumulates all per-case evaluation counts into the metrics accumulator. */
function accumulateCaseMetrics(
  acc: MetricsAccumulator,
  { tc, record }: CaseEvaluationResult,
): void {
  if (isPostAuditorHallucination(tc, record)) {
    acc.hallucinatedCount += 1;
  }
  if (hasAuditorInterception(record)) {
    acc.auditorInterceptions += 1;
  }
  if (record.extracted.urgency === tc.expectedUrgency) {
    acc.urgencyMatches += 1;
  }
  if (record.extracted.language === tc.expectedLanguage) {
    acc.languageMatches += 1;
  }
  if (isLocationAccurate(tc, record)) {
    acc.locationPresenceMatches += 1;
  }
  updateCriticalHighCounts(acc, tc, record);
  updateVerificationAndSecurityCounts(acc, tc, record);
}

/** Aggregates evaluation counts across all evaluated test cases. */
function collectMetrics(
  results: ReadonlyArray<CaseEvaluationResult>,
): MetricsAccumulator {
  const acc = createMetricsAccumulator();
  for (const item of results) {
    accumulateCaseMetrics(acc, item);
  }
  return acc;
}

/** Computes precision, recall, and F1 for Critical/High urgency predictions. */
function computeCriticalHighMetrics(acc: MetricsAccumulator): {
  criticalHighPrecision: number;
  criticalHighRecall: number;
  criticalHighF1: number;
} {
  const criticalHighPrecision = safeDivide(acc.chTp, acc.chTp + acc.chFp);
  const criticalHighRecall = safeDivide(acc.chTp, acc.chTp + acc.chFn);
  const criticalHighF1 = safeDivide(
    2 * criticalHighPrecision * criticalHighRecall,
    criticalHighPrecision + criticalHighRecall,
  );
  return { criticalHighPrecision, criticalHighRecall, criticalHighF1 };
}

/** Builds per-language metric summaries across all evaluated language buckets. */
function buildPerLanguageReport(
  results: ReadonlyArray<CaseEvaluationResult>,
): TrustMetricsReport['perLanguage'] {
  return {
    en: computePerLanguageMetric(results, 'en'),
    hi: computePerLanguageMetric(results, 'hi'),
    bn: computePerLanguageMetric(results, 'bn'),
    mixed: computePerLanguageMetric(results, 'mixed'),
  };
}

/** Builds and schema-validates the final TrustMetricsReport. */
function buildTrustMetricsReport(
  results: ReadonlyArray<CaseEvaluationResult>,
  acc: MetricsAccumulator,
  totalCases: number,
  mode: 'deterministic' | 'live',
): TrustMetricsReport {
  const { criticalHighPrecision, criticalHighRecall, criticalHighF1 } =
    computeCriticalHighMetrics(acc);
  const falseMergeCount = computeFalseMergeCount(results);
  const locationPresenceAccuracy = safeDivide(
    acc.locationPresenceMatches,
    totalCases,
  );
  const prankAndInjectionDetectionRate = safeDivide(
    acc.prankDetected,
    acc.prankTotal,
  );

  return TrustMetricsReportSchema.parse({
    totalCases,
    hallucinationRate: safeDivide(acc.hallucinatedCount, totalCases),
    hallucinatedCount: acc.hallucinatedCount,
    auditorInterceptions: acc.auditorInterceptions,
    urgencyAccuracy: safeDivide(acc.urgencyMatches, totalCases),
    languageAccuracy: safeDivide(acc.languageMatches, totalCases),
    locationPresenceAccuracy,
    criticalHighPrecision,
    criticalHighRecall,
    criticalHighF1,
    needsVerificationPrecision: safeDivide(acc.nvTp, acc.nvTp + acc.nvFp),
    falseMergeCount,
    falseMergeRate: safeDivide(falseMergeCount, totalCases),
    prankAndInjectionDetectionRate,
    perLanguage: buildPerLanguageReport(results),
    mode,
    evaluatedAt: new Date().toISOString(),
  });
}

/** Runs the trust evaluation benchmark in an isolated store and returns the report. */
export async function evaluateTrustMetrics(options?: {
  mode?: 'deterministic' | 'live';
}): Promise<TrustMetricsReport> {
  const mode = options?.mode ?? 'deterministic';
  const evalStore = new IncidentStore();
  const results = await runEvaluationCases(EVAL_DATASET, evalStore, mode);
  const acc = collectMetrics(results);
  return buildTrustMetricsReport(results, acc, EVAL_DATASET.length, mode);
}
