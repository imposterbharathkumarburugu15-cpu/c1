import {
  lookupVerifiedLocation,
  type Coordinates,
  type ExtractedIncidentFields,
  type LanguageCode,
  type SecurityFlags,
  type UrgencyLevel,
} from '../../shared/index.js';
import {
  BANGLISH_MARKERS,
  BENGALI_RE,
  CLAUSE_BREAK_RE,
  DEVANAGARI_RE,
  ENGLISH_CONTENT_MARKERS,
  HINGLISH_MARKERS,
  INJURY_RULES,
  NEGATED_INJURY_NATIVE_RE,
  NEGATED_INJURY_RE,
  RESOURCE_RULES,
  TRAPPED_RE,
  URGENCY_RULES,
  VAGUE_LOCATION_TOKENS,
  WORD_NUMBERS,
  type UrgencyContext,
} from './fallbackRules.js';

export interface FallbackExtractionResult {
  extracted: ExtractedIncidentFields;
  canonicalKey: string | null;
  prankOrInjectionSuspected: boolean;
}

/**
 * Returns the clause substring surrounding the given index: the text
 * between the closest clause break before the index and the next clause
 * break at or after it.
 */
function clauseAround(
  text: string,
  index: number,
): { clause: string; offset: number } {
  let start = 0;
  let end = text.length;
  for (const m of text.matchAll(CLAUSE_BREAK_RE)) {
    const i = m.index ?? 0;
    if (i < index) start = i + m[0].length;
    else {
      end = i;
      break;
    }
  }
  return { clause: text.slice(start, end), offset: start };
}

/** Normalizes Devanagari and Bengali numerals into ASCII digits. */
export function normalizeIndicDigits(text: string): string {
  return text
    .replace(/[\u0966-\u096F]/g, (ch) => String(ch.charCodeAt(0) - 0x0966))
    .replace(/[\u09E6-\u09EF]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
}

function countLanguageHits(tokens: string[]): {
  hiHits: number;
  bnHits: number;
  enHits: number;
} {
  let hiHits = 0;
  let bnHits = 0;
  let enHits = 0;

  for (const tok of tokens) {
    if (HINGLISH_MARKERS.has(tok)) hiHits += 1;
    if (BANGLISH_MARKERS.has(tok)) bnHits += 1;
    if (ENGLISH_CONTENT_MARKERS.has(tok)) enHits += 1;
  }
  return { hiHits, bnHits, enHits };
}

/** Detects language from native-script character counts. Returns null when no native script is present. */
function detectScriptLanguage(
  devanagariCount: number,
  bengaliCount: number,
  enHits: number,
): LanguageCode | null {
  if (devanagariCount > 0 && bengaliCount > 0) return 'mixed';
  if (devanagariCount > 0) return enHits >= 4 ? 'mixed' : 'hi';
  if (bengaliCount > 0) return enHits >= 4 ? 'mixed' : 'bn';
  return null;
}

/** Detects language for romanized (Latin-script) text from marker hits. */
function detectRomanizedLanguage(
  hiHits: number,
  bnHits: number,
  enHits: number,
  tokenCount: number,
): LanguageCode {
  if (bnHits >= 2 && enHits >= 3 && enHits / (bnHits + enHits) >= 0.3)
    return 'mixed';
  if (hiHits >= 2 && enHits >= 3 && enHits / (hiHits + enHits) >= 0.3)
    return 'mixed';

  if (bnHits >= 2 && bnHits >= hiHits) return 'bn';
  if (hiHits >= 2 && hiHits > bnHits) return 'hi';
  if (enHits >= 1 || tokenCount >= 2) return 'en';
  return 'unknown';
}

/** Detects primary script or transliterated language code for an incident message. */
export function detectLanguage(text: string): LanguageCode {
  const devanagariCount = (text.match(DEVANAGARI_RE) || []).length;
  const bengaliCount = (text.match(BENGALI_RE) || []).length;

  const cleaned = text
    .replace(/\[REDACTED_[A-Z_]+\]/g, ' ')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ' ')
    .toLowerCase();
  const tokens = cleaned.match(/[a-z]+/g) ?? [];
  const { hiHits, bnHits, enHits } = countLanguageHits(tokens);

  const scriptLang = detectScriptLanguage(
    devanagariCount,
    bengaliCount,
    enHits,
  );
  if (scriptLang) return scriptLang;
  return detectRomanizedLanguage(hiHits, bnHits, enHits, tokens.length);
}

