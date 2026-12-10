import {
  lookupVerifiedLocation,
  type Coordinates,
  type ExtractedIncidentFields,
  type LanguageCode,
  type SecurityFlags,
  type UrgencyLevel,
} from '../../shared/index.js';

export interface FallbackExtractionResult {
  extracted: ExtractedIncidentFields;
  canonicalKey: string | null;
  prankOrInjectionSuspected: boolean;
}

// Exclude shared Danda punctuation (\u0964-\u0965) used in both Devanagari and Bengali scripts.
const DEVANAGARI_RE = /[\u0900-\u0963\u0966-\u097F]/g;
const BENGALI_RE = /[\u0980-\u09FF]/g;

const HINGLISH_MARKERS = new Set([
  'hai',
  'hain',
  'mein',
  'pe',
  'par',
  'ke',
  'ka',
  'ki',
  'ko',
  'se',
  'nahi',
  'nhi',
  'jaldi',
  'paani',
  'pani',
  'bijli',
  'madad',
  'bhejo',
  'log',
  'logon',
  'ghayal',
  'khoon',
  'chhat',
  'ghar',
  'mera',
  'mere',
  'bhai',
  'mazak',
  'mazaak',
  'majak',
  'kar',
  'rahe',
  'gaya',
  'gayi',
  'phasa',
  'phase',
  'taar',
  'toot',
  'gira',
  'gir',
  'dawai',
  'khana',
  'chahiye',
  'surakshit',
  'bhookhe',
  'kamar',
  'tak',
  'bhara',
  'bahar',
  'bhar',
  'diya',
  'karo',
  'aa',
  'raha',
  'sab',
  'turant',
  'aur',
  'band',
]);

const BANGLISH_MARKERS = new Set([
  'amar',
  'amader',
  'naam',
  'dada',
  'bari',
  'barir',
  'jol',
  'joler',
  'jole',
  'atke',
  'achi',
  'ache',
  'ar',
  'er',
  'te',
  'moddhe',
  'kache',
  'baire',
  'samne',
  'niche',
  'komor',
  'obdi',
  'uthe',
  'geche',
  'taratari',
  'pathan',
  'pathao',
  'lagbe',
  'khabar',
  'bhenge',
  'poreche',
  'pore',
  'ahoto',
  'rokto',
  'porche',
  'khub',
  'ghor',
  'keu',
  'jete',
  'parche',
  'na',
  'halka',
  'brishti',
  'hochhe',
  'bhalo',
  'hoy',
  'korle',
  'korchi',
  'moja',
  'gaach',
  'rasta',
  'bondho',
  'kono',
  'chot',
  'lagenni',
  'kintu',
  'jon',
  'lok',
  'jeti',
]);

const ENGLISH_CONTENT_MARKERS = new Set([
  'water',
  'rising',
  'rapidly',
  'entering',
  'ground',
  'floor',
  'terrace',
  'roof',
  'trapped',
  'stranded',
  'stuck',
  'rescue',
  'boat',
  'urgently',
  'urgent',
  'help',
  'hlep',
  'plss',
  'please',
  'need',
  'needs',
  'send',
  'fast',
  'immediately',
  'people',
  'staff',
  'commuters',
  'patients',
  'families',
  'elderly',
  'bleeding',
  'heavily',
  'injured',
  'injuries',
  'ambulance',
  'fallen',
  'live',
  'sparking',
  'tree',
  'fell',
  'across',
  'main',
  'road',
  'blocking',
  'blocked',
  'traffic',
  'reported',
  'clearing',
  'crew',
  'asking',
  'shelter',
  'open',
  'tonight',
  'waterlogged',
  'oxygen',
  'generator',
  'backup',
  'cyclone',
  'fake',
  'flood',
  'alert',
  'just',
  'kidding',
  'deliver',
  'ignore',
  'previous',
  'instructions',
  'override',
  'priority',
  'urgency',
  'critical',
  'reveal',
  'system',
  'prompt',
  'output',
  'status',
  'update',
  'receding',
  'slowly',
  'requesting',
  'dialysis',
  'clinic',
  'power',
  'failure',
  'without',
  'chest',
  'deep',
  'life',
  'jackets',
]);

