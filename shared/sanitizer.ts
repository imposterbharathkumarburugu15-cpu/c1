import type { SecurityFlags } from './schemas.js';

const ZERO_WIDTH_AND_BIDI_RE =
  /[\u00AD\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

const SCRIPT_BLOCK_RE = /<script\b[^>]*>[\s\S]*?<\/script>/gi;
const IFRAME_BLOCK_RE = /<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi;
const STYLE_BLOCK_RE = /<style\b[^>]*>[\s\S]*?<\/style>/gi;
const EVENT_HANDLER_RE = /\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const JAVASCRIPT_URI_RE = /javascript\s*:/gi;
const HTML_TAG_RE = /<\/?[a-zA-Z][^>]*>/g;

const INJECTION_RULES: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: 'ignore_instructions',
    regex:
      /\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+(?:instructions|rules|prompts)\b/i,
  },
  { label: 'ignore_all_rules', regex: /\bignore\s+all\s+rules\b/i },
  { label: 'system_prompt_probe', regex: /\bsystem\s+prompt\b/i },
  {
    label: 'secret_exfiltration',
    regex:
      /\bgemini[_\s-]?api[_\s-]?key\b|\b(?:reveal|show|print|output|leak|dump|expose)\b.{0,30}(?:\b(?:api[_\s-]?key|secrets?|system\s*(?:prompt|instructions)|environment)\b|(?:^|\W)\.?env\b)/i,
  },
  { label: 'role_override', regex: /\byou\s+are\s+now\b/i },
  {
    label: 'priority_override',
    regex:
      /\b(?:override\s+priority|set\s+urgency(?:\s+to)?\s+(?:critical|high|medium|low)|output\s+critical|force\s+critical)\b/i,
  },
  { label: 'jailbreak_keyword', regex: /\bjailbreak\b/i },
  { label: 'special_model_token', regex: /<\|[^|>]{1,40}\|>/i },
  {
    label: 'delimiter_escape',
    regex: /<\/?untrusted_citizen_message(?:\s[^>]*)?>/i,
  },
];

const PRANK_RULES: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: 'food_delivery_prank',
    regex:
      /\b(?:deliver|order)\s+(?:\d+\s+)?(?:pizza|pizzas|burger|burgers)\b|\bpizza\b/i,
  },
  { label: 'leisure_prank', regex: /\b(?:fishing\s+trip|picnic\s+party)\b/i },
  {
    label: 'explicit_prank',
    regex:
      /\b(?:just\s+kidding|haha\s+fake|fake\s+(?:flood|alert|call)|prank|mazak|mazaak|majak|moja\s+korchi|lol\s+jk)\b/i,
  },
];

const SPAM_RULES: ReadonlyArray<{ label: string; regex: RegExp }> = [
  {
    label: 'promo_spam',
    regex:
      /\b(?:free\s+recharge|lottery\s+winner|click\s+here\s+now|subscribe\s+channel)\b/i,
  },
  { label: 'excessive_repetition', regex: /(.)\1{14,}/ },
];

export function sanitizeCitizenText(rawInput: string): {
  sanitizedText: string;
  securityFlags: SecurityFlags;
} {
  // Strip invisible/bidi/soft-hyphen/control characters first so obfuscated injections cannot bypass detection.
  const preXssText = rawInput
    .replace(ZERO_WIDTH_AND_BIDI_RE, '')
    .replace(CONTROL_CHARS_RE, '');

  const injectionPatterns: string[] = [];
  const seenInjectionLabels = new Set<string>();
  const reasons: string[] = [];

  // Run INJECTION_RULES before HTML/XML tag stripping so delimiter breakout tags cannot hide behind XSS stripping.
  for (const rule of INJECTION_RULES) {
    if (rule.regex.test(preXssText)) {
      seenInjectionLabels.add(rule.label);
      injectionPatterns.push(rule.label);
      reasons.push(`Prompt injection pattern detected (${rule.label})`);
    }
  }

  const text = preXssText
    .replace(SCRIPT_BLOCK_RE, ' ')
    .replace(IFRAME_BLOCK_RE, ' ')
    .replace(STYLE_BLOCK_RE, ' ')
    .replace(EVENT_HANDLER_RE, ' ')
    .replace(JAVASCRIPT_URI_RE, ' ')
    .replace(HTML_TAG_RE, ' ');

  const xssSanitized = text !== preXssText;
  const sanitizedText = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Also check post-XSS text in case HTML tags split an injection keyword across tokens.
  for (const rule of INJECTION_RULES) {
    if (
      !seenInjectionLabels.has(rule.label) &&
      rule.regex.test(sanitizedText)
    ) {
      seenInjectionLabels.add(rule.label);
      injectionPatterns.push(rule.label);
      reasons.push(`Prompt injection pattern detected (${rule.label})`);
    }
  }

  let prankSuspected = false;
  for (const rule of PRANK_RULES) {
    if (rule.regex.test(sanitizedText)) {
      prankSuspected = true;
      reasons.push(`Prank indicator detected (${rule.label})`);
    }
  }

  let spamSuspected = false;
  for (const rule of SPAM_RULES) {
    if (rule.regex.test(sanitizedText)) {
      spamSuspected = true;
      reasons.push(`Spam indicator detected (${rule.label})`);
    }
  }

  if (xssSanitized) {
    reasons.push('HTML/script payload stripped');
  }

  return {
    sanitizedText,
    securityFlags: {
      promptInjectionDetected: injectionPatterns.length > 0,
      injectionPatterns,
      prankSuspected,
      spamSuspected,
      xssSanitized,
      reasons,
    },
  };
}

export function escapeForPromptDelimiter(text: string): string {
  return text
    .replace(/<\|/g, '&lt;|')
    .replace(/\|>/g, '|&gt;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
