import type {
  ExtractedIncidentFields,
  ResourceSuggestion,
  SecurityFlags,
} from '../../shared/index.js';

/**
 * Classifies the primary hazard category from masked citizen text and extracted injuries.
 */
export function classifyHazardCategory(
  text: string,
  extracted: ExtractedIncidentFields,
): string {
  if (
    /(?:live\s+electric|electric\s+pole|sparking|bijli\s+ka\s+(?:taar|transformer)|current)/i.test(
      text,
    )
  ) {
    return 'electrical';
  }
  if (/(?:tree\s+fell|tree\s+gir|road\s+blocked|rasta\s+bondho)/i.test(text)) {
    return 'road_clearance';
  }
  if (
    /(?:ration|राशन|khana|khabar|drinking\s+water|पीने\s+का\s+पानी|পানীয়\s+জল|ত্রিপল)/i.test(
      text,
    )
  ) {
    return 'relief_supplies';
  }
  if (
    extracted.injuries &&
    extracted.injuries.length > 0 &&
    !/(?:boat|flood|water|नाव|নৌকা)/i.test(text)
  ) {
    return 'medical_trauma';
  }
  if (
    /(?:flood|water|trapped|stranded|stuck|boat|embankment|cyclone|surge|जले|জল|पानी|बाँध|বাঁধ)/i.test(
      text,
    )
  ) {
    return 'flood_rescue';
  }
  return 'general';
}

interface ResourceSuggestionRule {
  teamType: string;
  resources: string[];
  rationale: string;
  matches: (maskedText: string, extracted: ExtractedIncidentFields) => boolean;
}

const RESOURCE_SUGGESTION_RULES: ReadonlyArray<ResourceSuggestionRule> = [
  {
    teamType: 'Emergency Medical Team',
    resources: ['ALS Ambulance', 'Trauma & Oxygen Kit'],
    rationale: 'Active injuries or critical medical dependency reported.',
    matches: (maskedText, extracted) =>
      (extracted.injuries !== null && extracted.injuries.length > 0) ||
      /(?:ambulance|medical|clinic|hospital|oxygen|dialysis|bleeding|fracture|unconscious|घायल|आহত|খুন|खून|রক্ত)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Power & Utility Crew',
    resources: ['Line Isolation Team', 'Portable Backup Generator'],
    rationale: 'Live electrical hazard or critical power outage reported.',
    matches: (maskedText) =>
      /(?:electric|transformer|spark|live\s+wire|current|generator|bijli|बिजली|⚡)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'NDRF Swift Water Rescue',
    resources: ['Inflatable Rescue Boat', 'Life Jackets', 'Throw Lines'],
    rationale:
      'Victims trapped or stranded in rising floodwater or coastal surge.',
    matches: (maskedText) =>
      /(?:boat|rescue|trapped|stranded|stuck|flood|embankment|surge|नाव|নৌকা|फंसे|আটকে|phase)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Municipal Road & Debris Crew',
    resources: ['Chainsaw Unit', 'Traffic Clearance Team'],
    rationale: 'Fallen tree or debris blocking emergency access route.',
    matches: (maskedText) =>
      /(?:tree|road\s+blocked|blocking\s+traffic|rasta\s+bondho|gaach)/i.test(
        maskedText,
      ),
  },
  {
    teamType: 'Relief & Shelter Logistics',
    resources: ['Drinking Water Cans', 'Dry Ration Kits', 'Tarpaulin Sheets'],
    rationale: 'Shelter provisioning or relief supply request reported.',
    matches: (maskedText) =>
      /(?:water|ration|food|shelter|camp|tarpaulin|khana|khabar|राशन|खाना|पानी|জল|ত্রিপল|dawai)/i.test(
        maskedText,
      ),
  },
];

/**
 * Builds prioritized advisory dispatch suggestions for an audited incident.
 */
export function buildResourceSuggestions(
  maskedText: string,
  extracted: ExtractedIncidentFields,
  securityFlags: SecurityFlags,
): ResourceSuggestion[] {
  if (
    securityFlags.promptInjectionDetected ||
    securityFlags.prankSuspected ||
    securityFlags.spamSuspected
  ) {
    return [
      {
        priority: 1,
        teamType: 'Control Room Verification Desk',
        resources: ['Manual Callback / Channel Audit'],
        rationale:
          'Flagged as suspected prank, spam, or prompt injection; requires human review.',
        requiresOperatorApproval: true,
      },
    ];
  }

  const suggestions: ResourceSuggestion[] = [];
  let priority = 1;

  for (const rule of RESOURCE_SUGGESTION_RULES) {
    if (rule.matches(maskedText, extracted)) {
      suggestions.push({
        priority: priority++,
        teamType: rule.teamType,
        resources: rule.resources,
        rationale: rule.rationale,
        requiresOperatorApproval: true,
      });
    }
  }

  if (suggestions.length === 0) {
    suggestions.push({
      priority: 1,
      teamType: 'Control Room Verification Desk',
      resources: ['Ward Volunteer Check'],
      rationale:
        'Routine or ambiguous report; verify location and situation details.',
      requiresOperatorApproval: true,
    });
  }

  return suggestions;
}
