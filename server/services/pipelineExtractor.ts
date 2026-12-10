import {
  verifyLocationName,
  type ExtractedIncidentFields,
  type PipelineStageTrace,
  type SecurityFlags,
} from '../../shared/index.js';
import { PROMPT_VERSIONS } from '../prompts/registry.js';
import { extractWithFallback } from './fallbackPipeline.js';
import { extractWithGemini, isGeminiConfigured } from './geminiClient.js';

export interface TriageOptions {
  forceFallback?: boolean;
  /**
   * Internal-only: allows the night-shift simulator to keep stable event
   * IDs and scripted timestamps.
   */
  trustedSimulateIdentity?: boolean;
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
export async function runExtractorStage(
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
