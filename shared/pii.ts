import type { PIIMaskingMetadata, PIIType } from './schemas.js';

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const AADHAAR_RE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g;
const PAN_RE = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const PHONE_RE =
  /(?<!\d)(?:\+91[ \t-]?|0)?(?:[6-9]\d{9}|[6-9]\d{4}[ \t-]\d{5}|[6-9]\d{2}[ \t-]\d{3}[ \t-]\d{4}|[6-9]\d{3}[ \t-]\d{3}[ \t-]\d{3})(?!\d)/g;

const SELF_INTRO_RE =
  /\b([Mm]y[ \t]+[Nn]ame[ \t]+[Ii]s|[Ii][ \t]+[Aa]m|[Ii]'[Mm]|[Mm]era[ \t]+[Nn]aam|[Aa]mar[ \t]+[Nn]aam|[Tt]his[ \t]+[Ii]s)[ \t]+([A-Z][a-z]{1,20}(?:[ \t]+[A-Z][a-z]{1,20})?)/g;

// Emergency status words, prepositions, and Bengal sector place tokens that must never be masked as names.
const NON_NAME_STOPLIST = new Set([
  'trapped',
  'bleeding',
  'stuck',
  'injured',
  'drowning',
  'calling',
  'here',
  'near',
  'at',
  'in',
  'on',
  'from',
  'safe',
  'scared',
  'alone',
  'help',
  'helping',
  'flooded',
  'water',
  'station',
  'sector',
  'bridge',
  'hospital',
  'phasa',
  'phas',
  'ghayal',
  'atke',
  'bhese',
  'bimar',
  'pregnant',
  'elderly',
  'stranded',
  'missing',
  'waiting',
  'urgent',
  'emergency',
  'resident',
  'citizen',
  'reporting',
  'sending',
  'panicking',
  'salt',
  'lake',
  'howrah',
  'park',
  'circus',
  'gariahat',
  'ballygunge',
  'jadavpur',
  'behala',
  'tollygunge',
  'sealdah',
  'dum',
  'barrackpore',
  'canning',
  'kakdwip',
  'gosaba',
  'sagar',
  'island',
  'digha',
  'contai',
  'haldia',
  'basirhat',
  'hasnabad',
  'diamond',
  'harbour',
  'uluberia',
  'kalyani',
  'vidyasagar',
  'setu',
  'babughat',
  'kharagpur',
  'midnapore',
  'tamluk',
  'baruipur',
  'sonarpur',
  'bidhannagar',
  'kalighat',
  'shyambazar',
  'sundarbans',
  'kolkata',
  'bengal',
  'ward',
  'ghat',
  'road',
  'street',
  'block',
  'lane',
  'camp',
  'school',
  'roof',
  'house',
]);

/**
 * Masks self-introduced personal names ("my name is Rahul") while
 * preserving stop-listed phrases such as "I am trapped". Calls onMask
 * once per redaction so callers can track counts and PII types.
 */
function maskSelfIntroducedName(
  text: string,
  onMask: (type: PIIType) => void,
): string {
  return text.replace(
    SELF_INTRO_RE,
    (fullMatch, prefix: string, candidate: string) => {
      const tokens = candidate.trim().split(/\s+/);
      const first = tokens[0];
      if (!first || NON_NAME_STOPLIST.has(first.toLowerCase())) {
        return fullMatch;
      }

      const second = tokens[1];
      if (second && NON_NAME_STOPLIST.has(second.toLowerCase())) {
        onMask('personal_name');
        return `${prefix} [REDACTED_NAME] ${second}`;
      }

      onMask('personal_name');
      return `${prefix} [REDACTED_NAME]`;
    },
  );
}

export function maskPII(rawText: string): {
  maskedText: string;
  metadata: PIIMaskingMetadata;
} {
  let maskedText = rawText;
  let redactedCount = 0;
  const types = new Set<PIIType>();

  const replaceAndTrack = (
    pattern: RegExp,
    replacement: string,
    type: PIIType,
  ): void => {
    maskedText = maskedText.replace(pattern, () => {
      redactedCount += 1;
      types.add(type);
      return replacement;
    });
  };

  replaceAndTrack(EMAIL_RE, '[REDACTED_EMAIL]', 'email');
  replaceAndTrack(AADHAAR_RE, '[REDACTED_ID]', 'aadhaar_id');
  replaceAndTrack(PAN_RE, '[REDACTED_ID]', 'pan_id');
  replaceAndTrack(PHONE_RE, '[REDACTED_PHONE]', 'phone');
  maskedText = maskSelfIntroducedName(maskedText, (type) => {
    redactedCount += 1;
    types.add(type);
  });

  return {
    maskedText,
    metadata: {
      hasPII: redactedCount > 0,
      redactedCount,
      types: Array.from(types),
    },
  };
}