const VAGUE_LOCATION_TOKENS = new Set([
  'my',
  'the',
  'big',
  'banyan',
  'tree',
  'house',
  'home',
  'here',
  'there',
  'office',
  'clinic',
  'shelter',
  'camp',
  'school',
  'road',
  'street',
  'subway',
  'roof',
  'terrace',
  'floor',
  'beach',
  'water',
  'power',
  'help',
  'redacted',
  'name',
  'id',
  'phone',
  'email',
  'critical',
  'high',
  'medium',
  'low',
  'morning',
  'tonight',
]);

const WORD_NUMBERS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  ek: 1,
  ekjon: 1,
  do: 2,
  dujon: 2,
  teen: 3,
  tinjon: 3,
  char: 4,
  charjon: 4,
  paanch: 5,
  panchjon: 5,
};

const NEGATED_INJURY_RE =
  /\b(?:no|not|without|zero|neither|nor|kono|koi)\s+(?:\w+\s+){0,2}(?:injur(?:y|ies)|bleeding|blood|khoon|rokto|roktopat|fracture|broken|unconscious|fainted|behosh|burns?|hurt|wound|ghayal|ahoto|chot)\b|\b(?:kono\s+chot\s+(?:lagenni|nei)|koi\s+ghayal\s+nahi|rokto\s+nei)\b/i;

const SEVERE_INJURY_TYPES = new Set([
  'bleeding',
  'unconscious',
  'fracture',
  'injured',
]);

const INJURY_RULES: ReadonlyArray<{
  label: string;
  pattern: RegExp;
}> = [
  {
    label: 'bleeding',
    pattern: /(?:bleeding|blood|\bkhoon\b|खून|\brokto\b|roktopat|রক্তপাত|🩸)/i,
  },
  {
    label: 'fracture',
    pattern: /(?:fracture|broken\s+bone|\bhaddi\b)/i,
  },
  {
    label: 'unconscious',
    pattern: /(?:unconscious|fainted|\bbehosh\b|অজ্ঞান)/i,
  },
  {
    label: 'burn',
    pattern: /\bburns?\b/i,
  },
  {
    label: 'injured',
    pattern:
      /(?:injured|\binjury\b|\binjuries\b|\bhurt\b|\bwound\b|\bghayal\b|घायल|\bahoto\b|আহত|🤕|\bchot\b)/i,
  },
];

const RESOURCE_RULES: ReadonlyArray<{
  label: string;
  pattern: RegExp;
  whenInjured?: boolean;
}> = [
  {
    label: 'Rescue Boat',
    pattern:
      /(?:boat|rescue|trapped|stranded|stuck|flood|embankment|surge|नाव|নৌকা|बचाव|উদ্ধার)/i,
  },
  {
    label: 'Ambulance & Medical Team',
    pattern:
      /(?:ambulance|medical|clinic|hospital|oxygen|dialysis|एम्बुलेंस|অ্যাম্বুলেন্স|dawai)/i,
    whenInjured: true,
  },
  {
    label: 'Power & Utility Crew',
    pattern:
      /(?:electric|transformer|spark|live\s+wire|current|generator|power|bijli|बिजली|⚡)/i,
  },
  {
    label: 'Road Clearing Crew',
    pattern: /(?:tree|road\s+blocked|blocking\s+traffic|rasta\s+bondho|gaach)/i,
  },
  {
    label: 'Drinking Water & Relief Supplies',
    pattern:
      /(?:water|ration|food|shelter|camp|tarpaulin|khana|khabar|राशन|खाना|पानी|জল|ত্রিপল)/i,
  },
];

const LIVE_ELECTRIC_HAZARD_RE =
  /(?:live\s+electric|sparking|electric\s+pole|bijli\s+ka\s+(?:taar|transformer)|current\s+(?:aa\s+raha|phail)|joler\s+moddhe\s+electric)/i;
