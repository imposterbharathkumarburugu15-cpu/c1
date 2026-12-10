import {
  maskPII,
  sanitizeCitizenText,
  verifyLocationName,
  type ExtractedIncidentFields,
  type IncidentRecord,
  type PipelineStageTrace,
  type SecurityFlags,
  type UrgencyLevel,
  type VerifyAction,
} from '../../shared/index.js';

export const URGENCY_RANK: Readonly<Record<UrgencyLevel, number>> = {
  Critical: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

export function computePriorityScore(
  extracted: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): number {
  if (securityFlags.promptInjectionDetected || securityFlags.prankSuspected) {
    return 10;
  }

  let score =
    extracted.urgency === 'Critical'
      ? 78
      : extracted.urgency === 'High'
        ? 60
        : extracted.urgency === 'Medium'
          ? 38
          : 18;

  if (extracted.injuries && extracted.injuries.length > 0) {
    score += Math.min(14, extracted.injuries.length * 6);
  }
  if (extracted.peopleCount !== null) {
    score += Math.min(10, Math.ceil(Math.log2(extracted.peopleCount + 1) * 3));
  }
  if (extracted.locationVerified) {
    score += 4;
  }
  if (securityFlags.spamSuspected) {
    score = Math.min(score, 20);
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function isSuspicious(record: IncidentRecord): boolean {
  return (
    record.securityFlags.prankSuspected ||
    record.securityFlags.promptInjectionDetected ||
    record.securityFlags.spamSuspected
  );
}

export function cleanOperatorText(raw: string): string {
  const { sanitizedText } = sanitizeCitizenText(raw);
  return maskPII(sanitizedText).maskedText;
}

/**
 * Cleans and filters a list of operator-supplied strings, dropping empty entries.
 */
function cleanStringList(items: readonly string[]): string[] {
  return items.map((item) => cleanOperatorText(item)).filter(Boolean);
}

/**
 * Merges two string arrays while preserving insertion order and deduplicating entries.
 */
function mergeUniqueStrings(
  first: readonly string[],
  second: readonly string[],
): string[] {
  return Array.from(new Set([...first, ...second]));
}

/**
 * Merges optional injury lists, returning null when neither incident reports injuries.
 */
function mergeInjuries(
  existing: string[] | null,
  incoming: string[] | null,
): string[] | null {
  if (!existing && !incoming) return null;
  return mergeUniqueStrings(existing ?? [], incoming ?? []);
}

/**
 * Merges optional people counts by taking the highest reported count when both are present.
 */
function mergePeopleCount(
  existing: number | null,
  incoming: number | null,
): number | null {
  if (existing !== null && incoming !== null) {
    return Math.max(existing, incoming);
  }
  return existing ?? incoming;
}

/**
 * Checks whether an incident has verified location metadata and coordinates required for clustering.
 */
export function hasVerifiedLocation(record: IncidentRecord): boolean {
  return (
    Boolean(record.extracted.location) &&
    record.extracted.locationVerified === true &&
    record.extracted.coordinates !== null
  );
}

/**
 * Checks whether an incoming incident is eligible to be deduplicated into an existing cluster.
 */
export function canAttemptMerge(
  incident: IncidentRecord,
  canonicalKey: string | null,
): boolean {
  if (canonicalKey === null) return false;
  if (incident.verificationStatus === 'rejected') return false;
  if (isSuspicious(incident)) return false;
  return hasVerifiedLocation(incident);
}

/** Merges extracted fields, keeping the most severe urgency and highest confidence. */
function mergeExtractedFields(
  existing: ExtractedIncidentFields,
  incoming: ExtractedIncidentFields,
  nextUrgency: UrgencyLevel,
): ExtractedIncidentFields {
  return {
    ...existing,
    urgency: nextUrgency,
    peopleCount: mergePeopleCount(existing.peopleCount, incoming.peopleCount),
    injuries: mergeInjuries(existing.injuries, incoming.injuries),
    resourcesNeeded: mergeUniqueStrings(
      existing.resourcesNeeded,
      incoming.resourcesNeeded,
    ),
    confidence: Math.max(existing.confidence, incoming.confidence),
  };
}

/** Rewrites the Deduper trace entry to record the merge destination. */
function buildMergedTrace(
  incomingTrace: PipelineStageTrace[],
  clusterId: string,
  mergedCount: number,
): PipelineStageTrace[] {
  return incomingTrace.map((stage) =>
    stage.agent === 'Deduper'
      ? {
          ...stage,
          summary: `Merged into cluster ${clusterId} (count=${mergedCount})`,
        }
      : stage,
  );
}

/**
 * Builds an updated IncidentRecord by merging an incoming duplicate report into an existing cluster.
 */
export function mergeIncidentRecords(
  existing: IncidentRecord,
  incoming: IncidentRecord,
): IncidentRecord {
  const incomingMoreUrgent =
    URGENCY_RANK[incoming.extracted.urgency] >
    URGENCY_RANK[existing.extracted.urgency];
  const nextUrgency = incomingMoreUrgent
    ? incoming.extracted.urgency
    : existing.extracted.urgency;
  const nextMergedCount = existing.mergedCount + 1;

  return {
    ...existing,
    updatedAt: new Date().toISOString(),
    extracted: mergeExtractedFields(
      existing.extracted,
      incoming.extracted,
      nextUrgency,
    ),
    priorityScore: Math.min(
      100,
      Math.max(existing.priorityScore, incoming.priorityScore) + 2,
    ),
    needsVerification: existing.needsVerification || incoming.needsVerification,
    verificationReasons: mergeUniqueStrings(
      existing.verificationReasons,
      incoming.verificationReasons,
    ),
    mergedCount: nextMergedCount,
    mergedSources: [...existing.mergedSources, ...incoming.mergedSources],
    suggestedPlan: incomingMoreUrgent
      ? incoming.suggestedPlan
      : existing.suggestedPlan,
    pipelineTrace: buildMergedTrace(
      incoming.pipelineTrace,
      existing.clusterId,
      nextMergedCount,
    ),
  };
}

/**
 * Applies an operator location edit to extracted fields and returns the updated canonical key.
 */
function applyLocationEdit(
  extracted: ExtractedIncidentFields,
  locationEdit: string | null,
): string | null {
  if (locationEdit === null || !locationEdit.trim()) {
    extracted.location = null;
    extracted.locationVerified = false;
    extracted.coordinates = null;
    return null;
  }

  const verified = verifyLocationName(cleanOperatorText(locationEdit));
  extracted.location = verified.location;
  extracted.locationVerified = verified.locationVerified;
  extracted.coordinates = verified.coordinates;
  return verified.canonicalKey;
}

/**
 * Applies operator field edits to a copy of the incident's extracted fields.
 */
function applyIncidentEdits(
  existingExtracted: ExtractedIncidentFields,
  edits: NonNullable<VerifyAction['edits']>,
  currentCanonicalKey: string | null,
): { nextExtracted: ExtractedIncidentFields; nextCanonicalKey: string | null } {
  const nextExtracted: ExtractedIncidentFields = { ...existingExtracted };
  let nextCanonicalKey = currentCanonicalKey;

  if (edits.location !== undefined) {
    nextCanonicalKey = applyLocationEdit(nextExtracted, edits.location);
  }
  if (edits.peopleCount !== undefined) {
    nextExtracted.peopleCount = edits.peopleCount;
  }
  if (edits.injuries !== undefined) {
    nextExtracted.injuries =
      edits.injuries && edits.injuries.length > 0
        ? cleanStringList(edits.injuries)
        : null;
  }
  if (edits.resourcesNeeded !== undefined) {
    nextExtracted.resourcesNeeded = cleanStringList(edits.resourcesNeeded);
  }
  if (edits.urgency !== undefined) {
    nextExtracted.urgency = edits.urgency;
  }
  if (edits.reason !== undefined) {
    const cleanedReason = cleanOperatorText(edits.reason);
    if (cleanedReason) nextExtracted.reason = cleanedReason;
  }

  return { nextExtracted, nextCanonicalKey };
}

/**
 * Determines whether an edited incident still requires operator verification.
 */
function stillRequiresVerification(
  extracted: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): boolean {
  return (
    extracted.location === null ||
    !extracted.locationVerified ||
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected
  );
}

/**
 * Builds a confirmed or rejected incident record from an operator verification action.
 */
export function resolveSimpleVerification(
  existing: IncidentRecord,
  action: 'confirm' | 'reject',
  operatorNotes: string | null,
  updatedAt: string,
): IncidentRecord {
  return {
    ...existing,
    updatedAt,
    verificationStatus: action === 'reject' ? 'rejected' : 'confirmed',
    needsVerification: false,
    operatorNotes,
  };
}

/**
 * Applies an operator edit, recomputing score, verification needs, and the
 * resulting canonical key for the cluster index.
 */
export function applyOperatorEdit(
  existing: IncidentRecord,
  edits: NonNullable<VerifyAction['edits']>,
  currentCanonicalKey: string | null,
  operatorNotes: string | null,
  now: string,
): { updated: IncidentRecord; nextCanonicalKey: string | null } {
  const { nextExtracted, nextCanonicalKey } = applyIncidentEdits(
    existing.extracted,
    edits,
    currentCanonicalKey,
  );

  const needsVerification = stillRequiresVerification(
    nextExtracted,
    existing.securityFlags,
  );

  const updated: IncidentRecord = {
    ...existing,
    updatedAt: now,
    extracted: nextExtracted,
    priorityScore: computePriorityScore(nextExtracted, existing.securityFlags),
    verificationStatus: 'edited',
    needsVerification,
    verificationReasons: needsVerification ? existing.verificationReasons : [],
    operatorNotes,
  };
  return { updated, nextCanonicalKey };
}
