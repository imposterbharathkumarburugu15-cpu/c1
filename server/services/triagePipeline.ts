import { randomUUID } from 'node:crypto';
import {
  isVagueLocation,
  maskPII,
  sanitizeCitizenText,
  textContainsPlaceAlias,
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
import {
  extractInjuries,
  extractPeopleCount,
  extractWithFallback,
} from './fallbackPipeline.js';
import { extractWithGemini, isGeminiConfigured } from './geminiClient.js';
import {
  computePriorityScore,
  incidentStore,
  type IncidentStore,
} from './incidentStore.js';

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

function classifyHazardCategory(
  text: string,
  extracted: ExtractedIncidentFields,
): string {
  if (
    /(?:live\s+electric|electric\s+pole|sparking|bijli\s+ka\s+(?:taar|transformer)|current)/i.test(
      text,
    )
  ) {
    return 'electrical';
  }
  if (/(?:tree\s+fell|tree\s+gir|road\s+blocked|rasta\s+bondho)/i.test(text)) {
    return 'road_clearance';
  }
  if (
    /(?:ration|राशन|khana|khabar|drinking\s+water|पीने\s+का\s+पानी|পানীয়\s+জল|ত্রিপল)/i.test(
      text,
    )
  ) {
    return 'relief_supplies';
  }
  if (
    extracted.injuries &&
    extracted.injuries.length > 0 &&
    !/(?:boat|flood|water|नाव|নৌকা)/i.test(text)
  ) {
    return 'medical_trauma';
  }
  if (
    /(?:flood|water|trapped|stranded|stuck|boat|embankment|cyclone|surge|जले|জল|पानी|बाँध|বাঁধ)/i.test(
      text,
    )
  ) {
    return 'flood_rescue';
  }
  return 'general';
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sourceContainsUnverifiedLocation(
  maskedText: string,
  location: string,
): boolean {
  const escaped = escapeRegex(location.trim());
  if (!escaped) return false;
  // eslint-disable-next-line no-control-regex
  if (/^[\x00-\x7F]+$/.test(location)) {
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'i').test(
      maskedText,
    );
  }
  return maskedText.toLowerCase().includes(location.trim().toLowerCase());
}

/**
 * Clears unverified location fields on an audited extraction and records the correction.
 */
function clearAuditedLocation(
  audited: ExtractedIncidentFields,
  reason: string,
  hallucinatedFields: string[],
  correctionsApplied: string[],
): null {
  hallucinatedFields.push('location');
  correctionsApplied.push(reason);
  audited.location = null;
  audited.locationVerified = false;
  audited.coordinates = null;
  return null;
}

/**
 * Verifies the extracted location against vagueness rules, the gazetteer, and source text.
 */
function auditLocationField(
  maskedText: string,
  audited: ExtractedIncidentFields,
  initialCanonicalKey: string | null,
  hallucinatedFields: string[],
  correctionsApplied: string[],
): string | null {
  if (audited.location === null) return initialCanonicalKey;

  if (isVagueLocation(audited.location)) {
    return clearAuditedLocation(
      audited,
      `Nulled vague or generic location "${audited.location}"`,
      hallucinatedFields,
      correctionsApplied,
    );
  }

  const verified = verifyLocationName(audited.location);
  if (verified.locationVerified && verified.canonicalKey) {
    if (!textContainsPlaceAlias(maskedText, verified.canonicalKey)) {
      return clearAuditedLocation(
        audited,
        `Nulled fabricated gazetteer location "${audited.location}" absent from source text`,
        hallucinatedFields,
        correctionsApplied,
      );
    }
    audited.location = verified.location;
    audited.locationVerified = true;
    audited.coordinates = verified.coordinates;
    return verified.canonicalKey;
  }

  if (!sourceContainsUnverifiedLocation(maskedText, audited.location)) {
    return clearAuditedLocation(
      audited,
      `Nulled unsupported location "${audited.location}" absent from source text`,
      hallucinatedFields,
      correctionsApplied,
    );
  }

  audited.locationVerified = false;
  audited.coordinates = null;
  return null;
}

/**
 * Verifies coordinates, peopleCount, and injuries against source-text evidence.
 */
function auditSupportingFields(
  maskedText: string,
  audited: ExtractedIncidentFields,
  hallucinatedFields: string[],
  correctionsApplied: string[],
): void {
  if (audited.coordinates !== null && !audited.locationVerified) {
    hallucinatedFields.push('coordinates');
    correctionsApplied.push(
      'Nulled coordinates because location is unverified',
    );
    audited.coordinates = null;
  }

  if (audited.peopleCount !== null && extractPeopleCount(maskedText) === null) {
    hallucinatedFields.push('peopleCount');
    correctionsApplied.push(
      `Nulled unsupported peopleCount (${audited.peopleCount}) with no people-quantity evidence in source`,
    );
    audited.peopleCount = null;
  }

  if (audited.injuries !== null) {
    if (audited.injuries.length === 0) {
      audited.injuries = null;
    } else {
      const verifiedInjuries = extractInjuries(maskedText);
      if (!verifiedInjuries || verifiedInjuries.length === 0) {
        hallucinatedFields.push('injuries');
        correctionsApplied.push(
          'Nulled unsupported injuries absent from source text',
        );
        audited.injuries = null;
      }
    }
  }
}

/**
 * Audits candidate extracted fields against source text and gazetteer grounding rules.
 */
function auditExtraction(
  maskedText: string,
  candidate: ExtractedIncidentFields,
  initialCanonicalKey: string | null,
): {
  audited: ExtractedIncidentFields;
  canonicalKey: string | null;
  audit: AuditResult;
} {
  const hallucinatedFields: string[] = [];
  const correctionsApplied: string[] = [];
  const audited: ExtractedIncidentFields = { ...candidate };

  const canonicalKey = auditLocationField(
    maskedText,
    audited,
    initialCanonicalKey,
    hallucinatedFields,
    correctionsApplied,
  );
  auditSupportingFields(
    maskedText,
    audited,
    hallucinatedFields,
    correctionsApplied,
  );

  const hallucinationDetected = hallucinatedFields.length > 0;
  return {
    audited,
    canonicalKey,
    audit: {
      passed: !hallucinationDetected,
      hallucinationDetected,
      hallucinatedFields,
      correctionsApplied,
      auditNotes: hallucinationDetected
        ? `Auditor corrected ${hallucinatedFields.join(', ')}.`
        : 'All extracted fields verified against source message and gazetteer.',
    },
  };
}

interface ResourceSuggestionRule {
  teamType: string;
  resources: string[];
  rationale: string;
  matches: (maskedText: string, extracted: ExtractedIncidentFields) => boolean;
}

const RESOURCE_SUGGESTION_RULES: ReadonlyArray<ResourceSuggestionRule> = [
  {
    teamType: 'Emergency Medical Team',
    resources: ['ALS Ambulance', 'Trauma & Oxygen Kit'],
    rationale: 'Active injuries or critical medical dependency reported.',
    matches: (maskedText, extracted) =>
      (extracted.injuries !== null && extracted.injuries.length > 0) ||
      /(?:ambulance|medical|clinic|hospital|oxygen|dialysis|bleeding|fracture|unconscious|घायल|आহত|आহত|খুন|खून|রক্ত)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Power & Utility Crew',
    resources: ['Line Isolation Team', 'Portable Backup Generator'],
    rationale: 'Live electrical hazard or critical power outage reported.',
    matches: (maskedText) =>
      /(?:electric|transformer|spark|live\s+wire|current|generator|bijli|बिजली|⚡)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'NDRF Swift Water Rescue',
    resources: ['Inflatable Rescue Boat', 'Life Jackets', 'Throw Lines'],
    rationale:
      'Victims trapped or stranded in rising floodwater or coastal surge.',
    matches: (maskedText) =>
      /(?:boat|rescue|trapped|stranded|stuck|flood|embankment|surge|नाव|নৌকা|फंसे|আটকে|phase)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Municipal Road & Debris Crew',
    resources: ['Chainsaw Unit', 'Traffic Clearance Team'],
    rationale: 'Fallen tree or debris blocking emergency access route.',
    matches: (maskedText) =>
      /(?:tree|road\s+blocked|blocking\s+traffic|rasta\s+bondho|gaach)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Relief & Shelter Logistics',
    resources: ['Drinking Water Cans', 'Dry Ration Kits', 'Tarpaulin Sheets'],
    rationale: 'Shelter provisioning or relief supply request reported.',
    matches: (maskedText) =>
      /(?:water|ration|food|shelter|camp|tarpaulin|khana|khabar|राशन|खाना|पानी|জল|ত্রিপল|dawai)/i.test(
        maskedText,
      ),
  },
];

/**
 * Builds prioritized advisory dispatch suggestions for an audited incident.
 */
function buildResourceSuggestions(
  maskedText: string,
  extracted: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): ResourceSuggestion[] {
  if (
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected ||
    securityFlags.spamSuspected
  ) {
    return [
      {
        priority: 1,
        teamType: 'Control Room Verification Desk',
        resources: ['Manual Callback / Channel Audit'],
        rationale:
          'Flagged as suspected prank, spam, or prompt injection; requires human review.',
        requiresOperatorApproval: true,
      },
    ];
  }

  const suggestions: ResourceSuggestion[] = [];
  let priority = 1;

  for (const rule of RESOURCE_SUGGESTION_RULES) {
    if (rule.matches(maskedText, extracted)) {
      suggestions.push({
        priority: priority++,
        teamType: rule.teamType,
        resources: rule.resources,
        rationale: rule.rationale,
        requiresOperatorApproval: true,
      });
    }
  }

  if (suggestions.length === 0) {
    suggestions.push({
      priority: 1,
      teamType: 'Control Room Verification Desk',
      resources: ['Ward Volunteer Check'],
      rationale:
        'Routine or ambiguous report; verify location and situation details.',
      requiresOperatorApproval: true,
    });
  }

  return suggestions;
}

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
 * Collects human-verification reasons from security flags, extraction confidence, and audit results.
 */
function collectVerificationReasons(
  securityFlags: SecurityFlags,
  audited: ExtractedIncidentFields,
  audit: AuditResult,
): { needsVerification: boolean; verificationReasons: string[] } {
  const verificationReasons: string[] = [];
  if (securityFlags.promptInjectionDetected)
    verificationReasons.push('Prompt injection detected');
  if (securityFlags.prankSuspected)
    verificationReasons.push('Suspected prank report');
  if (securityFlags.spamSuspected)
    verificationReasons.push('Suspected spam report');
  if (audited.location === null)
    verificationReasons.push('Missing location evidence');
  else if (!audited.locationVerified)
    verificationReasons.push('Unverified landmark (not in gazetteer)');
  if (audited.confidence < 0.65)
    verificationReasons.push('Low extraction confidence (< 0.65)');
  if (audit.hallucinationDetected) {
    verificationReasons.push(
      `Auditor intercepted unsupported fields (${audit.hallucinatedFields.join(', ')})`,
    );
  }
  return {
    needsVerification: verificationReasons.length > 0,
    verificationReasons,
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
