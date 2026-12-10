import {
  SIMULATE_NIGHT_MESSAGES,
  maskPII,
  sanitizeCitizenText,
  verifyLocationName,
  type ExtractedIncidentFields,
  type IncidentRecord,
  type PipelineStageTrace,
  type QueueStats,
  type SecurityFlags,
  type SimulateNightEvent,
  type UrgencyLevel,
  type VerifyAction,
} from '../../shared/index.js';

const URGENCY_RANK: Readonly<Record<UrgencyLevel, number>> = {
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

function isSuspicious(record: IncidentRecord): boolean {
  return (
    record.securityFlags.prankSuspected ||
    record.securityFlags.promptInjectionDetected ||
    record.securityFlags.spamSuspected
  );
}

function cleanOperatorText(raw: string): string {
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
function hasVerifiedLocation(record: IncidentRecord): boolean {
  return (
    Boolean(record.extracted.location) &&
    record.extracted.locationVerified === true &&
    record.extracted.coordinates !== null
  );
}

/**
 * Checks whether an incoming incident is eligible to be deduplicated into an existing cluster.
 */
function canAttemptMerge(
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
function mergeIncidentRecords(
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
function resolveSimpleVerification(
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

interface StoredMeta {
  canonicalKey: string | null;
  hazardCategory: string;
}

/**
 * Applies an operator edit, recomputing score, verification needs, and the
 * resulting canonical key for the cluster index.
 */
function applyOperatorEdit(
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

export class IncidentStore {
  private readonly records = new Map<string, IncidentRecord>();
  private readonly meta = new Map<string, StoredMeta>();
  /**
   * Merge-candidate index: maps "canonicalKey\\u0000hazardCategory" to the
   * set of record IDs that carry that pair, replacing the former full scan
   * of the records map on every ingest (O(n) per message, O(n^2) per batch).
   * Only candidate existence is indexed; eligibility (not rejected, not
   * suspicious, verified location) is still re-checked per record.
   */
  private readonly clusterIndex = new Map<string, Set<string>>();
  private simulateIndex = 0;
  private epoch = 0;

  private static clusterIndexKey(
    canonicalKey: string,
    hazardCategory: string,
  ): string {
    return `${canonicalKey}\u0000${hazardCategory}`;
  }

  private addClusterIndexEntry(
    id: string,
    canonicalKey: string | null,
    hazardCategory: string,
  ): void {
    if (!canonicalKey) return;
    const key = IncidentStore.clusterIndexKey(canonicalKey, hazardCategory);
    const bucket = this.clusterIndex.get(key) ?? new Set<string>();
    bucket.add(id);
    this.clusterIndex.set(key, bucket);
  }

  private removeClusterIndexEntry(
    id: string,
    canonicalKey: string | null,
    hazardCategory: string,
  ): void {
    if (!canonicalKey) return;
    const key = IncidentStore.clusterIndexKey(canonicalKey, hazardCategory);
    const bucket = this.clusterIndex.get(key);
    if (!bucket) return;
    bucket.delete(id);
    if (bucket.size === 0) this.clusterIndex.delete(key);
  }

  /**
   * Re-syncs the cluster index after an operator verification mutation,
   * using the mutation's previous and next metadata.
   */
  private syncClusterIndexAfterVerify(
    id: string,
    previousMeta: StoredMeta | undefined,
    nextMeta: StoredMeta | undefined,
    nextRecord: IncidentRecord,
  ): void {
    if (previousMeta) {
      this.removeClusterIndexEntry(
        id,
        previousMeta.canonicalKey,
        previousMeta.hazardCategory,
      );
    }
    const mergeEligible =
      nextMeta &&
      nextRecord.verificationStatus !== 'rejected' &&
      !isSuspicious(nextRecord) &&
      hasVerifiedLocation(nextRecord);
    if (nextMeta && mergeEligible) {
      this.addClusterIndexEntry(
        id,
        nextMeta.canonicalKey,
        nextMeta.hazardCategory,
      );
    }
  }

  getEpoch(): number {
    return this.epoch;
  }

  getAllSorted(): IncidentRecord[] {
    return Array.from(this.records.values()).sort((a, b) => {
      const rankDiff =
        URGENCY_RANK[b.extracted.urgency] - URGENCY_RANK[a.extracted.urgency];
      if (rankDiff !== 0) return rankDiff;
      if (b.priorityScore !== a.priorityScore)
        return b.priorityScore - a.priorityScore;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }

  getById(id: string): IncidentRecord | undefined {
    return this.records.get(id);
  }

  getStats(): QueueStats {
    let total = 0;
    let pendingVerification = 0;
    let critical = 0;
    let high = 0;
    let medium = 0;
    let low = 0;
    let verifiedLocated = 0;
    let unverifiedOrUnlocated = 0;
    let rejected = 0;
    let mergedReports = 0;

    for (const r of this.records.values()) {
      total += 1;
      mergedReports += Math.max(0, r.mergedCount - 1);

      if (r.verificationStatus === 'rejected') {
        rejected += 1;
        continue;
      }

      if (r.needsVerification) pendingVerification += 1;
      if (r.extracted.urgency === 'Critical') critical += 1;
      else if (r.extracted.urgency === 'High') high += 1;
      else if (r.extracted.urgency === 'Medium') medium += 1;
      else low += 1;

      if (r.extracted.locationVerified && r.extracted.coordinates !== null) {
        verifiedLocated += 1;
      } else {
        unverifiedOrUnlocated += 1;
      }
    }

    return {
      total,
      pendingVerification,
      critical,
      high,
      medium,
      low,
      verifiedLocated,
      unverifiedOrUnlocated,
      rejected,
      mergedReports,
    };
  }

  /**
   * Returns true when an existing record is eligible to absorb an incoming report for the same key and hazard.
   */
  private isEligibleMergeCandidate(
    candidate: IncidentRecord,
    canonicalKey: string,
    hazardCategory: string,
  ): boolean {
    if (candidate.verificationStatus === 'rejected') return false;
    if (isSuspicious(candidate)) return false;
    if (!hasVerifiedLocation(candidate)) return false;

    const candidateMeta = this.meta.get(candidate.id);
    if (!candidateMeta || candidateMeta.canonicalKey !== canonicalKey)
      return false;
    return candidateMeta.hazardCategory === hazardCategory;
  }

  /**
   * Finds an existing cluster candidate matching the canonical location key and hazard category.
   */
  findMergeCandidate(
    canonicalKey: string | null,
    hazardCategory: string,
    incomingSuspicious: boolean,
  ): IncidentRecord | undefined {
    if (incomingSuspicious || !canonicalKey) return undefined;

    const bucket = this.clusterIndex.get(
      IncidentStore.clusterIndexKey(canonicalKey, hazardCategory),
    );
    if (!bucket) return undefined;

    for (const candidateId of bucket) {
      const candidate = this.records.get(candidateId);
      if (
        candidate &&
        this.isEligibleMergeCandidate(candidate, canonicalKey, hazardCategory)
      ) {
        return candidate;
      }
    }

    return undefined;
  }

  /**
   * Inserts a new incident or merges it into a matching verified cluster when deduplication invariants hold.
   */
  addOrMerge(
    incident: IncidentRecord,
    canonicalKey: string | null,
    hazardCategory: string,
  ): { record: IncidentRecord; merged: boolean } {
    const existing = canAttemptMerge(incident, canonicalKey)
      ? this.findMergeCandidate(canonicalKey, hazardCategory, false)
      : undefined;

    if (!existing) {
      this.records.set(incident.id, incident);
      this.meta.set(incident.id, { canonicalKey, hazardCategory });
      this.addClusterIndexEntry(incident.id, canonicalKey, hazardCategory);
      return { record: incident, merged: false };
    }

    const mergedRecord = mergeIncidentRecords(existing, incident);
    this.records.set(existing.id, mergedRecord);
    return { record: mergedRecord, merged: true };
  }

  /**
   * Applies an operator verification action (confirm, reject, or edit) to an existing incident.
   */
  verifyIncident(id: string, payload: VerifyAction): IncidentRecord | null {
    const existing = this.records.get(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const existingMeta = this.meta.get(id);
    const operatorNotes =
      payload.operatorNotes !== undefined
        ? cleanOperatorText(payload.operatorNotes) || null
        : existing.operatorNotes;

    if (payload.action === 'reject' || payload.action === 'confirm') {
      const resolved = resolveSimpleVerification(
        existing,
        payload.action,
        operatorNotes,
        now,
      );
      this.records.set(id, resolved);
      this.syncClusterIndexAfterVerify(
        id,
        existingMeta,
        existingMeta,
        resolved,
      );
      return resolved;
    }

    const { updated, nextCanonicalKey } = applyOperatorEdit(
      existing,
      payload.edits ?? {},
      existingMeta?.canonicalKey ?? null,
      operatorNotes,
      now,
    );
    const nextMeta: StoredMeta = {
      canonicalKey: nextCanonicalKey,
      hazardCategory: existingMeta?.hazardCategory ?? 'general',
    };
    this.records.set(id, updated);
    this.meta.set(id, nextMeta);
    this.syncClusterIndexAfterVerify(id, existingMeta, nextMeta, updated);
    return updated;
  }

  clear(): void {
    this.epoch += 1;
    this.records.clear();
    this.meta.clear();
    this.clusterIndex.clear();
  }

  getSimulateStatus(): { index: number; total: number; completed: boolean } {
    return {
      index: this.simulateIndex,
      total: SIMULATE_NIGHT_MESSAGES.length,
      completed: this.simulateIndex >= SIMULATE_NIGHT_MESSAGES.length,
    };
  }

  resetSimulate(): { index: number; total: number; completed: boolean } {
    this.epoch += 1;
    this.simulateIndex = 0;
    return this.getSimulateStatus();
  }

  nextSimulateEvent(): SimulateNightEvent | null {
    if (this.simulateIndex >= SIMULATE_NIGHT_MESSAGES.length) {
      return null;
    }
    const event = SIMULATE_NIGHT_MESSAGES[this.simulateIndex];
    this.simulateIndex += 1;
    return event;
  }
}

export const incidentStore = new IncidentStore();
