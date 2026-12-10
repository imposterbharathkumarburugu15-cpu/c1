import {
  SIMULATE_NIGHT_MESSAGES,
  type IncidentRecord,
  type QueueStats,
  type SimulateNightEvent,
  type VerifyAction,
} from '../../shared/index.js';
import {
  URGENCY_RANK,
  applyOperatorEdit,
  canAttemptMerge,
  cleanOperatorText,
  computePriorityScore,
  hasVerifiedLocation,
  isSuspicious,
  mergeIncidentRecords,
  resolveSimpleVerification,
} from './incidentHelpers.js';
export { computePriorityScore };

interface StoredMeta {
  canonicalKey: string | null;
  hazardCategory: string;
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