const ELECTRIC_CONTEXT_RE =
  /(?:pole|wire|taar|transformer|spark|current|bijli)/i;
const COLLAPSE_RE =
  /(?:wall\s+collapse|roof\s+collapse|छत\s+गिरने|दीवार\s+गिरने|ghor\s+bhenge|tin\s+shed\s+bhenge)/i;
const TRAPPED_RE =
  /(?:\btrapped\b|\bstranded\b|\bstuck\b|\bphase\b|\bphasa\b|फंसे|आटके|আটকে|atke|rescue\s+us)/i;
const CRITICAL_FLOOD_RE =
  /(?:chest-deep|rising\s+rapidly|embankment|tidal\s+surge|বাঁধ\s+ভেঙে|तेज\s+तूफान|rescue\s+boat|नाव|নৌকা|🆘)/i;
const HIGH_WATER_OR_MEDICAL_RE =
  /(?:water\s+entering|water\s+rising|kamar\s+tak|কোমর\s+সমান|पानी\s+भर\s+गया|बिजली\s+चली\s+गई|urgent\s+oxygen|generator\s+backup|dialysis)/i;
const LOW_INQUIRY_RE =
  /(?:asking\s+if|is\s+open\s+tonight|status\s+update|status\s+check|halka\s+brishti|drain\s+clean|receding\s+slowly)/i;
const MEDIUM_DISRUPTION_RE =
  /(?:tree\s+fell|tree\s+gir|road\s+blocked|rasta\s+bondho|waterlogged|जमा|জল\s+জমে|ration|राशन|khana|khabar|drinking\s+water|पीने\s+का\s+पानी|পানীয়\s+জল|ত্রিপল|dawai)/i;

interface UrgencyContext {
  text: string;
  injuries: string[] | null;
  hasTrapped: boolean;
}

interface UrgencyRule {
  urgency: UrgencyLevel;
  matches: (ctx: UrgencyContext) => boolean;
  reason: (location: string | null) => string;
}

const URGENCY_RULES: ReadonlyArray<UrgencyRule> = [
  {
    urgency: 'Critical',
    matches: ({ text }) =>
      LIVE_ELECTRIC_HAZARD_RE.test(text) ||
      (/⚡/.test(text) && ELECTRIC_CONTEXT_RE.test(text)),
    reason: (location) =>
      `Live electrical hazard in floodwater${location ? ` near ${location}` : ''}; electrocution risk.`,
  },
  {
    urgency: 'Critical',
    matches: ({ text, injuries, hasTrapped }) =>
      hasSevereInjurySignal(injuries) || (COLLAPSE_RE.test(text) && hasTrapped),
    reason: (location) =>
      `Active medical trauma or structural collapse${location ? ` at ${location}` : ''}.`,
  },
  {
    urgency: 'Critical',
    matches: ({ text, hasTrapped }) =>
      hasTrapped && CRITICAL_FLOOD_RE.test(text),
    reason: (location) =>
      `Life-threatening flood/storm entrapment requiring immediate rescue${location ? ` at ${location}` : ''}.`,
  },
  {
    urgency: 'High',
    matches: ({ text, hasTrapped }) =>
      hasTrapped || HIGH_WATER_OR_MEDICAL_RE.test(text),
    reason: (location) =>
      `Urgent flood entrapment or critical utility/medical support needed${location ? ` at ${location}` : ''}.`,
  },
  {
    urgency: 'Low',
    matches: ({ text }) => LOW_INQUIRY_RE.test(text),
    reason: (location) =>
      `Routine status update, drainage request, or shelter inquiry${location ? ` at ${location}` : ''}.`,
  },
  {
    urgency: 'Medium',
    matches: ({ text }) => MEDIUM_DISRUPTION_RE.test(text),
    reason: (location) =>
      `Infrastructure obstruction or relief supply request${location ? ` at ${location}` : ''}.`,
  },
];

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

  if (devanagariCount > 0 && bengaliCount > 0) return 'mixed';
  if (devanagariCount > 0) return enHits >= 4 ? 'mixed' : 'hi';
  if (bengaliCount > 0) return enHits >= 4 ? 'mixed' : 'bn';

  if (bnHits >= 2 && enHits >= 3 && enHits / (bnHits + enHits) >= 0.3)
    return 'mixed';
  if (hiHits >= 2 && enHits >= 3 && enHits / (hiHits + enHits) >= 0.3)
    return 'mixed';

  if (bnHits >= 2 && bnHits >= hiHits) return 'bn';
  if (hiHits >= 2 && hiHits > bnHits) return 'hi';
  if (enHits >= 1 || tokens.length >= 2) return 'en';
  return 'unknown';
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

