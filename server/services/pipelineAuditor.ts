import {
  isVagueLocation,
  textContainsPlaceAlias,
  verifyLocationName,
  type AuditResult,
  type ExtractedIncidentFields,
  type PipelineStageTrace,
  type SecurityFlags,
} from '../../shared/index.js';
import { PROMPT_VERSIONS } from '../prompts/registry.js';
import { extractInjuries, extractPeopleCount } from './fallbackPipeline.js';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isAsciiText(value: string): boolean {
  return (
    value.length > 0 &&
    [...value].every((ch) => (ch.codePointAt(0) ?? 0) <= 0x7f)
  );
}

function sourceContainsUnverifiedLocation(
  maskedText: string,
  location: string,
): boolean {
  const escaped = escapeRegex(location.trim());
  if (!escaped) return false;
  if (isAsciiText(location)) {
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
export function auditExtraction(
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

/**
 * Runs the Auditor stage immediately after extraction so fabricated fields
 * never reach Prioritizer, Planner, or Deduper.
 */
export function runAuditorStage(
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

/**
 * Collects human-verification reasons from security flags, extraction confidence, and audit results.
 */
export function collectVerificationReasons(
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
