import {
  EVAL_DATASET,
  type EvalTestCase,
  type IncidentRecord,
  type TrustMetricsReport,
} from '../../shared/index.js';
import { IncidentStore } from './incidentStore.js';
import { triageMessage } from './triagePipeline.js';
import {
  buildTrustMetricsReport,
  collectMetrics,
  type CaseEvaluationResult,
} from './evaluatorMetrics.js';

interface IndexedEvalCase {
  tc: EvalTestCase;
  index: number;
}

const LIVE_MODE_CONCURRENCY = 3;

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

export async function evaluateTrustMetrics(options?: {
  mode?: 'deterministic' | 'live';
}): Promise<TrustMetricsReport> {
  const mode = options?.mode ?? 'deterministic';
  const evalStore = new IncidentStore();
  const results = await runEvaluationCases(EVAL_DATASET, evalStore, mode);
  const acc = collectMetrics(results);
  return buildTrustMetricsReport(results, acc, EVAL_DATASET.length, mode);
}
