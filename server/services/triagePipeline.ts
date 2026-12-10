import { randomUUID } from 'node:crypto';
import {
  maskPII,
  sanitizeCitizenText,
  verifyLocationName,
  type AuditResult,
  type ExtractedIncidentFields,
  type IncidentRecord,
  type PipelineStageTrace,
  type ResourceSuggestion,
  type SecurityFlags,
  type TriageMessageInput,
} from '../../shared/index.js';
import { PROMPT_VERSIONS } from '../prompts/registry.js';
import { extractWithFallback } from './fallbackPipeline.js';
import { extractWithGemini, isGeminiConfigured } from './geminiClient.js';
import {
  computePriorityScore,
  incidentStore,
  type IncidentStore,
} from './incidentStore.js';
import {
  auditExtraction,
  collectVerificationReasons,
} from './pipelineAuditor.js';
import {
  buildResourceSuggestions,
  classifyHazardCategory,
} from './pipelinePlanner.js';

export { computePriorityScore } from './incidentStore.js';

export interface TriageOptions {
  forceFallback?: boolean;
  /**
   * Internal-only: allows the night-shift simulator to keep stable event
   * IDs and scripted timestamps. Never set this from HTTP request handlers
   * that pass client-controlled payloads — with this flag unset, any
   * client-supplied `id` or `timestamp` is ignored and the server always
   * generates fresh values, so a public caller cannot overwrite or replay
   * an existing incident record by echoing a known ID.
   */
  trustedSimulateIdentity?: boolean;
}

const BATCH_CONCURRENCY = 4;

const ADVISORY_NOTICE =
  'Advisory Only — Operator Approval Required Before Dispatch. CrisisSense never auto-dispatches emergency units.';

interface PreparedDraft {
  record: IncidentRecord;
  canonicalKey: string | null;
  hazardCategory: string;
}

type GeminiSuccessData = Extract<
  Awaited<ReturnType<typeof extractWithGemini>>,
  { ok: true }
>['data'];

/**
 * Normalizes a successful Gemini extraction payload and updates prank/injection flags if needed.
 */
function mapGeminiExtraction(
  data: GeminiSuccessData,
  securityFlags: SecurityFlags,
): {
  rawExtracted: ExtractedIncidentFields;
  initialCanonicalKey: string | null;
  securityFlags: SecurityFlags;
} {
  const verifiedLoc = verifyLocationName(data.location);
  // Preserve non-empty raw location if verifyLocationName rejected it as vague so Auditor records the interception.
  const candidateLocation =
    verifiedLoc.location ??
    (data.location && data.location.trim() ? data.location.trim() : null);

  const updatedSecurity = data.prankOrInjectionSuspected
    ? {
        ...securityFlags,
        prankSuspected: true,
        reasons: [
          ...securityFlags.reasons,
          'Extractor flagged suspected prank/injection',
        ],
      }
    : securityFlags;

  return {
    initialCanonicalKey: verifiedLoc.canonicalKey,
    securityFlags: updatedSecurity,
    rawExtracted: {
      language: data.language,
      location: candidateLocation,
      locationVerified: verifiedLoc.locationVerified,
      coordinates: verifiedLoc.coordinates,
      peopleCount: data.peopleCount,
      injuries: data.injuries,
      resourcesNeeded: data.resourcesNeeded,
      urgency: data.urgency,
      confidence: data.confidence,
      reason: data.reason,
    },
  };
}

type GeminiAttempt =
  | {
      ok: true;
      rawExtracted: ExtractedIncidentFields;
      initialCanonicalKey: string | null;
      securityFlags: SecurityFlags;
    }
  | { ok: false; reason: string };

/**
 * Attempts a Gemini extraction; returns the failure reason so the caller
 * records an honest fallback warning in the trace.
 */
