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
import { computePriorityScore, incidentStore, type IncidentStore } from './incidentStore.js';

export { computePriorityScore } from './incidentStore.js';

export interface TriageOptions {
  forceFallback?: boolean;
}

const BATCH_CONCURRENCY = 4;

const ADVISORY_NOTICE =
  'Advisory Only — Operator Approval Required Before Dispatch. CrisisSense never auto-dispatches emergency units.';

function classifyHazardCategory(text: string, extracted: ExtractedIncidentFields): string {
  if (/(?:live\s+electric|electric\s+pole|sparking|bijli\s+ka\s+(?:taar|transformer)|current)/i.test(text)) {
    return 'electrical';
  }
  if (/(?:tree\s+fell|tree\s+gir|road\s+blocked|rasta\s+bondho)/i.test(text)) {
    return 'road_clearance';
  }
  if (/(?:ration|राशन|khana|khabar|drinking\s+water|पीने\s+का\s+पानी|পানীয়\s+জল|ত্রিপল)/i.test(text)) {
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

function sourceContainsUnverifiedLocation(maskedText: string, location: string): boolean {
  const escaped = escapeRegex(location.trim());
  if (!escaped) return false;
  if (/^[\x00-\x7F]+$/.test(location)) {
    return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'i').test(maskedText);
  }
  return maskedText.toLowerCase().includes(location.trim().toLowerCase());
}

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
  let canonicalKey = initialCanonicalKey;

  if (audited.location !== null) {
    if (isVagueLocation(audited.location)) {
      hallucinatedFields.push('location');
      correctionsApplied.push(
        `Nulled vague or generic location "${audited.location}"`,
      );
      audited.location = null;
      audited.locationVerified = false;
      audited.coordinates = null;
      canonicalKey = null;
    } else {
      const verified = verifyLocationName(audited.location);
      if (verified.locationVerified && verified.canonicalKey) {
        if (!textContainsPlaceAlias(maskedText, verified.canonicalKey)) {
          hallucinatedFields.push('location');
          correctionsApplied.push(
            `Nulled fabricated gazetteer location "${audited.location}" absent from source text`,
          );
          audited.location = null;
          audited.locationVerified = false;
          audited.coordinates = null;
          canonicalKey = null;
        } else {
          audited.location = verified.location;
          audited.locationVerified = true;
          audited.coordinates = verified.coordinates;
          canonicalKey = verified.canonicalKey;
        }
      } else if (!sourceContainsUnverifiedLocation(maskedText, audited.location)) {
        hallucinatedFields.push('location');
        correctionsApplied.push(
          `Nulled unsupported location "${audited.location}" absent from source text`,
        );
        audited.location = null;
        audited.locationVerified = false;
        audited.coordinates = null;
        canonicalKey = null;
      } else {
        audited.locationVerified = false;
        audited.coordinates = null;
        canonicalKey = null;
      }
    }
  }

  if (audited.coordinates !== null && !audited.locationVerified) {
    hallucinatedFields.push('coordinates');
    correctionsApplied.push('Nulled coordinates because location is unverified');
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
        correctionsApplied.push('Nulled unsupported injuries absent from source text');
        audited.injuries = null;
      }
    }
  }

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

