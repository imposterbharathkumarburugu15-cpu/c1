import type { Coordinates } from './schemas.js';

export const SECTOR_BOUNDS = {
  minLat: 21.45,
  maxLat: 23.15,
  minLng: 87.2,
  maxLng: 89.05,
  name: 'Coastal & Deltaic Bengal Flood/Cyclone Sector',
} as const;

export interface GazetteerPlace {
  canonicalKey: string;
  name: string;
  district: string;
  coordinates: Coordinates;
  aliases: string[];
}

export const GAZETTEER_PLACES: ReadonlyArray<GazetteerPlace> = [
  {
    canonicalKey: 'salt-lake-sector-v',
    name: 'Salt Lake Sector V',
    district: 'North 24 Parganas',
    coordinates: { lat: 22.5726, lng: 88.4339 },
    aliases: [
      'salt lake sector v',
      'salt lake sector 5',
      'sector v',
      'sector 5',
      'salt lake',
      'saltlake',
      'bidhannagar',
      'विधाननगर',
      'सॉल्ट लेक',
      'সল্ট লেক',
      'সল্টলেক',
      'বিধাননগর',
    ],
  },
  {
    canonicalKey: 'howrah-station',
    name: 'Howrah Station',
    district: 'Howrah',
    coordinates: { lat: 22.5839, lng: 88.3426 },
    aliases: [
      'howrah station',
      'howrah jn',
      'howrah bridge',
      'howrah',
      'haora',
      'हावड़ा स्टेशन',
      'हावड़ा',
      'হাওড়া স্টেশন',
      'হাওড়া',
      'হাওড়ায়',
    ],
  },
  {
    canonicalKey: 'park-circus',
    name: 'Park Circus',
    district: 'Kolkata',
    coordinates: { lat: 22.5432, lng: 88.3654 },
    aliases: ['park circus', 'park circus 7 point', 'पार्क सर्कस', 'পার্ক সার্কাস'],
  },
  {
    canonicalKey: 'gariahat',
    name: 'Gariahat',
    district: 'Kolkata',
    coordinates: { lat: 22.5177, lng: 88.3654 },
    aliases: [
      'gariahat',
      'gariahat crossing',
      'गरियाहाट',
      'গড়িয়াহাট',
      'গড়িয়াহাটে',
    ],
  },
  {
    canonicalKey: 'ballygunge',
    name: 'Ballygunge',
    district: 'Kolkata',
    coordinates: { lat: 22.528, lng: 88.3659 },
    aliases: [
      'ballygunge',
      'ballygunge station',
      'baliganj',
      'बालीगंज',
      'বালিগঞ্জ',
    ],
  },
  {
    canonicalKey: 'jadavpur',
    name: 'Jadavpur',
    district: 'Kolkata',
    coordinates: { lat: 22.4955, lng: 88.3709 },
    aliases: [
      'jadavpur',
      'jadavpur 8b',
      'jadabpur',
      'जादवपुर',
      'যাদবপুর',
      'যাদবপুরে',
    ],
  },
  {
    canonicalKey: 'behala',
    name: 'Behala',
    district: 'Kolkata',
    coordinates: { lat: 22.4981, lng: 88.3111 },
    aliases: [
      'behala',
      'behala chowrasta',
      'behala sakherbazar',
      'बेहाला',
      'বেহালা',
      'বেহালায়',
    ],
  },
  {
    canonicalKey: 'tollygunge',
    name: 'Tollygunge',
    district: 'Kolkata',
    coordinates: { lat: 22.4987, lng: 88.3454 },
    aliases: ['tollygunge', 'tollyganj', 'taliganj', 'टॉलीगंज', 'টালিগঞ্জ'],
  },
  {
    canonicalKey: 'sealdah',
    name: 'Sealdah',
    district: 'Kolkata',
    coordinates: { lat: 22.567, lng: 88.3702 },
    aliases: [
      'sealdah',
      'sealdah station',
      'sialdah',
      'सियालदह',
      'শিয়ালদহ',
      'শিয়ালদা',
    ],
  },
  {
    canonicalKey: 'dum-dum',
    name: 'Dum Dum',
    district: 'North 24 Parganas',
    coordinates: { lat: 22.622, lng: 88.4197 },
    aliases: ['dum dum', 'dumdum', 'nagerbazar', 'दमदम', 'দমদম', 'দমদমে'],
  },
  {
    canonicalKey: 'barrackpore',
    name: 'Barrackpore',
    district: 'North 24 Parganas',
    coordinates: { lat: 22.7674, lng: 88.3883 },
    aliases: ['barrackpore', 'barrackpur', 'barakpur', 'बैरकपुर', 'ব্যারাকপুর'],
  },
  {
    canonicalKey: 'canning',
    name: 'Canning',
    district: 'South 24 Parganas',
    coordinates: { lat: 22.3104, lng: 88.6579 },
    aliases: [
      'canning',
      'canning town',
      'port canning',
      'कैनिंग',
      'ক্যানিং',
      'ক্যানিংয়ে',
    ],
  },
  {
    canonicalKey: 'kakdwip',
    name: 'Kakdwip',
    district: 'South 24 Parganas',
    coordinates: { lat: 21.876, lng: 88.1853 },
    aliases: ['kakdwip', 'kakdweep', 'काकद्वीप', 'কাকদ্বীপ', 'কাকদ্বীপে'],
  },
  {
    canonicalKey: 'gosaba',
    name: 'Gosaba',
    district: 'South 24 Parganas',
    coordinates: { lat: 22.1652, lng: 88.8079 },
    aliases: [
      'gosaba',
      'sundarbans',
      'sundarban',
      'गोसाबा',
      'सुंदरबन',
      'গোসাবা',
      'সুন্দরবন',
      'গোসাবায়',
    ],
  },
  {
    canonicalKey: 'sagar-island',
    name: 'Sagar Island',
    district: 'South 24 Parganas',
    coordinates: { lat: 21.6524, lng: 88.0753 },
    aliases: [
      'sagar island',
      'gangasagar',
      'गंगासागर',
      'सागर द्वीप',
      'সাগর দ্বীপ',
      'গঙ্গাসাগর',
    ],
  },
  {
    canonicalKey: 'digha',
    name: 'Digha',
    district: 'Purba Medinipur',
    coordinates: { lat: 21.6266, lng: 87.5074 },
    aliases: ['digha', 'old digha', 'new digha', 'दीघा', 'দিঘা', 'দিঘায়'],
  },
  {
    canonicalKey: 'contai',
    name: 'Contai',
    district: 'Purba Medinipur',
    coordinates: { lat: 21.7781, lng: 87.7517 },
    aliases: ['contai', 'kanthi', 'कांथी', 'কাঁথি'],
  },
  {
    canonicalKey: 'haldia',
    name: 'Haldia',
    district: 'Purba Medinipur',
    coordinates: { lat: 22.0667, lng: 88.0698 },
    aliases: ['haldia', 'haldia port', 'हल्दिया', 'হলদিয়া', 'হলদিয়ায়'],
  },
  {
    canonicalKey: 'basirhat',
    name: 'Basirhat',
    district: 'North 24 Parganas',
    coordinates: { lat: 22.6574, lng: 88.8942 },
    aliases: ['basirhat', 'boshirhat', 'बशीरहाट', 'বসিরহাট'],
  },
  {
    canonicalKey: 'hasnabad',
    name: 'Hasnabad',
    district: 'North 24 Parganas',
    coordinates: { lat: 22.5736, lng: 88.9182 },
    aliases: ['hasnabad', 'hingalganj', 'हसनाबाद', 'হাসনাবাদ'],
  },
  {
    canonicalKey: 'diamond-harbour',
    name: 'Diamond Harbour',
    district: 'South 24 Parganas',
    coordinates: { lat: 22.1927, lng: 88.1895 },
    aliases: [
      'diamond harbour',
      'diamond harbor',
      'डायमंड हार्बर',
      'ডায়মন্ড হারবার',
    ],
  },
  {
    canonicalKey: 'uluberia',
    name: 'Uluberia',
    district: 'Howrah',
    coordinates: { lat: 22.4694, lng: 88.1072 },
    aliases: ['uluberia', 'उलुबेरिया', 'উলুবেড়িয়া'],
  },
  {
    canonicalKey: 'kalyani',
    name: 'Kalyani',
    district: 'Nadia',
    coordinates: { lat: 22.9751, lng: 88.4345 },
    aliases: ['kalyani', 'कल्याणी', 'কল্যাণী'],
  },
  {
    canonicalKey: 'vidyasagar-setu',
    name: 'Vidyasagar Setu',
    district: 'Kolkata',
    coordinates: { lat: 22.5567, lng: 88.3282 },
    aliases: [
      'vidyasagar setu',
      '2nd hooghly bridge',
      'second hooghly bridge',
      'विद्यासागर सेतु',
      'বিদ্যাসাগর সেতু',
    ],
  },
  {
    canonicalKey: 'babughat',
    name: 'Babughat',
    district: 'Kolkata',
    coordinates: { lat: 22.5675, lng: 88.3401 },
    aliases: ['babughat', 'babu ghat', 'बाबूघाट', 'বাবুঘাট'],
  },
  {
    canonicalKey: 'kharagpur',
    name: 'Kharagpur',
    district: 'Paschim Medinipur',
    coordinates: { lat: 22.346, lng: 87.232 },
    aliases: ['kharagpur', 'खड़गपुर', 'খড়গপুর'],
  },
  {
    canonicalKey: 'midnapore-town',
    name: 'Midnapore Town',
    district: 'Paschim Medinipur',
    coordinates: { lat: 22.4257, lng: 87.3199 },
    aliases: [
      'midnapore town',
      'midnapore',
      'medinipur',
      'मेदिनीपुर',
      'মেদিনীপুর',
    ],
  },
  {
    canonicalKey: 'tamluk',
    name: 'Tamluk',
    district: 'Purba Medinipur',
    coordinates: { lat: 22.2994, lng: 87.9219 },
    aliases: ['tamluk', 'तमलुक', 'তমলুক'],
  },
  {
    canonicalKey: 'baruipur',
    name: 'Baruipur',
    district: 'South 24 Parganas',
    coordinates: { lat: 22.3596, lng: 88.4317 },
    aliases: ['baruipur', 'बारुईपुर', 'বারুইপুর'],
  },
  {
    canonicalKey: 'sonarpur',
    name: 'Sonarpur',
    district: 'South 24 Parganas',
    coordinates: { lat: 22.4441, lng: 88.4237 },
    aliases: ['sonarpur', 'सोनारपुर', 'সোনারপুর'],
  },
  {
    canonicalKey: 'kalighat',
    name: 'Kalighat',
    district: 'Kolkata',
    coordinates: { lat: 22.5203, lng: 88.342 },
    aliases: ['kalighat', 'कालीघाट', 'কালীঘাট'],
  },
  {
    canonicalKey: 'shyambazar',
    name: 'Shyambazar',
    district: 'Kolkata',
    coordinates: { lat: 22.6012, lng: 88.3736 },
    aliases: ['shyambazar', 'shambazar', 'श्यामबाजार', 'শ্যামবাজার'],
  },
];