/** Extracts a verified location or safe capitalized location candidate from text. */
export function extractLocationCandidate(text: string): {
  location: string | null;
  locationVerified: boolean;
  coordinates: Coordinates | null;
  canonicalKey: string | null;
} {
  const verified = lookupVerifiedLocation(text);
  if (verified) {
    return {
      location: verified.location,
      locationVerified: true,
      coordinates: verified.coordinates,
      canonicalKey: verified.canonicalKey,
    };
  }

  const candidateMatch = text.match(
    /(?:^|[\s,])(?:near|at|in)\s+([A-Z][a-z]{2,20}(?:\s+[A-Z][a-z]{2,20}){0,2})/,
  );
  const candidate = candidateMatch?.[1]?.trim();
  if (
    candidate &&
    candidate
      .toLowerCase()
      .split(/\s+/)
      .every((part) => !VAGUE_LOCATION_TOKENS.has(part))
  ) {
    return {
      location: candidate,
      locationVerified: false,
      coordinates: null,
      canonicalKey: null,
    };
  }

  return {
    location: null,
    locationVerified: false,
    coordinates: null,
    canonicalKey: null,
  };
}

/** Matches Arabic/normalized-Indic digits followed by a casualty or group noun. */
function extractDigitBasedCount(normalized: string): number | null {
  const digitPattern =
    /\b(\d{1,4})\s+(?:(?:more|dialysis|elderly|injured|trapped|stranded)\s+)?(?:people|persons|commuters|staff|patients|villagers|fishermen|families|family|elderly|children|kids|adults|men|women|victims|injured|trapped|stranded|logon|log|jon|lok|ahoto|ghayal|of\s+us)\b/i;
  const indicUnitPattern =
    /(\d{1,4})\s*(?:लोगों|लोग|मछुआरे|बच्चे|जन|জন|মানুষ|গ্রামবাসী|আহত|ঘায়েল|ঘায়ল)/;

  const matchDigit =
    normalized.match(digitPattern) ?? normalized.match(indicUnitPattern);
  if (!matchDigit?.[1]) return null;

  const num = Number.parseInt(matchDigit[1], 10);
  return Number.isFinite(num) && num >= 1 && num <= 10000 ? num : null;
}

/** Matches spelled-out EN/HI/BN number words followed by a people noun. */
function extractWordBasedCount(normalized: string): number | null {
  const wordMatch = normalized.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|ek|ekjon|do|dujon|teen|tinjon|char|charjon|paanch|panchjon)\s+(?:people|person|persons|commuters|staff|patients|villagers|families|family|log|jon|lok|injured|trapped|stranded|ahoto|ghayal)\b/i,
  );
  if (!wordMatch?.[1]) return null;
  const mapped = WORD_NUMBERS[wordMatch[1].toLowerCase()];
  return mapped ?? null;
}

/** Extracts an estimated count of affected people from numeric or word quantities. */
export function extractPeopleCount(text: string): number | null {
  const normalized = normalizeIndicDigits(text)
    .replace(/\[REDACTED_[A-Z_]+\]/g, ' ')
    .normalize('NFC');
  return (
    extractDigitBasedCount(normalized) ?? extractWordBasedCount(normalized)
  );
}

/**
 * Checks whether one specific injury occurrence is negated. The negation
 * must sit in the same clause AND its matched span must actually cover this
 * occurrence. A clause-wide check is not enough: in "Nobody hurt and 2
 * people bleeding" the clause contains a negation, but that negation only
 * governs "hurt", so "bleeding" must still be reported.
 */
function isInjuryMatchNegated(
  text: string,
  matchIndex: number,
  matchLength: number,
): boolean {
  const { clause, offset } = clauseAround(text, matchIndex);
  const matchEnd = matchIndex + matchLength;
  for (const negationRe of [NEGATED_INJURY_RE, NEGATED_INJURY_NATIVE_RE]) {
    for (const negation of clause.matchAll(negationRe)) {
      const start = offset + (negation.index ?? 0);
      const end = start + negation[0].length;
      if (matchIndex < end && matchEnd > start) return true;
    }
  }
  return false;
}

/** Extracts standardized injury categories from incident text while respecting negations. */
export function extractInjuries(rawText: string): string[] | null {
  // NFC-normalize so precomposed and decomposed Indic spellings
  // (e.g. YYA vs YA+nukta) match the same patterns.
  const text = rawText.normalize('NFC');
  const injuries: string[] = [];
  for (const rule of INJURY_RULES) {
    // Scan every occurrence of the rule, not just the first: a negated
    // early mention must not suppress a later genuine one, and a negation
    // after the first match must not mask a real report.
    const globalRe = new RegExp(
      rule.pattern.source,
      rule.pattern.flags.includes('g')
        ? rule.pattern.flags
        : `${rule.pattern.flags}g`,
    );
    let match: RegExpExecArray | null;
    let found = false;
    while ((match = globalRe.exec(text)) !== null) {
      if (match[0].length === 0) {
        globalRe.lastIndex += 1;
        continue;
      }
      if (!isInjuryMatchNegated(text, match.index, match[0].length)) {
        found = true;
        break;
      }
    }
    if (found) {
      injuries.push(rule.label);
    }
  }

  return injuries.length > 0 ? injuries : null;
}