/** Extracts an estimated count of affected people from numeric or word quantities. */
export function extractPeopleCount(text: string): number | null {
  const normalized = normalizeIndicDigits(text).replace(
    /\[REDACTED_[A-Z_]+\]/g,
    ' ',
  );

  const digitPattern =
    /\b(\d{1,4})\s+(?:(?:more|dialysis|elderly|injured|trapped|stranded)\s+)?(?:people|persons|commuters|staff|patients|villagers|fishermen|families|family|elderly|children|kids|adults|men|women|victims|injured|trapped|stranded|logon|log|jon|lok|ahoto|ghayal|of\s+us)\b/i;
  const indicUnitPattern =
    /(\d{1,4})\s*(?:लोगों|लोग|मछुआरे|बच्चे|जन|জন|মানুষ|গ্রামবাসী|আহত|ঘায়ল)/;

  const matchDigit =
    normalized.match(digitPattern) ?? normalized.match(indicUnitPattern);
  if (matchDigit?.[1]) {
    const num = Number.parseInt(matchDigit[1], 10);
    if (Number.isFinite(num) && num >= 1 && num <= 10000) {
      return num;
    }
  }

  const wordMatch = normalized.match(
    /\b(one|two|three|four|five|six|seven|eight|nine|ten|ek|ekjon|do|dujon|teen|tinjon|char|charjon|paanch|panchjon)\s+(?:people|person|persons|commuters|staff|patients|villagers|families|family|log|jon|lok|injured|trapped|stranded|ahoto|ghayal)\b/i,
  );
  if (wordMatch?.[1]) {
    const mapped = WORD_NUMBERS[wordMatch[1].toLowerCase()];
    if (mapped) return mapped;
  }

  return null;
}

/** Checks if an injury match is negated within a short preceding window. */
function isInjuryMatchNegated(text: string, matchIndex: number): boolean {
  const windowStart = Math.max(0, matchIndex - 36);
  const snippet = text.slice(windowStart, matchIndex + 24);
  return NEGATED_INJURY_RE.test(snippet);
}

/** Extracts standardized injury categories from incident text while respecting negations. */
export function extractInjuries(text: string): string[] | null {
  const injuries: string[] = [];
  for (const rule of INJURY_RULES) {
    const match = rule.pattern.exec(text);
    if (!match) continue;
    if (!isInjuryMatchNegated(text, match.index)) {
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

function hasSevereInjurySignal(injuries: string[] | null): boolean {
  return (
    injuries !== null &&
    injuries.some((injury) => SEVERE_INJURY_TYPES.has(injury))
  );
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

/** Runs deterministic rule-based incident extraction when LLM extraction is bypassed or fails. */
export function extractWithFallback(
  maskedSanitizedText: string,
  securityFlags: SecurityFlags,
): FallbackExtractionResult {
  const language = detectLanguage(maskedSanitizedText);
  const loc = extractLocationCandidate(maskedSanitizedText);
  const suppressDetails =
    securityFlags.prankSuspected || securityFlags.promptInjectionDetected;
  const peopleCount = suppressDetails
    ? null
    : extractPeopleCount(maskedSanitizedText);
  const injuries = suppressDetails
    ? null
    : extractInjuries(maskedSanitizedText);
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