async function attemptGeminiExtraction(
  maskedText: string,
  securityFlags: SecurityFlags,
): Promise<GeminiAttempt> {
  const geminiRes = await extractWithGemini(maskedText);
  if (!geminiRes.ok) {
    return { ok: false, reason: geminiRes.reason };
  }
  const mapped = mapGeminiExtraction(geminiRes.data, securityFlags);
  return {
    ok: true,
    rawExtracted: mapped.rawExtracted,
    initialCanonicalKey: mapped.initialCanonicalKey,
    securityFlags: mapped.securityFlags,
  };
}

/** Runs the deterministic fallback extractor and adapts its result shape. */
function runFallbackExtraction(
  maskedText: string,
  securityFlags: SecurityFlags,
): {
  rawExtracted: ExtractedIncidentFields;
  initialCanonicalKey: string | null;
  securityFlags: SecurityFlags;
} {
  const fb = extractWithFallback(maskedText, securityFlags);
  return {
    rawExtracted: fb.extracted,
    initialCanonicalKey: fb.canonicalKey,
    securityFlags,
  };
}

/** Builds the extractor trace row with the honest pipeline mode and warnings. */
function buildExtractorTrace(
  pipelineMode: 'gemini' | 'fallback',
  rawExtracted: ExtractedIncidentFields,
  warnings: string[],
  startedAt: number,
): PipelineStageTrace {
  return {
    agent: 'Extractor',
    step: 1,
    promptVersion: PROMPT_VERSIONS.Extractor,
    mode: pipelineMode,
    durationMs: Math.max(1, Date.now() - startedAt),
    summary: `Extracted language=${rawExtracted.language}, urgency=${rawExtracted.urgency}, location=${rawExtracted.location ?? 'null'}`,
    warnings,
  };
}

/**
 * Runs the Extractor stage using Gemini when configured and safe, or deterministic fallback otherwise.
 */
async function runExtractorStage(
  maskedText: string,
  initialSecurity: SecurityFlags,
  options: TriageOptions,
): Promise<{
  rawExtracted: ExtractedIncidentFields;
  initialCanonicalKey: string | null;
  pipelineMode: 'gemini' | 'fallback';
  securityFlags: SecurityFlags;
  extractorTrace: PipelineStageTrace;
}> {
  const extractorStart = Date.now();
  let pipelineMode: 'gemini' | 'fallback' = 'fallback';
  const extractorWarnings: string[] = [];
  let extraction: {
    rawExtracted: ExtractedIncidentFields;
    initialCanonicalKey: string | null;
    securityFlags: SecurityFlags;
  };

  if (initialSecurity.promptInjectionDetected) {
    extractorWarnings.push('Prompt injection detected — Gemini bypassed');
    extraction = runFallbackExtraction(maskedText, initialSecurity);
  } else if (!options.forceFallback && isGeminiConfigured()) {
    const gemini = await attemptGeminiExtraction(maskedText, initialSecurity);
    if (gemini.ok) {
      pipelineMode = 'gemini';
      extraction = gemini;
    } else {
      extractorWarnings.push(`Gemini fallback activated: ${gemini.reason}`);
      extraction = runFallbackExtraction(maskedText, initialSecurity);
    }
  } else {
    extraction = runFallbackExtraction(maskedText, initialSecurity);
  }

  return {
    rawExtracted: extraction.rawExtracted,
    initialCanonicalKey: extraction.initialCanonicalKey,
    pipelineMode,
    securityFlags: extraction.securityFlags,
    extractorTrace: buildExtractorTrace(
      pipelineMode,
      extraction.rawExtracted,
      extractorWarnings,
      extractorStart,
    ),
  };
}

/**
 * Runs the Prioritizer stage, downgrading flagged reports and computing priority score.
 */