function buildResourceSuggestions(
  maskedText: string,
  extracted: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): ResourceSuggestion[] {
  if (securityFlags.promptInjectionDetected || securityFlags.prankSuspected || securityFlags.spamSuspected) {
    return [
      {
        priority: 1,
        teamType: 'Control Room Verification Desk',
        resources: ['Manual Callback / Channel Audit'],
        rationale: 'Flagged as suspected prank, spam, or prompt injection; requires human review.',
        requiresOperatorApproval: true,
      },
    ];
  }

  const suggestions: ResourceSuggestion[] = [];
  let priority = 1;

  if (
    (extracted.injuries !== null && extracted.injuries.length > 0) ||
    /(?:ambulance|medical|clinic|hospital|oxygen|dialysis|bleeding|fracture|unconscious|घायल|आহত|আহত|খুন|खून|রক্ত)/i.test(
      maskedText,
    )
  ) {
    suggestions.push({
      priority: priority++,
      teamType: 'Emergency Medical Team',
      resources: ['ALS Ambulance', 'Trauma & Oxygen Kit'],
      rationale: 'Active injuries or critical medical dependency reported.',
      requiresOperatorApproval: true,
    });
  }

  if (
    /(?:electric|transformer|spark|live\s+wire|current|generator|bijli|बिजली|⚡)/i.test(
      maskedText,
    )
  ) {
    suggestions.push({
      priority: priority++,
      teamType: 'Power & Utility Crew',
      resources: ['Line Isolation Team', 'Portable Backup Generator'],
      rationale: 'Live electrical hazard or critical power outage reported.',
      requiresOperatorApproval: true,
    });
  }

  if (
    /(?:boat|rescue|trapped|stranded|stuck|flood|embankment|surge|नाव|নৌকা|फंसे|আটকে|phase)/i.test(
      maskedText,
    )
  ) {
    suggestions.push({
      priority: priority++,
      teamType: 'NDRF Swift Water Rescue',
      resources: ['Inflatable Rescue Boat', 'Life Jackets', 'Throw Lines'],
      rationale: 'Victims trapped or stranded in rising floodwater or coastal surge.',
      requiresOperatorApproval: true,
    });
  }

  if (/(?:tree|road\s+blocked|blocking\s+traffic|rasta\s+bondho|gaach)/i.test(maskedText)) {
    suggestions.push({
      priority: priority++,
      teamType: 'Municipal Road & Debris Crew',
      resources: ['Chainsaw Unit', 'Traffic Clearance Team'],
      rationale: 'Fallen tree or debris blocking emergency access route.',
      requiresOperatorApproval: true,
    });
  }

  if (
    /(?:water|ration|food|shelter|camp|tarpaulin|khana|khabar|राशन|खाना|पानी|জল|ত্রিপল|dawai)/i.test(
      maskedText,
    )
  ) {
    suggestions.push({
      priority: priority++,
      teamType: 'Relief & Shelter Logistics',
      resources: ['Drinking Water Cans', 'Dry Ration Kits', 'Tarpaulin Sheets'],
      rationale: 'Shelter provisioning or relief supply request reported.',
      requiresOperatorApproval: true,
    });
  }

  if (suggestions.length === 0) {
    suggestions.push({
      priority: 1,
      teamType: 'Control Room Verification Desk',
      resources: ['Ward Volunteer Check'],
      rationale: 'Routine or ambiguous report; verify location and situation details.',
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

async function prepareTriagedDraft(
  input: TriageMessageInput,
  options: TriageOptions = {},
): Promise<PreparedDraft> {
  const now = input.timestamp || new Date().toISOString();
  const reportId = input.id || `inc-${randomUUID().slice(0, 8)}`;

  const { sanitizedText, securityFlags: initialSecurity } = sanitizeCitizenText(input.text);
  const { maskedText, metadata: piiMetadata } = maskPII(sanitizedText);
  let securityFlags: SecurityFlags = { ...initialSecurity };

  const extractorStart = Date.now();
  let pipelineMode: 'gemini' | 'fallback' = 'fallback';
  let rawExtracted: ExtractedIncidentFields;
  let initialCanonicalKey: string | null = null;
  const extractorWarnings: string[] = [];

  if (securityFlags.promptInjectionDetected) {
    extractorWarnings.push('Prompt injection detected — Gemini bypassed');
    const fb = extractWithFallback(maskedText, securityFlags);
    rawExtracted = fb.extracted;
    initialCanonicalKey = fb.canonicalKey;
  } else if (!options.forceFallback && isGeminiConfigured()) {
    const geminiRes = await extractWithGemini(maskedText);
    if (geminiRes.ok) {
      pipelineMode = 'gemini';
      const verifiedLoc = verifyLocationName(geminiRes.data.location);
      initialCanonicalKey = verifiedLoc.canonicalKey;
      // Preserve non-empty raw location if verifyLocationName rejected it as vague so Auditor records the interception.
      const candidateLocation =
        verifiedLoc.location ??
        (geminiRes.data.location && geminiRes.data.location.trim()
          ? geminiRes.data.location.trim()
          : null);
      if (geminiRes.data.prankOrInjectionSuspected) {
        securityFlags = {
          ...securityFlags,
          prankSuspected: true,
          reasons: [...securityFlags.reasons, 'Extractor flagged suspected prank/injection'],
        };
      }
      rawExtracted = {
        language: geminiRes.data.language,
        location: candidateLocation,
        locationVerified: verifiedLoc.locationVerified,
        coordinates: verifiedLoc.coordinates,
        peopleCount: geminiRes.data.peopleCount,
        injuries: geminiRes.data.injuries,
        resourcesNeeded: geminiRes.data.resourcesNeeded,
        urgency: geminiRes.data.urgency,
        confidence: geminiRes.data.confidence,
        reason: geminiRes.data.reason,
      };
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

  const extractorTrace: PipelineStageTrace = {
    agent: 'Extractor',
    promptVersion: PROMPT_VERSIONS.Extractor,
    mode: pipelineMode,
    durationMs: Math.max(1, Date.now() - extractorStart),
    summary: `Extracted language=${rawExtracted.language}, urgency=${rawExtracted.urgency}, location=${rawExtracted.location ?? 'null'}`,
    warnings: extractorWarnings,
  };

  // Run Auditor grounding checks before Prioritizer/Deduper so fabricated fields never propagate.
  const auditorStart = Date.now();
  const { audited, canonicalKey, audit } = auditExtraction(
    maskedText,
    rawExtracted,
    initialCanonicalKey,
  );
  const auditorDuration = Math.max(1, Date.now() - auditorStart);

  const prioritizerStart = Date.now();
  const prioritizerWarnings: string[] = [];
  if (securityFlags.promptInjectionDetected || securityFlags.prankSuspected || securityFlags.spamSuspected) {
    audited.urgency = 'Low';
    prioritizerWarnings.push('Security/prank flag forced urgency to Low');
  }
  const priorityScore = computePriorityScore(audited, securityFlags);
  const prioritizerTrace: PipelineStageTrace = {
    agent: 'Prioritizer',
    promptVersion: PROMPT_VERSIONS.Prioritizer,
    mode: 'deterministic',
    durationMs: Math.max(1, Date.now() - prioritizerStart),
    summary: `Assigned urgency=${audited.urgency}, priorityScore=${priorityScore}`,
    warnings: prioritizerWarnings,
  };

  const verificationReasons: string[] = [];
  if (securityFlags.promptInjectionDetected) verificationReasons.push('Prompt injection detected');
  if (securityFlags.prankSuspected) verificationReasons.push('Suspected prank report');
  if (securityFlags.spamSuspected) verificationReasons.push('Suspected spam report');
  if (audited.location === null) verificationReasons.push('Missing location evidence');
  else if (!audited.locationVerified) verificationReasons.push('Unverified landmark (not in gazetteer)');
  if (audited.confidence < 0.65) verificationReasons.push('Low extraction confidence (< 0.65)');
  if (audit.hallucinationDetected) {
    verificationReasons.push(`Auditor intercepted unsupported fields (${audit.hallucinatedFields.join(', ')})`);
  }
  const needsVerification = verificationReasons.length > 0;

  const plannerStart = Date.now();
  const suggestions = buildResourceSuggestions(maskedText, audited, securityFlags);
  const plannerTrace: PipelineStageTrace = {
    agent: 'Planner',
    promptVersion: PROMPT_VERSIONS.Planner,
    mode: 'deterministic',
    durationMs: Math.max(1, Date.now() - plannerStart),
    summary: `Generated ${suggestions.length} advisory suggestion(s); operator approval required`,
    warnings: [],
  };

  const auditorTrace: PipelineStageTrace = {
    agent: 'Auditor',
    promptVersion: PROMPT_VERSIONS.Auditor,
    mode: 'deterministic',
    durationMs: auditorDuration,
    summary: audit.auditNotes,
    warnings: audit.correctionsApplied,
  };

  const deduperStart = Date.now();
  const hazardCategory = classifyHazardCategory(maskedText, audited);
  const deduperWarnings: string[] = [];
  if (audited.location === null || !audited.locationVerified) {
    deduperWarnings.push('Merge skipped: verified location evidence required');
  }

  const deduperTrace: PipelineStageTrace = {
    agent: 'Deduper',
    promptVersion: PROMPT_VERSIONS.Deduper,
    mode: 'deterministic',
    durationMs: Math.max(1, Date.now() - deduperStart),
    summary:
      audited.location && audited.locationVerified
        ? `Checked cluster for ${canonicalKey} (${hazardCategory})`
        : 'Merge skipped: verified location evidence required',
    warnings: deduperWarnings,
  };

  const record: IncidentRecord = {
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
    clusterId: canonicalKey ? `cluster-${canonicalKey}-${hazardCategory}` : `cluster-${reportId}`,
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
    pipelineTrace: [
      extractorTrace,
      prioritizerTrace,
      deduperTrace,
      plannerTrace,
      auditorTrace,
    ],
    audit,
    pipelineMode,
  };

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
  return store.addOrMerge(draft.record, draft.canonicalKey, draft.hazardCategory).record;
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
      results.push(store.addOrMerge(draft.record, draft.canonicalKey, draft.hazardCategory).record);
    }
  }
  return results;
}