interface AliasEntry {
  alias: string;
  place: GazetteerPlace;
  isAscii: boolean;
}

const SORTED_ALIASES: AliasEntry[] = GAZETTEER_PLACES.flatMap((place) =>
  place.aliases.map((alias) => ({
    alias: alias.toLowerCase(),
    place,
    isAscii:
      alias.length > 0 &&
      [...alias].every((ch) => (ch.codePointAt(0) ?? 0) <= 0x7f),
  })),
).sort((a, b) => b.alias.length - a.alias.length);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const VAGUE_LOCATION_WORDS: ReadonlySet<string> = new Set([
  'my house',
  'our house',
  'near house',
  'near my house',
  'my home',
  'our home',
  'house',
  'home',
  'here',
  'there',
  'near here',
  'near there',
  'nearby',
  'outside',
  'inside',
  'somewhere',
  'unknown',
  'unspecified',
  'not known',
  'missing',
  'na',
  'n/a',
  'none',
  'null',
  'undefined',
  'big tree',
  'big banyan tree',
  'banyan tree',
  'tree',
  'beside water tank',
  'near water tank',
  'water tank',
  'near road',
  'main road',
  'road',
  'street',
  'roof',
  'terrace',
  'ground floor',
  'first floor',
  'floor',
  'my area',
  'local area',
  'area',
  'ghar',
  'mera ghar',
  'mere ghar',
  'hamara ghar',
  'hamare ghar',
  'ghar ke bahar',
  'bari',
  'amar bari',
  'amader bari',
  'barir samne',
  'ghor',
  'amar ghor',
]);