function runPrioritizerStage(
  audited: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): { priorityScore: number; prioritizerTrace: PipelineStageTrace } {
  const prioritizerStart = Date.now();
  const prioritizerWarnings: string[] = [];

  if (
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected ||
    securityFlags.spamSuspected
  ) {
    audited.urgency = 'Low';
    prioritizerWarnings.push('Security/prank flag forced urgency to Low');
  }

  const priorityScore = computePriorityScore(audited, securityFlags);
  return {
    priorityScore,
    prioritizerTrace: {
      agent: 'Prioritizer',
      step: 3,
      promptVersion: PROMPT_VERSIONS.Prioritizer,
      mode: 'deterministic',
      durationMs: Math.max(1, Date.now() - prioritizerStart),
      summary: `Assigned urgency=${audited.urgency}, priorityScore=${priorityScore}`,
      warnings: prioritizerWarnings,
    },
  };
}

/**
 * Runs the Planner stage to generate advisory resource suggestions and its trace.
 */
function runPlannerStage(
  maskedText: string,
  audited: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): { suggestions: ResourceSuggestion[]; plannerTrace: PipelineStageTrace } {
  const plannerStart = Date.now();
  const suggestions = buildResourceSuggestions(
    maskedText,
    audited,
    securityFlags,
  );
  return {
    suggestions,
    plannerTrace: {
      agent: 'Planner',
      step: 4,
      promptVersion: PROMPT_VERSIONS.Planner,
      mode: 'deterministic',
      durationMs: Math.max(1, Date.now() - plannerStart),
      summary: `Generated ${suggestions.length} advisory suggestion(s); operator approval required`,
      warnings: [],
    },
  };
}

/**
 * Runs the Deduper stage to classify hazard category and record merge eligibility trace.
 */
function runDeduperStage(
  maskedText: string,
  audited: ExtractedIncidentFields,
  canonicalKey: string | null,
): { hazardCategory: string; deduperTrace: PipelineStageTrace } {
  const deduperStart = Date.now();
  const hazardCategory = classifyHazardCategory(maskedText, audited);
  const deduperWarnings: string[] = [];
  if (audited.location === null || !audited.locationVerified) {
    deduperWarnings.push('Merge skipped: verified location evidence required');
  }

  return {
    hazardCategory,
    deduperTrace: {
      agent: 'Deduper',
      step: 5,
      promptVersion: PROMPT_VERSIONS.Deduper,
      mode: 'deterministic',
      durationMs: Math.max(1, Date.now() - deduperStart),
      summary:
        audited.location && audited.locationVerified
          ? `Checked cluster for ${canonicalKey} (${hazardCategory})`
          : 'Merge skipped: verified location evidence required',
      warnings: deduperWarnings,
    },
  };
}

/** Parameters for assembling the final IncidentRecord from stage outputs. */
interface IncidentRecordParams {
  reportId: string;
  now: string;
  maskedText: string;
  piiMetadata: IncidentRecord['piiMetadata'];
  securityFlags: SecurityFlags;
  audited: ExtractedIncidentFields;
  priorityScore: number;
  needsVerification: boolean;
  verificationReasons: string[];
  canonicalKey: string | null;
  hazardCategory: string;
  suggestions: ResourceSuggestion[];
  pipelineTrace: PipelineStageTrace[];
  audit: AuditResult;
  pipelineMode: 'gemini' | 'fallback';
}

/** Builds the cluster ID, falling back to a per-report cluster for unverified locations. */
function buildClusterId(
  canonicalKey: string | null,
  hazardCategory: string,
  reportId: string,
): string {
  return canonicalKey
    ? `cluster-${canonicalKey}-${hazardCategory}`
    : `cluster-${reportId}`;
}

/** Wraps advisory suggestions with the mandatory operator-approval notice. */
function buildSuggestedPlan(
  suggestions: ResourceSuggestion[],
): IncidentRecord['suggestedPlan'] {
  return { advisoryNotice: ADVISORY_NOTICE, suggestions };
}

/**
 * Assembles the final IncidentRecord from all pipeline stage outputs.
 */
