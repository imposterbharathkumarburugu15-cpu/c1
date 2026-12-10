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
  let securityFlags: SecurityFlags = { ...initialSecurity };
  const extractorWarnings: string[] = [];
  let rawExtracted: ExtractedIncidentFields;
  let initialCanonicalKey: string | null;

  if (securityFlags.promptInjectionDetected) {
    extractorWarnings.push('Prompt injection detected — Gemini bypassed');
    const fb = extractWithFallback(maskedText, securityFlags);
    rawExtracted = fb.extracted;
    initialCanonicalKey = fb.canonicalKey;
  } else if (!options.forceFallback && isGeminiConfigured()) {
    const geminiRes = await extractWithGemini(maskedText);
    if (geminiRes.ok) {
      pipelineMode = 'gemini';
      const mapped = mapGeminiExtraction(geminiRes.data, securityFlags);
      rawExtracted = mapped.rawExtracted;
      initialCanonicalKey = mapped.initialCanonicalKey;
      securityFlags = mapped.securityFlags;
    } else {
      extractorWarnings.push(`Gemini fallback activated: ${geminiRes.reason}`);
      const fb = extractWithFallback(maskedText, securityFlags);
      rawExtracted = fb.extracted;
      initialCanonicalKey = fb.canonicalKey;
    }
  } else {
    const fb = extractWithFallback(maskedText, securityFlags);
    rawExtracted = fb.extracted;
    initialCanonicalKey = fb.canonicalKey;
  }

  return {
    rawExtracted,
    initialCanonicalKey,
    pipelineMode,
    securityFlags,
    extractorTrace: {
      agent: 'Extractor',
      promptVersion: PROMPT_VERSIONS.Extractor,
      mode: pipelineMode,
      durationMs: Math.max(1, Date.now() - extractorStart),
      summary: `Extracted language=${rawExtracted.language}, urgency=${rawExtracted.urgency}, location=${rawExtracted.location ?? 'null'}`,
      warnings: extractorWarnings,
    },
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

/**
 * Assembles the final IncidentRecord from all pipeline stage outputs.
 */
function buildIncidentRecord(params: {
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
}): IncidentRecord {
  const {
    reportId,
    now,
    maskedText,
    piiMetadata,
    securityFlags,
    audited,
    priorityScore,
    needsVerification,
    verificationReasons,
    canonicalKey,
    hazardCategory,
    suggestions,
    pipelineTrace,
    audit,
    pipelineMode,
  } = params;

  return {
    id: reportId,
    createdAt: now,
    updatedAt: now,
    maskedText,
    piiMetadata,
    securityFlags,
    extracted: audited,
    priorityScore,
    needsVerification,
    verificationReasons,
    verificationStatus: 'pending',
    operatorNotes: null,
    clusterId: canonicalKey
      ? `cluster-${canonicalKey}-${hazardCategory}`
      : `cluster-${reportId}`,
    mergedCount: 1,
    mergedSources: [
      {
        reportId,
        maskedText,
        receivedAt: now,
        language: audited.language,
      },
    ],
    suggestedPlan: {
      advisoryNotice: ADVISORY_NOTICE,
      suggestions,
    },
    pipelineTrace,
    audit,
    pipelineMode,
  };
}

/**
 * Executes the full triage pipeline for a single citizen message without mutating the store.
 */
async function prepareTriagedDraft(
  input: TriageMessageInput,
  options: TriageOptions = {},
): Promise<PreparedDraft> {
  const isTrustedSimulate = input.source === 'simulate';
  const now =
    isTrustedSimulate && input.timestamp
      ? input.timestamp
      : new Date().toISOString();
  const reportId =
    isTrustedSimulate && input.id
      ? input.id
      : `inc-${randomUUID().slice(0, 8)}`;

  const { sanitizedText, securityFlags: initialSecurity } = sanitizeCitizenText(
    input.text,
  );
  const { maskedText, metadata: piiMetadata } = maskPII(sanitizedText);

  const {
    rawExtracted,
    initialCanonicalKey,
    pipelineMode,
    securityFlags,
    extractorTrace,
  } = await runExtractorStage(maskedText, initialSecurity, options);

  // Run Auditor grounding checks before Prioritizer/Deduper so fabricated fields never propagate.
  const auditorStart = Date.now();
  const { audited, canonicalKey, audit } = auditExtraction(
    maskedText,
    rawExtracted,
    initialCanonicalKey,
  );
  const auditorTrace: PipelineStageTrace = {
    agent: 'Auditor',
    promptVersion: PROMPT_VERSIONS.Auditor,
    mode: 'deterministic',
    durationMs: Math.max(1, Date.now() - auditorStart),
    summary: audit.auditNotes,
    warnings: audit.correctionsApplied,
  };

  const { priorityScore, prioritizerTrace } = runPrioritizerStage(
    audited,
    securityFlags,
  );
  const { needsVerification, verificationReasons } = collectVerificationReasons(
    securityFlags,
    audited,
    audit,
  );
  const { suggestions, plannerTrace } = runPlannerStage(
    maskedText,
    audited,
    securityFlags,
  );
  const { hazardCategory, deduperTrace } = runDeduperStage(
    maskedText,
    audited,
    canonicalKey,
  );

  const record = buildIncidentRecord({
    reportId,
    now,
    maskedText,
    piiMetadata,
    securityFlags,
    audited,
    priorityScore,
    needsVerification,
    verificationReasons,
    canonicalKey,
    hazardCategory,
    suggestions,
    pipelineTrace: [
      extractorTrace,
      prioritizerTrace,
      deduperTrace,
      plannerTrace,
      auditorTrace,
    ],
    audit,
    pipelineMode,
  });

  return { record, canonicalKey, hazardCategory };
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
