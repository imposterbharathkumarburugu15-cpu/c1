import type { UrgencyLevel } from '../../shared/index.js';

// Exclude shared Danda punctuation (\u0964-\u0965) used in both Devanagari and Bengali scripts.
export const DEVANAGARI_RE = /[\u0900-\u0963\u0966-\u097F]/g;
export const BENGALI_RE = /[\u0980-\u09FF]/g;

export const HINGLISH_MARKERS = new Set([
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

export const BANGLISH_MARKERS = new Set([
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

export const ENGLISH_CONTENT_MARKERS = new Set([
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

export const VAGUE_LOCATION_TOKENS = new Set([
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

export const WORD_NUMBERS: Readonly<Record<string, number>> = {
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

/**
 * Latin-script negation tokens. "nobody", "no one" and "none" were added
 * after reviewer probes: the bare "no" token cannot match inside the single
 * word "nobody", so "nobody is hurt at Howrah" used to rate Critical.
 */
const NEGATION_TOKENS =
  'no\\s+one|nobody|nothing|none\\s+of\\s+(?:the|all|these|those)|none|without|neither|nor|not|no|zero|kono|koi';

const NEGATED_INJURY_TARGETS =
  'injur(?:y|ies|ed)|bleeding|blood|khoon|rokto|roktopat|fracture[ds]?|broken|unconscious|fainted|behosh|burns?|burned|burnt|hurt|wound(?:s|ed)?|ghayal|ahoto|chot';

/**
 * One negation governs a coordinated injury list inside the same clause
 * ("no one injured or bleeding", "no bleeding nor burns", "no bleeding and
 * no burns"), but a bare "and" does NOT continue the negation: "Nobody hurt
 * and 2 people bleeding" reports a genuine casualty after the conjunction.
 * Only "or", "nor", and "and no" extend the negated list.
 *
 * Global flag: only use via String.matchAll (which clones the regex).
 */
export const NEGATED_INJURY_RE = new RegExp(
  `\\b(?:${NEGATION_TOKENS})\\s+(?:\\w+\\s+){0,2}(?:${NEGATED_INJURY_TARGETS})\\b` +
    `(?:\\s*(?:or|nor|,?\\s*and\\s+no)\\s+(?:\\w+\\s+){0,1}(?:${NEGATED_INJURY_TARGETS})\\b){0,3}` +
    `|\\b(?:kono\\s+chot\\s+(?:lagenni|nei)|koi\\s+ghayal\\s+nahi|rokto\\s+nei)\\b`,
  'gi',
);

/**
 * Native-script (Devanagari and Bengali) negation around an injury mention.
 * JS word boundaries (\b) are ASCII-based and meaningless around Indic
 * script runs, so boundaries are enforced with lookbehind/lookahead guards:
 * a negation token must not sit inside a longer Indic word. The danda
 * (U+0964/0965) is excluded from the guard so a sentence-final negator
 * still matches. Indic languages place the negator AFTER the noun
 * ("ahoto nei", "ghayal nahin"), so both directions match:
 * negation-then-injury and injury-then-negation.
 */
const INDIC_NEGATION_WORDS = 'नहीं|नही|ना|कोई|बिना|নেই|না|কোনো|কেউ|ছাড়া';
const NATIVE_INJURY_WORDS =
  'ঘায়েল|আহত|চোট|রক্তপাত|রক্ত|অজ্ঞান|পোড়া|घायल|चोट|खून|बेहोश|अज्ञान|घाव|झुलस';
const LATIN_INJURY_WORDS =
  'injur|bleed|burn|hurt|wound|fracture|chot|ghayal|ahoto|rokto|khoon|behosh';
const ALL_INJURY_WORDS = `${NATIVE_INJURY_WORDS}|${LATIN_INJURY_WORDS}`;
export const NEGATED_INJURY_NATIVE_RE = new RegExp(
  `(?<![\\u0900-\\u0963\\u0966-\\u097F\\u0980-\\u09FF])(?:${INDIC_NEGATION_WORDS})(?![\\u0900-\\u0963\\u0966-\\u097F\\u0980-\\u09FF])\\s*(?:\\S+\\s*){0,2}(?:${ALL_INJURY_WORDS})|` +
    `(?:${ALL_INJURY_WORDS})\\s*(?:\\S+\\s*){0,2}(?<![\\u0900-\\u0963\\u0966-\\u097F\\u0980-\\u09FF])(?:${INDIC_NEGATION_WORDS})(?![\\u0900-\\u0963\\u0966-\\u097F\\u0980-\\u09FF])`,
  'gi',
);

/**
 * Clause boundary tokens that end a negation's scope. A negation only
 * suppresses an injury mention when both sit in the SAME clause, so a
 * comma, full stop, danda (।/॥), or a contrastive conjunction
 * ("but", "lekin", "kintu", "tobe", "now", ...) cuts the scope. This
 * replaces the former fixed-character window, which let "No injuries
 * but man is bleeding badly" negate a genuinely critical report.
 *
 * Only use via String.matchAll (which clones the regex); never call
 * .test() or .exec() on it directly because the /g flag mutates
 * lastIndex.
 */
export const CLAUSE_BREAK_RE =
  /[,;.!?।॥]|\b(?:but|however|though|although|now|then|magar|lekin|kintu|ab)\b|लेकिन|मगर|किन्त|पर|কিন্ত|তবে|এখন/gi;

const SEVERE_INJURY_TYPES = new Set([
  'bleeding',
  'unconscious',
  'fracture',
  'injured',
]);

function hasSevereInjurySignal(injuries: string[] | null): boolean {
  return (
    injuries !== null &&
    injuries.some((injury) => SEVERE_INJURY_TYPES.has(injury))
  );
}

export const INJURY_RULES: ReadonlyArray<{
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

export const RESOURCE_RULES: ReadonlyArray<{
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
export const TRAPPED_RE =
  /(?:\btrapped\b|\bstranded\b|\bstuck\b|\bphase\b|\bphasa\b|फंसे|आटके|আটকে|atke|rescue\s+us)/i;
const CRITICAL_FLOOD_RE =
  /(?:chest-deep|rising\s+rapidly|embankment|tidal\s+surge|বাঁধ\s+ভেঙে|तेज\s+तूफान|rescue\s+boat|नाव|নৌকা|🆘)/i;
const HIGH_WATER_OR_MEDICAL_RE =
  /(?:water\s+entering|water\s+rising|kamar\s+tak|কোমর\s+সমান|पानी\s+भर\s+गया|बिजली\s+चली\s+गई|urgent\s+oxygen|generator\s+backup|dialysis)/i;
const LOW_INQUIRY_RE =
  /(?:asking\s+if|is\s+open\s+tonight|status\s+update|status\s+check|halka\s+brishti|drain\s+clean|receding\s+slowly)/i;
const MEDIUM_DISRUPTION_RE =
  /(?:tree\s+fell|tree\s+gir|road\s+blocked|rasta\s+bondho|waterlogged|जमा|জল\s+জমে|ration|राशन|khana|khabar|drinking\s+water|पीने\s+का\s+पानी|পানীয়\s+জল|ত্রিপল|dawai)/i;

export interface UrgencyContext {
  text: string;
  injuries: string[] | null;
  hasTrapped: boolean;
}

export interface UrgencyRule {
  urgency: UrgencyLevel;
  matches: (ctx: UrgencyContext) => boolean;
  reason: (location: string | null) => string;
}

export const URGENCY_RULES: ReadonlyArray<UrgencyRule> = [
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
