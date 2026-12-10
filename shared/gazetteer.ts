import type { Coordinates } from './schemas.js';
import {
  SECTOR_BOUNDS,
  GAZETTEER_PLACES,
  type GazetteerPlace,
} from './gazetteerData.js';
export { SECTOR_BOUNDS, GAZETTEER_PLACES, type GazetteerPlace };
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
