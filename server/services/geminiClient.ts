import {
  LLMExtractionOutputSchema,
  type LLMExtractionOutput,
} from '../../shared/index.js';
import { buildExtractorPrompt } from '../prompts/registry.js';

const GEMINI_TIMEOUT_MS = 8000;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

/** Shape of the Gemini generateContent response we consume. */
interface GeminiHttpResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
}

/** Extracts and validates the model text from a successful HTTP response. */
function extractCandidateText(payload: GeminiHttpResponse): string | null {
  return payload?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

/** Parses and schema-validates the model's JSON output. */
function parseModelJson(
  rawText: string,
): { ok: true; data: LLMExtractionOutput } | { ok: false; reason: string } {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(stripJsonFences(rawText));
  } catch {
    return { ok: false, reason: 'Gemini returned invalid JSON' };
  }
  const validated = LLMExtractionOutputSchema.safeParse(parsedJson);
  if (!validated.success) {
    return {
      ok: false,
      reason: 'Gemini output failed strict schema validation',
    };
  }
  return { ok: true, data: validated.data };
}

/** Posts the guarded extraction prompt to the Gemini REST endpoint. */
function postGeminiRequest(
  endpoint: string,
  apiKey: string,
  systemInstruction: string,
  userPrompt: string,
): Promise<Response> {
  return fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  });
}

/** Reads the HTTP response and returns either the candidate text or a failure reason. */
async function readGeminiCandidateText(
  response: Response,
): Promise<{ ok: true; rawText: string } | { ok: false; reason: string }> {
  if (!response.ok) {
    return { ok: false, reason: `Gemini HTTP ${response.status}` };
  }
  const payload = (await response.json()) as GeminiHttpResponse;
  const rawText = extractCandidateText(payload);
  if (!rawText) {
    return { ok: false, reason: 'Gemini returned empty content' };
  }
  return { ok: true, rawText };
}

export async function extractWithGemini(
  maskedSanitizedText: string,
): Promise<
  | { ok: true; data: LLMExtractionOutput; durationMs: number }
  | { ok: false; reason: string; durationMs: number }
> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      reason: 'GEMINI_API_KEY not configured',
      durationMs: 0,
    };
  }

  const start = Date.now();
  const model = getGeminiModel();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const { systemInstruction, userPrompt } =
    buildExtractorPrompt(maskedSanitizedText);

  try {
    const response = await postGeminiRequest(
      endpoint,
      apiKey,
      systemInstruction,
      userPrompt,
    );

    const durationMs = Date.now() - start;
    const candidate = await readGeminiCandidateText(response);
    if (!candidate.ok) {
      return { ok: false, reason: candidate.reason, durationMs };
    }

    const parsed = parseModelJson(candidate.rawText);
    if (!parsed.ok) {
      return { ok: false, reason: parsed.reason, durationMs };
    }
    return { ok: true, data: parsed.data, durationMs };
  } catch (err) {
    const durationMs = Date.now() - start;
    const message =
      err instanceof Error && err.name === 'TimeoutError'
        ? 'Gemini request timed out'
        : 'Gemini request failed';
    return { ok: false, reason: message, durationMs };
  }
}