function buildIncidentRecord(params: IncidentRecordParams): IncidentRecord {
  return {
    id: params.reportId,
    createdAt: params.now,
    updatedAt: params.now,
    maskedText: params.maskedText,
    piiMetadata: params.piiMetadata,
    securityFlags: params.securityFlags,
    extracted: params.audited,
    priorityScore: params.priorityScore,
    needsVerification: params.needsVerification,
    verificationReasons: params.verificationReasons,
    verificationStatus: 'pending',
    operatorNotes: null,
    clusterId: buildClusterId(
      params.canonicalKey,
      params.hazardCategory,
      params.reportId,
    ),
    mergedCount: 1,
    mergedSources: [
      {
        reportId: params.reportId,
        maskedText: params.maskedText,
        receivedAt: params.now,
        language: params.audited.language,
      },
    ],
    suggestedPlan: buildSuggestedPlan(params.suggestions),
    pipelineTrace: params.pipelineTrace,
    audit: params.audit,
    pipelineMode: params.pipelineMode,
  };
}

/**
 * Resolves the record identity, honoring scripted IDs and timestamps only
 * for the trusted server-side simulator.
 */
function resolveReportIdentity(
  input: TriageMessageInput,
  options: TriageOptions,
): { reportId: string; now: string } {
  const isTrustedSimulate =
    options.trustedSimulateIdentity === true && input.source === 'simulate';
  const now =
    isTrustedSimulate && input.timestamp
      ? input.timestamp
      : new Date().toISOString();
  const reportId =
    isTrustedSimulate && input.id
      ? input.id
      : `inc-${randomUUID().slice(0, 8)}`;
  return { reportId, now };
}

/**
 * Runs the Auditor stage immediately after extraction so fabricated fields
 * never reach Prioritizer, Planner, or Deduper.
 */
function runAuditorStage(
  maskedText: string,
  rawExtracted: ExtractedIncidentFields,
  initialCanonicalKey: string | null,
): {
  audited: ExtractedIncidentFields;
  canonicalKey: string | null;
  audit: AuditResult;
  auditorTrace: PipelineStageTrace;
} {
  const auditorStart = Date.now();
  const { audited, canonicalKey, audit } = auditExtraction(
    maskedText,
    rawExtracted,
    initialCanonicalKey,
  );
  const auditorTrace: PipelineStageTrace = {
    agent: 'Auditor',
    step: 2,
    promptVersion: PROMPT_VERSIONS.Auditor,
    mode: 'deterministic',
    durationMs: Math.max(1, Date.now() - auditorStart),
    summary: audit.auditNotes,
    warnings: audit.correctionsApplied,
  };
  return { audited, canonicalKey, audit, auditorTrace };
}

/** Result bundle of the deterministic downstream stages. */
interface DownstreamStages {
  priorityScore: number;
  needsVerification: boolean;
  verificationReasons: string[];
  suggestions: ResourceSuggestion[];
  hazardCategory: string;
  prioritizerTrace: PipelineStageTrace;
  plannerTrace: PipelineStageTrace;
  deduperTrace: PipelineStageTrace;
}

/** Runs Prioritizer, verification classification, Planner, and Deduper. */
function runDownstreamStages(params: {
  maskedText: string;
  audited: ExtractedIncidentFields;
  securityFlags: SecurityFlags;
  canonicalKey: string | null;
  audit: AuditResult;
}): DownstreamStages {
  const { priorityScore, prioritizerTrace } = runPrioritizerStage(
    params.audited,
    params.securityFlags,
  );
  const { needsVerification, verificationReasons } = collectVerificationReasons(
    params.securityFlags,
    params.audited,
    params.audit,
  );
  const { suggestions, plannerTrace } = runPlannerStage(
    params.maskedText,
    params.audited,
    params.securityFlags,
  );
  const { hazardCategory, deduperTrace } = runDeduperStage(
    params.maskedText,
    params.audited,
    params.canonicalKey,
  );
  return {
    priorityScore,
    needsVerification,
    verificationReasons,
    suggestions,
    hazardCategory,
    prioritizerTrace,
    plannerTrace,
    deduperTrace,
  };
}

/**
 * Runs the extractor and auditor stages together, returning everything
 * the deterministic downstream stages and record assembly need.
 */