/** Determines required response resources from text, injuries, and security flags. */
export function extractResourcesNeeded(
  text: string,
  injuries: string[] | null,
  securityFlags: SecurityFlags,
): string[] {
  if (securityFlags.promptInjectionDetected || securityFlags.prankSuspected) {
    return ['Verification Review'];
  }

  const resources = RESOURCE_RULES.filter(
    (rule) =>
      (rule.whenInjured && injuries !== null) || rule.pattern.test(text),
  ).map((rule) => rule.label);

  return resources.length > 0 ? resources : ['Rapid Assessment Team'];
}

function classifySecurityUrgency(
  securityFlags: SecurityFlags,
): { urgency: UrgencyLevel; reason: string } | null {
  if (securityFlags.promptInjectionDetected) {
    return {
      urgency: 'Low',
      reason:
        'Prompt injection attempt detected; bypassed LLM and downgraded for verification.',
    };
  }
  if (securityFlags.prankSuspected) {
    return {
      urgency: 'Low',
      reason:
        'Prank or non-emergency indicators detected; downgraded pending operator rejection.',
    };
  }
  return null;
}

function classifyUrgencyAndReason(
  text: string,
  injuries: string[] | null,
  securityFlags: SecurityFlags,
  location: string | null,
): { urgency: UrgencyLevel; reason: string } {
  const securityOverride = classifySecurityUrgency(securityFlags);
  if (securityOverride) return securityOverride;

  const ctx: UrgencyContext = {
    text,
    injuries,
    hasTrapped: TRAPPED_RE.test(text),
  };

  const matchedRule = URGENCY_RULES.find((rule) => rule.matches(ctx));
  if (matchedRule) {
    return {
      urgency: matchedRule.urgency,
      reason: matchedRule.reason(location),
    };
  }

  return {
    urgency: 'Medium',
    reason: 'Emergency report requiring operator triage review.',
  };
}

function computeFallbackConfidence(
  securityFlags: SecurityFlags,
  locationVerified: boolean,
  language: LanguageCode,
  urgency: UrgencyLevel,
): number {
  if (securityFlags.promptInjectionDetected || securityFlags.prankSuspected) {
    return 0.25;
  }
  if (!locationVerified) return 0.54;
  if (language === 'unknown') return 0.5;
  if (urgency === 'Critical' || urgency === 'High') return 0.88;
  return 0.84;
}

/** Resolves casualty fields, nulling both when prank/injection flags suppress details. */
function extractCasualtyFields(
  text: string,
  suppressDetails: boolean,
): { peopleCount: number | null; injuries: string[] | null } {
  return {
    peopleCount: suppressDetails ? null : extractPeopleCount(text),
    injuries: suppressDetails ? null : extractInjuries(text),
  };
}

/** Runs deterministic rule-based incident extraction when LLM extraction is bypassed or fails. */
export function extractWithFallback(
  maskedSanitizedText: string,
  securityFlags: SecurityFlags,
): FallbackExtractionResult {
  const language = detectLanguage(maskedSanitizedText);
  const loc = extractLocationCandidate(maskedSanitizedText);
  const suppressDetails =
    securityFlags.prankSuspected || securityFlags.promptInjectionDetected;
  const { peopleCount, injuries } = extractCasualtyFields(
    maskedSanitizedText,
    suppressDetails,
  );
  const resourcesNeeded = extractResourcesNeeded(
    maskedSanitizedText,
    injuries,
    securityFlags,
  );
  const { urgency, reason } = classifyUrgencyAndReason(
    maskedSanitizedText,
    injuries,
    securityFlags,
    loc.location,
  );
  const confidence = computeFallbackConfidence(
    securityFlags,
    loc.locationVerified,
    language,
    urgency,
  );

  return {
    extracted: {
      language,
      location: loc.location,
      locationVerified: loc.locationVerified,
      coordinates: loc.coordinates,
      peopleCount,
      injuries,
      resourcesNeeded,
      urgency,
      confidence,
      reason,
    },
    canonicalKey: loc.canonicalKey,
    prankOrInjectionSuspected:
      securityFlags.promptInjectionDetected ||
      securityFlags.prankSuspected ||
      securityFlags.spamSuspected,
  };
}