const VAGUE_LOCATION_FILLER_TOKENS = new Set([
  'my',
  'our',
  'the',
  'a',
  'an',
  'this',
  'that',
  'near',
  'beside',
  'behind',
  'opposite',
  'outside',
  'inside',
  'at',
  'in',
  'on',
  'by',
  'from',
  'to',
  'big',
  'small',
  'old',
  'new',
  'banyan',
  'tree',
  'house',
  'home',
  'here',
  'there',
  'nearby',
  'somewhere',
  'unknown',
  'unspecified',
  'missing',
  'na',
  'none',
  'null',
  'undefined',
  'water',
  'tank',
  'road',
  'main',
  'street',
  'roof',
  'terrace',
  'ground',
  'first',
  'floor',
  'local',
  'area',
  'ghar',
  'mera',
  'mere',
  'hamara',
  'hamare',
  'ke',
  'bahar',
  'paas',
  'pass',
  'bari',
  'amar',
  'amader',
  'barir',
  'samne',
  'kache',
  'ghor',
  'ghorer',
]);

function matchesAlias(normalizedText: string, entry: AliasEntry): boolean {
  const escaped = escapeRegex(entry.alias);
  if (entry.isAscii) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'i');
    return re.test(normalizedText);
  }
  const re = new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`,
    'u',
  );
  return re.test(normalizedText);
}

export function isVagueLocation(value: string | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;

  // Never reject real places in GAZETTEER_PLACES.
  if (lookupVerifiedLocation(trimmed)) {
    return false;
  }

  const normalized = trimmed
    .toLowerCase()
    .replace(/^[\s.,;:!?'"()-]+|[\s.,;:!?'"()-]+$/g, '')
    .replace(/\s+/g, ' ');
  if (!normalized) return true;

  if (VAGUE_LOCATION_WORDS.has(normalized)) {
    return true;
  }

  const strippedPrefix = normalized.replace(
    /^(?:(?:near|beside|behind|opposite|outside|inside|at|in|on|by|from|to|the|a|an)\s+)+/,
    '',
  );
  if (VAGUE_LOCATION_WORDS.has(strippedPrefix)) {
    return true;
  }

  const tokens = normalized.split(/[\s,/]+/).filter(Boolean);
  return (
    tokens.length > 0 &&
    tokens.every((tok) => VAGUE_LOCATION_FILLER_TOKENS.has(tok))
  );
}

export function textContainsPlaceAlias(
  text: string,
  placeNameOrKey: string,
): boolean {
  const normalizedText = text.trim().toLowerCase();
  const needle = placeNameOrKey.trim().toLowerCase();
  if (!normalizedText || !needle) return false;

  const place = GAZETTEER_PLACES.find(
    (p) =>
      p.canonicalKey.toLowerCase() === needle ||
      p.name.toLowerCase() === needle ||
      p.aliases.some((alias) => alias.toLowerCase() === needle),
  );
  if (!place) return false;

  return SORTED_ALIASES.some(
    (entry) =>
      entry.place.canonicalKey === place.canonicalKey &&
      matchesAlias(normalizedText, entry),
  );
}

export interface VerifiedLocationMatch {
  location: string;
  coordinates: Coordinates;
  canonicalKey: string;
}

export function lookupVerifiedLocation(
  text: string,
): VerifiedLocationMatch | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;

  for (const entry of SORTED_ALIASES) {
    if (matchesAlias(normalized, entry)) {
      return {
        location: entry.place.name,
        coordinates: { ...entry.place.coordinates },
        canonicalKey: entry.place.canonicalKey,
      };
    }
  }
  return null;
}

export function verifyLocationName(name: string | null): {
  location: string | null;
  locationVerified: boolean;
  coordinates: Coordinates | null;
  canonicalKey: string | null;
} {
  if (!name || !name.trim()) {
    return {
      location: null,
      locationVerified: false,
      coordinates: null,
      canonicalKey: null,
    };
  }

  const trimmed = name.trim();
  const match = lookupVerifiedLocation(trimmed);
  if (match) {
    return {
      location: match.location,
      locationVerified: true,
      coordinates: match.coordinates,
      canonicalKey: match.canonicalKey,
    };
  }

  if (isVagueLocation(trimmed)) {
    return {
      location: null,
      locationVerified: false,
      coordinates: null,
      canonicalKey: null,
    };
  }

  return {
    location: trimmed,
    locationVerified: false,
    coordinates: null,
    canonicalKey: null,
  };
}