async function runExtractionAndAudit(
  maskedText: string,
  initialSecurity: SecurityFlags,
  options: TriageOptions,
): Promise<{
  pipelineMode: 'gemini' | 'fallback';
  securityFlags: SecurityFlags;
  audited: ExtractedIncidentFields;
  canonicalKey: string | null;
  audit: AuditResult;
  extractorTrace: PipelineStageTrace;
  auditorTrace: PipelineStageTrace;
}> {
  const {
    rawExtracted,
    initialCanonicalKey,
    pipelineMode,
    securityFlags,
    extractorTrace,
  } = await runExtractorStage(maskedText, initialSecurity, options);

  const { audited, canonicalKey, audit, auditorTrace } = runAuditorStage(
    maskedText,
    rawExtracted,
    initialCanonicalKey,
  );
  return {
    pipelineMode,
    securityFlags,
    audited,
    canonicalKey,
    audit,
    extractorTrace,
    auditorTrace,
  };
}

/**
 * Executes the full triage pipeline for a single citizen message without mutating the store.
 */
async function prepareTriagedDraft(
  input: TriageMessageInput,
  options: TriageOptions = {},
): Promise<PreparedDraft> {
  const { reportId, now } = resolveReportIdentity(input, options);
  const { sanitizedText, securityFlags: initialSecurity } = sanitizeCitizenText(
    input.text,
  );
  const { maskedText, metadata: piiMetadata } = maskPII(sanitizedText);

  const stages = await runExtractionAndAudit(
    maskedText,
    initialSecurity,
    options,
  );
  const downstream = runDownstreamStages({
    maskedText,
    audited: stages.audited,
    securityFlags: stages.securityFlags,
    canonicalKey: stages.canonicalKey,
    audit: stages.audit,
  });

  const record = buildIncidentRecord({
    reportId,
    now,
    maskedText,
    piiMetadata,
    securityFlags: stages.securityFlags,
    audited: stages.audited,
    priorityScore: downstream.priorityScore,
    needsVerification: downstream.needsVerification,
    verificationReasons: downstream.verificationReasons,
    canonicalKey: stages.canonicalKey,
    hazardCategory: downstream.hazardCategory,
    suggestions: downstream.suggestions,
    pipelineTrace: [
      stages.extractorTrace,
      downstream.prioritizerTrace,
      downstream.deduperTrace,
      downstream.plannerTrace,
      stages.auditorTrace,
    ],
    audit: stages.audit,
    pipelineMode: stages.pipelineMode,
  });

  return {
    record,
    canonicalKey: stages.canonicalKey,
    hazardCategory: downstream.hazardCategory,
  };
}

async function runWithConcurrency<T, R>(
  items: ReadonlyArray<T>,
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx]);
    }
  }

  const count = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

export async function triageMessage(
  input: TriageMessageInput,
  store: IncidentStore = incidentStore,
  options: TriageOptions = {},
): Promise<IncidentRecord> {
  const startEpoch = store.getEpoch();
  const draft = await prepareTriagedDraft(input, options);
  if (store.getEpoch() !== startEpoch) {
    return draft.record;
  }
  return store.addOrMerge(
    draft.record,
    draft.canonicalKey,
    draft.hazardCategory,
  ).record;
}

export async function triageBatch(
  messages: TriageMessageInput[],
  store: IncidentStore = incidentStore,
  options: TriageOptions = {},
): Promise<IncidentRecord[]> {
  const startEpoch = store.getEpoch();
  const drafts = await runWithConcurrency(messages, BATCH_CONCURRENCY, (msg) =>
    prepareTriagedDraft(msg, options),
  );

  const results: IncidentRecord[] = [];
  for (const draft of drafts) {
    if (store.getEpoch() !== startEpoch) {
      results.push(draft.record);
    } else {
      results.push(
        store.addOrMerge(draft.record, draft.canonicalKey, draft.hazardCategory)
          .record,
      );
    }
  }
  return results;
}
