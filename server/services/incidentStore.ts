import {
  SIMULATE_NIGHT_MESSAGES,
  maskPII,
  sanitizeCitizenText,
  verifyLocationName,
  type ExtractedIncidentFields,
  type IncidentRecord,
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

interface StoredMeta {
  canonicalKey: string | null;
  hazardCategory: string;
}

export class IncidentStore {
  private readonly records = new Map<string, IncidentRecord>();
  private readonly meta = new Map<string, StoredMeta>();
  private simulateIndex = 0;
  private epoch = 0;

  getEpoch(): number {
    return this.epoch;
  }

  getAllSorted(): IncidentRecord[] {
    return Array.from(this.records.values()).sort((a, b) => {
      const rankDiff = URGENCY_RANK[b.extracted.urgency] - URGENCY_RANK[a.extracted.urgency];
      if (rankDiff !== 0) return rankDiff;
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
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

  findMergeCandidate(
    canonicalKey: string | null,
    hazardCategory: string,
    incomingSuspicious: boolean,
  ): IncidentRecord | undefined {
    if (incomingSuspicious || !canonicalKey) return undefined;

    for (const candidate of this.records.values()) {
      if (candidate.verificationStatus === 'rejected') continue;
      if (isSuspicious(candidate)) continue;
      if (!candidate.extracted.location || !candidate.extracted.locationVerified) continue;
      if (!candidate.extracted.coordinates) continue;

      const candidateMeta = this.meta.get(candidate.id);
      if (!candidateMeta || candidateMeta.canonicalKey !== canonicalKey) continue;
      if (candidateMeta.hazardCategory !== hazardCategory) continue;

      return candidate;
    }

    return undefined;
  }

  addOrMerge(
    incident: IncidentRecord,
    canonicalKey: string | null,
    hazardCategory: string,
  ): { record: IncidentRecord; merged: boolean } {
    const canTryMerge =
      incident.extracted.location !== null &&
      incident.extracted.locationVerified === true &&
      incident.extracted.coordinates !== null &&
      canonicalKey !== null &&
      !isSuspicious(incident) &&
      incident.verificationStatus !== 'rejected';

    const existing = canTryMerge
      ? this.findMergeCandidate(canonicalKey, hazardCategory, false)
      : undefined;

    if (!existing) {
      this.records.set(incident.id, incident);
      this.meta.set(incident.id, { canonicalKey, hazardCategory });
      return { record: incident, merged: false };
    }

    const existingRank = URGENCY_RANK[existing.extracted.urgency];
    const incomingRank = URGENCY_RANK[incident.extracted.urgency];
    const nextUrgency =
      incomingRank > existingRank ? incident.extracted.urgency : existing.extracted.urgency;

    const mergedInjuries =
      existing.extracted.injuries || incident.extracted.injuries
        ? Array.from(
            new Set([
              ...(existing.extracted.injuries ?? []),
              ...(incident.extracted.injuries ?? []),
            ]),
          )
        : null;

    const mergedResources = Array.from(
      new Set([...existing.extracted.resourcesNeeded, ...incident.extracted.resourcesNeeded]),
    );

    const mergedPeople =
      existing.extracted.peopleCount !== null && incident.extracted.peopleCount !== null
        ? Math.max(existing.extracted.peopleCount, incident.extracted.peopleCount)
        : existing.extracted.peopleCount ?? incident.extracted.peopleCount;

    const nextScore = Math.min(
      100,
      Math.max(existing.priorityScore, incident.priorityScore) + 2,
    );

    const verificationReasons = Array.from(
      new Set([...existing.verificationReasons, ...incident.verificationReasons]),
    );

    const nextMergedCount = existing.mergedCount + 1;
    const mergedTrace = incident.pipelineTrace.map((stage) =>
      stage.agent === 'Deduper'
        ? {
            ...stage,
            summary: `Merged into cluster ${existing.clusterId} (count=${nextMergedCount})`,
          }
        : stage,
    );

    const mergedRecord: IncidentRecord = {
      ...existing,
      updatedAt: new Date().toISOString(),
      extracted: {
        ...existing.extracted,
        urgency: nextUrgency,
        peopleCount: mergedPeople,
        injuries: mergedInjuries,
        resourcesNeeded: mergedResources,
        confidence: Math.max(existing.extracted.confidence, incident.extracted.confidence),
      },
      priorityScore: nextScore,
      needsVerification: existing.needsVerification || incident.needsVerification,
      verificationReasons,
      mergedCount: nextMergedCount,
      mergedSources: [...existing.mergedSources, ...incident.mergedSources],
      suggestedPlan:
        incomingRank > existingRank ? incident.suggestedPlan : existing.suggestedPlan,
      pipelineTrace: mergedTrace,
    };

    this.records.set(existing.id, mergedRecord);
    return { record: mergedRecord, merged: true };
  }

  verifyIncident(id: string, payload: VerifyAction): IncidentRecord | null {
    const existing = this.records.get(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const operatorNotes =
      payload.operatorNotes !== undefined
        ? cleanOperatorText(payload.operatorNotes) || null
        : existing.operatorNotes;

    if (payload.action === 'reject') {
      const rejected: IncidentRecord = {
        ...existing,
        updatedAt: now,
        verificationStatus: 'rejected',
        needsVerification: false,
        operatorNotes,
      };
      this.records.set(id, rejected);
      return rejected;
    }

    if (payload.action === 'confirm') {
      const confirmed: IncidentRecord = {
        ...existing,
        updatedAt: now,
        verificationStatus: 'confirmed',
        needsVerification: false,
        operatorNotes,
      };
      this.records.set(id, confirmed);
      return confirmed;
    }

    const edits = payload.edits ?? {};
    const nextExtracted: ExtractedIncidentFields = { ...existing.extracted };
    let nextCanonicalKey = this.meta.get(id)?.canonicalKey ?? null;

    if (edits.location !== undefined) {
      if (edits.location === null || !edits.location.trim()) {
        nextExtracted.location = null;
        nextExtracted.locationVerified = false;
        nextExtracted.coordinates = null;
        nextCanonicalKey = null;
      } else {
        const cleanedLoc = cleanOperatorText(edits.location);
        const verified = verifyLocationName(cleanedLoc);
        nextExtracted.location = verified.location;
        nextExtracted.locationVerified = verified.locationVerified;
        nextExtracted.coordinates = verified.coordinates;
        nextCanonicalKey = verified.canonicalKey;
      }
    }

    if (edits.peopleCount !== undefined) {
      nextExtracted.peopleCount = edits.peopleCount;
    }
    if (edits.injuries !== undefined) {
      nextExtracted.injuries =
        edits.injuries && edits.injuries.length > 0
          ? edits.injuries.map((item) => cleanOperatorText(item)).filter(Boolean)
          : null;
    }
    if (edits.resourcesNeeded !== undefined) {
      nextExtracted.resourcesNeeded = edits.resourcesNeeded
        .map((item) => cleanOperatorText(item))
        .filter(Boolean);
    }
    if (edits.urgency !== undefined) {
      nextExtracted.urgency = edits.urgency;
    }
    if (edits.reason !== undefined) {
      const cleanedReason = cleanOperatorText(edits.reason);
      if (cleanedReason) nextExtracted.reason = cleanedReason;
    }

    const nextScore = computePriorityScore(nextExtracted, existing.securityFlags);
    const stillNeedsVerification =
      nextExtracted.location === null ||
      !nextExtracted.locationVerified ||
      existing.securityFlags.promptInjectionDetected ||
      existing.securityFlags.prankSuspected;

    const updated: IncidentRecord = {
      ...existing,
      updatedAt: now,
      extracted: nextExtracted,
      priorityScore: nextScore,
      verificationStatus: 'edited',
      needsVerification: stillNeedsVerification,
      verificationReasons: stillNeedsVerification
        ? existing.verificationReasons
        : [],
      operatorNotes,
    };

    const existingMeta = this.meta.get(id);
    this.records.set(id, updated);
    this.meta.set(id, {
      canonicalKey: nextCanonicalKey,
      hazardCategory: existingMeta?.hazardCategory ?? 'general',
    });
    return updated;
  }

  clear(): void {
    this.epoch += 1;
    this.records.clear();
    this.meta.clear();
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
