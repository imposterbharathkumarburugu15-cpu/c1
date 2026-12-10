# CrisisSense — System Design & Architecture Specification

> **Decision-Support Prototype Disclaimer:** CrisisSense is an advisory emergency triage prototype for the **Coastal & Deltaic Bengal Flood/Cyclone Sector** (`21.45°–23.15° N`, `87.20°–89.05° E`). It is not an official emergency dispatch service, never auto-dispatches units, and requires explicit human operator verification (`requiresOperatorApproval: true`) before action.

---

## Executive Summary & Module Inventory

CrisisSense processes noisy, multilingual citizen distress messages (English, Hindi Devanagari, Hinglish, Bengali script, Banglish, and code-mixed text with typos and emojis) through a **guarded 5-agent triage pipeline** (`Extractor -> Prioritizer -> Deduper -> Planner -> Auditor`). Its core architectural thesis is **safety by construction**: probabilistic LLM extraction (`Gemini REST`) is strictly fenced between deterministic pre-LLM hygiene/privacy gates and deterministic post-extraction grounding, scoring, deduplication, and advisory planning.

| Layer | File Path | Core Symbols & Responsibility |
|---|---|---|
| **Contracts & Privacy** | [`shared/schemas.ts`](shared/schemas.ts) | Zod schemas (`TriageRequestSchema`, `LLMExtractionOutputSchema`, `IncidentRecordSchema`, `VerifyActionSchema`, `TrustMetricsReportSchema`) |
| **PII Redaction** | [`shared/pii.ts`](shared/pii.ts) | `maskPII`, `NON_NAME_STOPLIST` — redacts Indian phones, emails, Aadhaar, PAN, and self-introduced names |
| **Sanitizer & Escaping** | [`shared/sanitizer.ts`](shared/sanitizer.ts) | `sanitizeCitizenText`, `escapeForPromptDelimiter`, `INJECTION_RULES`, `PRANK_RULES`, `SPAM_RULES` |
| **Sector Gazetteer** | [`shared/gazetteer.ts`](shared/gazetteer.ts) | `SECTOR_BOUNDS`, `GAZETTEER_PLACES` (32 Bengal hubs), `lookupVerifiedLocation`, `verifyLocationName`, `isVagueLocation`, `textContainsPlaceAlias` |
| **Datasets & i18n** | [`shared/evalDataset.ts`](shared/evalDataset.ts), [`shared/simulateNight.ts`](shared/simulateNight.ts), [`shared/i18n.ts`](shared/i18n.ts) | 30-case `EVAL_DATASET`, 15-event `SIMULATE_NIGHT_MESSAGES`, full `UI_STRINGS` for `en`, `hi`, `bn` |
| **Prompt Registry** | [`server/prompts/registry.ts`](server/prompts/registry.ts) | `PROMPT_VERSIONS`, `buildExtractorPrompt`, `buildPrioritizerPrompt`, `buildDeduperPrompt`, `buildPlannerPrompt`, `buildAuditorPrompt` |
| **Gemini Client** | [`server/services/geminiClient.ts`](server/services/geminiClient.ts) | `extractWithGemini`, `isGeminiConfigured`, `getGeminiModel` (`8000ms` timeout, `temp=0.1`, JSON schema gate) |
| **Fallback NLP** | [`server/services/fallbackPipeline.ts`](server/services/fallbackPipeline.ts) | `extractWithFallback`, `normalizeIndicDigits`, `detectLanguage`, `extractLocationCandidate`, `extractPeopleCount`, `extractInjuries` |
| **5-Agent Orchestrator** | [`server/services/triagePipeline.ts`](server/services/triagePipeline.ts) | `triageMessage`, `triageBatch` (`BATCH_CONCURRENCY = 4`), `auditExtraction`, `classifyHazardCategory`, `buildResourceSuggestions` |
| **Queue & Clustering Store** | [`server/services/incidentStore.ts`](server/services/incidentStore.ts) | `IncidentStore`, `computePriorityScore`, `findMergeCandidate`, `addOrMerge`, `verifyIncident` |
| **Isolated Evaluator** | [`server/services/evaluator.ts`](server/services/evaluator.ts) | `evaluateTrustMetrics` (`deterministic` & `live` modes using an isolated `new IncidentStore()`) |
| **HTTP API & Security** | [`server/app.ts`](server/app.ts), [`server/index.ts`](server/index.ts) | `createApp`, Helmet strict CSP, CORS, `256kb` JSON cap, `/api/*` REST endpoints, static SPA serving |
| **Operator Command Desk** | [`src/App.tsx`](src/App.tsx), [`src/api/client.ts`](src/api/client.ts), [`src/components/*.tsx`](src/components/IncidentMap.tsx) | `SafetyBanner`, `IngestionPanel` (bulk + Web Speech), `SimulateNightBar`, `IncidentQueue`, `IncidentCard`, `IncidentMap`, `PipelineDrawer`, `TrustPanel` |
| **Verification Suite** | [`tests/*.test.ts`](tests/pipelineAndSafety.test.ts) | 6 Vitest test suites (32 tests) covering PII/XSS, pipeline safety, adversarial probes, API contracts, evaluator isolation, and SSR UI |

---

## 1. High-Level System Architecture

CrisisSense separates untrusted citizen ingress, deterministic security enforcement, probabilistic AI extraction, and operator verification into explicit, testable boundaries.

```mermaid
flowchart LR
    subgraph Client["Client Command Desk (React 19 + Vite, EN / HI / BN)"]
        SB["SafetyBanner (Always Visible)"]
        IP["IngestionPanel\n(Single, Bulk <= 50, Web Speech)"]
        SN["SimulateNightBar\n(15 Night-Shift Events)"]
        IQ["IncidentQueue + IncidentCard\n(Confirm / Edit / Reject)"]
        MAP["IncidentMap (Pure SVG viewBox)\nVerified Pins vs Unplotted List"]
        PD["PipelineDrawer (Accessible Modal)\n5-Stage Trace + Audit Details"]
        TP["TrustPanel\n(30-Case Isolated Eval Metrics)"]
        API_C["src/api/client.ts"]
    end

    subgraph Server["Express 4 + Helmet 8 API (server/app.ts)"]
        SEC["Helmet Strict CSP (no unsafe-inline)\nCORS + 256kb JSON Cap + Zod Validation"]
        EP["REST Routes:\n/api/health, /api/triage, /api/incidents,\n/api/incidents/:id/verify,\n/api/simulate-night/*, /api/trust-metrics"]
    end

    subgraph PreGate["Pre-Pipeline Trust Gate (shared/)"]
        SAN["sanitizeCitizenText\n(Strip ZW/Bidi, Injection & XSS Defense)"]
        PII["maskPII\n(Phone, Email, Aadhaar, PAN, Name)"]
    end

    subgraph Pipeline["5-Agent Triage Pipeline (server/services/triagePipeline.ts)"]
        EXT["1. Extractor (v1.2.0)\nPrompt Delimiter Isolation"]
        GEM["Gemini REST API (generateContent)\ntemp=0.1, 8s Timeout, Zod Gate"]
        FB["Deterministic Multilingual NLP\n(EN / HI / Hinglish / BN / Banglish)"]
        AUD["2. Auditor (v1.2.0 - Grounding Check)\nSource Text + Gazetteer Verification"]
        PRI["3. Prioritizer (v1.0.0)\n0-100 Score + Security Downgrade"]
        PLN["4. Planner (v1.0.0)\nAdvisory Plans (Approval Required)"]
        DED["5. Deduper (v1.1.0)\nCanonicalKey + Hazard Compatibility"]
    end

    subgraph State["In-Memory State & Evaluation"]
        GAZ["shared/gazetteer.ts\n(32 Bengal Places, SECTOR_BOUNDS)"]
        STORE["IncidentStore\n(Sorted Queue, Cluster Meta, Epoch Guard)"]
        EVAL["Evaluator (Isolated IncidentStore)\n30-Case EVAL_DATASET"]
    end

    IP --> API_C
    SN --> API_C
    IQ --> API_C
    TP --> API_C
    API_C --> SEC --> EP
    EP --> SAN --> PII --> EXT
    EXT -->|"Key present & no injection"| GEM
    EXT -->|"Injection / No key / Error / Timeout"| FB
    GEM -->|"Valid LLMExtractionOutputSchema"| AUD
    GEM -->|"HTTP fail / Timeout / Schema fail"| FB
    FB --> AUD
    GAZ --> AUD
    AUD --> PRI --> PLN --> DED --> STORE
    STORE -->|"Verified-only coordinates"| MAP
    STORE --> IQ
    STORE --> PD
    EP --> EVAL --> TP
```

### Key Architectural Properties

1. **Single-Origin Production Serving & Dev Proxy:** In development (`vite.config.ts`), Vite runs on port `5173` and proxies `/api/*` to Express on port `3001`. In production (`npm run build && npm start`), `resolveClientDistDir()` in `server/app.ts` serves `dist/client/` directly from Express so API and static assets share one origin (`default-src 'self'`).
2. **Epoch-Guarded Async Commits:** `IncidentStore` maintains a monotonically incrementing `epoch` (`clear()`, `resetSimulate()`). Both `triageMessage` and `triageBatch` capture `startEpoch` before awaiting Gemini network I/O and skip `addOrMerge` if `store.getEpoch() !== startEpoch`, preventing stale async extractions from repopulating a cleared queue.
3. **Zero External Runtime UI Dependencies:** `IncidentMap` computes equirectangular SVG coordinates locally from `SECTOR_BOUNDS`, and `src/index.css` uses platform font stacks (`Noto Sans Devanagari`, `Noto Sans Bengali`, system sans/mono) — zero map tile requests and zero CDN font fetches.

---

## 2. 5-Agent Pipeline Sequence & Data Contracts

### Execution Order vs. Canonical Trace Contract

A subtle, critical safety design exists in `prepareTriagedDraft()` (`server/services/triagePipeline.ts`):

- **Runtime Execution Order:** `Sanitizer/PII -> Extractor -> Auditor -> Prioritizer -> Planner -> Deduper -> IncidentStore.addOrMerge`
  - **Why:** `Auditor` runs *immediately after* `Extractor` (line 358: `// Run Auditor grounding checks before Prioritizer/Deduper so fabricated fields never propagate`) so hallucinated locations, people counts, or injuries are nulled *before* they can inflate `priorityScore`, alter `Planner` team assignments, or cause a false merge in `Deduper`.
- **Canonical Inspection Trace (`IncidentRecord.pipelineTrace`):** Emitted in logical contract order `[Extractor, Prioritizer, Deduper, Planner, Auditor]` (`server/services/triagePipeline.ts` lines 461–467) so operators inspecting `PipelineDrawer` review extraction, scoring, clustering, dispatch suggestions, and final audit outcome consistently.

```mermaid
sequenceDiagram
    autonumber
    actor Op as Operator / Citizen Feed
    participant API as Express + Zod (/api/triage)
    participant Gate as sanitizeCitizenText + maskPII
    participant Ext as Extractor (v1.2.0)
    participant Gem as Gemini REST / Fallback NLP
    participant Aud as Auditor (v1.2.0)
    participant Pri as Prioritizer (v1.0.0)
    participant Pln as Planner (v1.0.0)
    participant Ded as Deduper (v1.1.0)
    participant Store as IncidentStore

    Op->>API: POST /api/triage ({ text } or { messages[1..50] })
    API->>API: TriageRequestSchema.safeParse + 256kb limit
    loop Concurrency Pool (BATCH_CONCURRENCY = 4)
        API->>Gate: Raw citizen text (<= 2500 chars)
        Gate-->>Ext: sanitized + maskedText, securityFlags, piiMetadata
        alt promptInjectionDetected OR forceFallback OR no GEMINI_API_KEY
            Ext->>Gem: extractWithFallback(maskedText, securityFlags)
        else Clean & Gemini configured
            Ext->>Gem: POST generateContent (temp=0.1, 8s timeout, delimited prompt)
            alt HTTP !ok / Timeout / Invalid JSON / Zod fail
                Gem-->>Ext: Failure reason -> Auto-fallback to extractWithFallback()
            else Valid LLMExtractionOutputSchema
                Gem-->>Ext: Structured JSON (no coordinates field)
            end
        end
        Ext->>Aud: Candidate ExtractedIncidentFields
        Note over Aud: Executes BEFORE scoring & merging
        Aud->>Aud: Check vague loc, alias boundary, source evidence, peopleCount, injuries
        Aud-->>Pri: Grounded audited fields + AuditResult
        Pri->>Pri: Force Low (score=10) if suspicious; else computePriorityScore (0..100)
        Pri-->>Pln: Audited fields + urgency + priorityScore
        Pln->>Pln: buildResourceSuggestions (requiresOperatorApproval: true)
        Pln-->>Ded: Advisory plan + verificationReasons
        Ded->>Ded: classifyHazardCategory (electrical / road / relief / medical / flood / general)
    end
    loop Sequential in original batch order (if store.epoch == startEpoch)
        Ded->>Store: addOrMerge(record, canonicalKey, hazardCategory)
        Note over Store: Merges ONLY if locationVerified && canonicalKey && !suspicious
    end
    Store-->>API: Committed IncidentRecord[] + QueueStats
    API-->>Op: 200 JSON { incidents, stats, mode }
```

### Prompt Versioning & Isolation Registry (`server/prompts/registry.ts`)

| Agent | `PROMPT_VERSIONS` | Execution Mode | Prompt Builder & Contract Role |
|---|---|---|---|
| `Extractor` | `v1.2.0` | `gemini` or `fallback` | `buildExtractorPrompt`: wraps `escapeForPromptDelimiter(maskedSanitizedText)` inside `<untrusted_citizen_message>...</untrusted_citizen_message>`, forbids inventing location/coordinates/people/injuries, requests strict JSON matching `LLMExtractionOutputSchema`. |
| `Prioritizer` | `v1.0.0` | `deterministic` | `buildPrioritizerPrompt`: versioned specification for 0–100 scoring (`computePriorityScore`) across life-threat, trauma, electrical hazards, and security overrides. |
| `Deduper` | `v1.1.0` | `deterministic` | `buildDeduperPrompt`: versioned specification constraining merges to verified non-null gazetteer `canonicalKey` + compatible `hazardCategory`. |
| `Planner` | `v1.0.0` | `deterministic` | `buildPlannerPrompt`: versioned specification generating priority-ranked advisory resources locked to `requiresOperatorApproval: true`. |
| `Auditor` | `v1.2.0` | `deterministic` | `buildAuditorPrompt`: versioned specification verifying extracted fields against source text and `shared/gazetteer.ts`, nulling unsupported claims. |

### Core Data Contracts (`shared/schemas.ts`)

```ts
// 1. Ingestion Boundary (1..50 messages, each trimmed 1..2500 chars)
TriageRequestSchema = z.union([BatchTriageInputSchema, SingleTriageInputSchema])

// 2. LLM Output Contract (deliberately omits coordinates & locationVerified)
LLMExtractionOutputSchema = z.object({
  language: z.enum(['en', 'hi', 'bn', 'mixed', 'unknown']),
  location: z.string().nullable(),
  peopleCount: z.number().int().min(1).nullable(),
  injuries: z.array(z.string()).nullable(),
  resourcesNeeded: z.array(z.string()),
  urgency: z.enum(['Critical', 'High', 'Medium', 'Low']),
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
  prankOrInjectionSuspected: z.boolean(),
});

// 3. Server-Verified Extraction Contract
ExtractedIncidentFieldsSchema = z.object({
  language: LanguageCodeSchema,
  location: z.string().nullable(),
  locationVerified: z.boolean(),
  coordinates: z.object({ lat: z.number(), lng: z.number() }).nullable(),
  peopleCount: z.number().int().min(1).nullable(),
  injuries: z.array(z.string()).nullable(),
  resourcesNeeded: z.array(z.string()),
  urgency: UrgencyLevelSchema,
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
});

// 4. Advisory Resource Suggestion Contract (literal true prevents auto-dispatch)
ResourceSuggestionSchema = z.object({
  priority: z.number().int().min(1),
  teamType: z.string().min(1),
  resources: z.array(z.string()),
  rationale: z.string().min(1),
  requiresOperatorApproval: z.literal(true),
});

// 5. Auditor & Pipeline Inspection Contracts
AuditResultSchema = z.object({
  passed: z.boolean(),
  hallucinationDetected: z.boolean(),
  hallucinatedFields: z.array(z.string()),
  correctionsApplied: z.array(z.string()),
  auditNotes: z.string(),
});

PipelineStageTraceSchema = z.object({
  agent: z.enum(['Extractor', 'Prioritizer', 'Deduper', 'Planner', 'Auditor']),
  promptVersion: z.string(),
  mode: z.enum(['gemini', 'deterministic', 'fallback']),
  durationMs: z.number().min(0),
  summary: z.string(),
  warnings: z.array(z.string()),
});
```

### Priority Scoring & Merge Semantics (`server/services/incidentStore.ts`)

- **Priority Score (`computePriorityScore`):**
  - If `promptInjectionDetected || prankSuspected` -> returns **`10`** (and Prioritizer forces `urgency = 'Low'`).
  - Base score by urgency: `Critical = 78`, `High = 60`, `Medium = 38`, `Low = 18`.
  - Trauma boost: `+ min(14, injuries.length * 6)`.
  - Headcount boost (logarithmic scaling): `+ min(10, ceil(log2(peopleCount + 1) * 3))`.
  - Grounded location boost: `+ 4` when `locationVerified === true`.
  - Spam cap: `min(score, 20)` if `spamSuspected`.
  - Final score clamped to `[0, 100]` and rounded.
- **Cluster Merge Semantics (`IncidentStore.addOrMerge`):**
  - `urgency`: `max` rank (`Critical > High > Medium > Low`).
  - `injuries` & `resourcesNeeded`: deduplicated set union.
  - `peopleCount`: `max(existing, incoming)` (or the non-null value).
  - `priorityScore`: `min(100, max(existing.priorityScore, incoming.priorityScore) + 2)`.
  - `needsVerification`: logical OR (`existing || incoming`), union of `verificationReasons`.
  - `mergedSources`: chronological append of `{ reportId, maskedText, receivedAt, language }`, incrementing `mergedCount`.
- **Operator Verification (`PATCH /api/incidents/:id/verify`):**
  - `confirm`: sets `verificationStatus: 'confirmed'`, `needsVerification: false`.
  - `reject`: sets `verificationStatus: 'rejected'`, `needsVerification: false`; excluded from active severity counts in `getStats()` and excluded from `IncidentMap` plotting and future dedupe merges.
  - `edit`: sanitizes and PII-masks `operatorNotes`, `location`, `injuries`, `resourcesNeeded`, and `reason` via `cleanOperatorText()`, re-verifies `location` against `verifyLocationName()`, recalculates `computePriorityScore()`, and keeps `needsVerification: true` if location remains null/unverified or security flags exist.

---

## 3. Zero-Hallucination & Safety Trust Boundaries

Every untrusted input crosses five explicit verification boundaries before reaching a map pin, priority queue rank, or dispatch recommendation:

| Boundary | Threat / Failure Mode | Enforcement Mechanism | Source Verification |
|---|---|---|---|
| **1. Grounding Audit & Coordinate Isolation** | LLM invents a Bengal location (`"Howrah Station"` on a generic `"my house"` plea), confuses `"Scanning"` for `"Canning"`, fabricates casualties from `"do"` or `"ward 104"`, or guesses GPS coords | `LLMExtractionOutputSchema` omits `coordinates` & `locationVerified`. `auditExtraction()` checks `isVagueLocation`, enforces word-boundary `textContainsPlaceAlias` / `sourceContainsUnverifiedLocation`, verifies `extractPeopleCount(maskedText) !== null` and `extractInjuries(maskedText)`, and nulls unsupported claims. | [`server/services/triagePipeline.ts`](server/services/triagePipeline.ts), [`shared/gazetteer.ts`](shared/gazetteer.ts) |
| **2. Verified-Only Map Plotting** | Unlocated (`null`) or unverified landmarks plotted at guessed coordinates; rejected reports cluttering map | `IncidentMap` plots **only** `verificationStatus !== 'rejected' && locationVerified === true && coordinates !== null`. Unlocated/unverified incidents render in a separate unplotted drawer list. | [`src/components/IncidentMap.tsx`](src/components/IncidentMap.tsx) |
| **3. `location=null` & Hazard Dedupe Guard** | Two unrelated `"water entering my house"` pleas or incompatible hazards (`electrical` vs `flood_rescue`) collapsing into one ticket | `IncidentStore.addOrMerge` & `findMergeCandidate` require `location !== null`, `locationVerified === true`, `coordinates !== null`, `canonicalKey !== null`, identical `hazardCategory`, `!isSuspicious`, and `verificationStatus !== 'rejected'`. | [`server/services/incidentStore.ts`](server/services/incidentStore.ts) |
| **4. PII Masking Gate** | Citizen phone numbers, emails, Aadhaar, PAN, or personal names stored, logged, or leaked to Gemini | `maskPII()` runs *before* `Extractor` and on operator edits (`cleanOperatorText`). Redacts `PHONE_RE`, `EMAIL_RE`, `AADHAAR_RE`, `PAN_RE`, and `SELF_INTRO_RE` while `NON_NAME_STOPLIST` + digit boundaries preserve `"I am trapped"`, PINs (`700091`), and wards. | [`shared/pii.ts`](shared/pii.ts) |
| **5. Injection, XSS, CSP & Secret Isolation** | Unicode bidi/zero-width obfuscation, `<untrusted_citizen_message>` escape, HTML/XSS payloads, `GEMINI_API_KEY` exfiltration | `sanitizeCitizenText` strips `ZERO_WIDTH_AND_BIDI_RE` + `CONTROL_CHARS_RE`, runs 9 `INJECTION_RULES` **both pre- and post-XSS stripping**, strips HTML/scripts/event handlers. Prompt injections **bypass Gemini completely**. Helmet CSP enforces `script-src 'self'` + `style-src 'self'` (zero `'unsafe-inline'`, zero inline `style=` in TSX). API key sent only in server-side `x-goog-api-key` header. | [`shared/sanitizer.ts`](shared/sanitizer.ts), [`server/app.ts`](server/app.ts), [`tests/adversarialRegression.test.ts`](tests/adversarialRegression.test.ts) |
| **6. Advisory-Only Dispatch Lock** | Model or UI auto-dispatches ambulances/boats without human oversight | `ResourceSuggestionSchema` mandates `requiresOperatorApproval: z.literal(true)`, `ADVISORY_NOTICE` attaches to every record, and `SafetyBanner` persists across all views and languages. | [`shared/schemas.ts`](shared/schemas.ts), [`src/components/SafetyBanner.tsx`](src/components/SafetyBanner.tsx) |

### Verification Trigger Policy (`needsVerification`)

`triagePipeline.ts` sets `needsVerification = true` and populates human-readable `verificationReasons` whenever **any** of the following hold:
1. `securityFlags.promptInjectionDetected === true`
2. `securityFlags.prankSuspected === true`
3. `securityFlags.spamSuspected === true`
4. `audited.location === null` (`"Missing location evidence"`)
5. `!audited.locationVerified` (`"Unverified landmark (not in gazetteer)"`)
6. `audited.confidence < 0.65` (`"Low extraction confidence (< 0.65)"`)
7. `audit.hallucinationDetected === true` (`"Auditor intercepted unsupported fields (...)"`)

---

## 4. Graceful Degradation / Fallback State Machine

CrisisSense treats external LLM availability as non-critical: every failure mode transitions seamlessly into deterministic multilingual NLP (`server/services/fallbackPipeline.ts`) with explicit trace warnings (`pipelineMode: 'fallback'`).

```mermaid
stateDiagram-v2
    [*] --> SanitizeAndMask : Inbound citizen text
    SanitizeAndMask --> CheckSecurity : sanitizeCitizenText() + maskPII()

    CheckSecurity --> DeterministicFallback : promptInjectionDetected == true\n(Bypass Gemini completely)
    CheckSecurity --> CheckConfig : No injection detected

    CheckConfig --> DeterministicFallback : forceFallback == true OR\nGEMINI_API_KEY unset
    CheckConfig --> GeminiRESTCall : GEMINI_API_KEY configured

    state GeminiRESTCall {
        [*] --> SendingRequest : POST generateContent\n(temp=0.1, 8000ms AbortSignal.timeout)
        SendingRequest --> ValidatingJSON : HTTP 200 + candidate text
        SendingRequest --> GeminiFailed : HTTP 429/5xx / Network error / TimeoutError
        ValidatingJSON --> GeminiSucceeded : JSON.parse + LLMExtractionOutputSchema pass
        ValidatingJSON --> GeminiFailed : Malformed JSON / Schema mismatch
    }

    GeminiRESTCall --> GeminiExtracted : GeminiSucceeded\n(pipelineMode = 'gemini')
    GeminiRESTCall --> DeterministicFallback : GeminiFailed\n(Warn: Gemini fallback activated)

    GeminiExtracted --> AuditorGrounding : Raw extracted fields
    DeterministicFallback --> AuditorGrounding : Indic-normalized regex + lexicon NLP\n(pipelineMode = 'fallback')

    AuditorGrounding --> PrioritizerAndPlanner : auditExtraction() nulls ungrounded claims
    PrioritizerAndPlanner --> DeduperAndStore : computePriorityScore + advisory suggestions
    DeduperAndStore --> [*] : Epoch check + conditional addOrMerge()
```

### Deterministic Multilingual NLP Pipeline (`server/services/fallbackPipeline.ts`)

When running in fallback mode (or as grounding verification primitives inside `Auditor`), CrisisSense executes zero-network deterministic extraction:

1. **Indic Numeral Normalization (`normalizeIndicDigits`):** Converts Devanagari (`०–९`, `\u0966-\u096F`) and Bengali (`০–৯`, `\u09E6-\u09EF`) digits to ASCII `0–9` before numeric quantity matching.
2. **Script & Romanized Language Detection (`detectLanguage`):** Counts Devanagari (`DEVANAGARI_RE`, excluding shared danda `\u0964-\u0965`), Bengali (`BENGALI_RE`), and token hits across `HINGLISH_MARKERS`, `BANGLISH_MARKERS`, and `ENGLISH_CONTENT_MARKERS` to classify `'en'`, `'hi'`, `'bn'`, `'mixed'`, or `'unknown'`.
3. **Location Resolution (`extractLocationCandidate`):** Checks `lookupVerifiedLocation()` against the 32-place multilingual gazetteer first; only if unmatched, extracts guarded proper-noun prepositional phrases (`near|at|in <ProperNoun>`) excluding `VAGUE_LOCATION_TOKENS` and leaves `locationVerified: false, coordinates: null`.
4. **Quantity, Negation-Aware Injury & Resource Extraction:**
   - `extractPeopleCount`: matches Arabic/normalized-Indic digits or EN/HI/BN word numbers (`WORD_NUMBERS`) paired with casualty/group nouns (`people`, `log`, `jon`, `लोग`, `জন`, etc.) bounded to `[1, 10000]`.
   - `extractInjuries`: detects `bleeding`, `fracture`, `unconscious`, `burn`, `injured` across English, Hindi, Hinglish, Bengali, Banglish, and emojis (`🩸`, `🤕`), suppressed when clause-scoped negation appears (`no injuries`, `nobody`/`no one`/`none`, coordinated lists like "no one injured or bleeding", `kono chot lagenni`, `koi ghayal nahi`). The negation's first injury target must sit within two words of the negation token, so "no rescue boat here and 2 injured commuters" still reports the casualties.
   - `classifyUrgencyAndReason`: deterministic decision cascade prioritizing live electrical hazards in floodwater, severe trauma/structural collapse, critical flood entrapment, high-urgency waterlogging/medical oxygen dependency, low-urgency inquiries/pranks/injections, and medium road blockage/relief requests.

---

## 5. Efficiency & Complexity Analysis

All performance bounds below reflect the actual implementations inspected in the workspace:

### Time & Space Complexity Table

| Operation | Implementation | Complexity | Engineering Rationale & Exact Bound |
|---|---|---|---|
| **Gazetteer Location Lookup** | `lookupVerifiedLocation`, `verifyLocationName` (`shared/gazetteer.ts`) | **$O(1)$ w.r.t. queue size $N$** ($O(\|A\| \cdot L)$ bounded by constant catalog) | Zero external geocoding HTTP calls. Scans fixed in-memory `SORTED_ALIASES` across `32` Bengal places (sorted once at module load by alias length descending), bounded by `L <= 2500` chars per message. |
| **Token Stoplists & Language Lexicons** | `NON_NAME_STOPLIST`, `VAGUE_LOCATION_WORDS`, `HINGLISH_MARKERS`, `BANGLISH_MARKERS`, `ENGLISH_CONTENT_MARKERS` | **$O(1)$ per token** | Backed by ES6 `Set<string>` hash lookups. |
| **Incident Lookup by ID** | `IncidentStore.getById` (`server/services/incidentStore.ts`) | **$O(1)$** | Backed by `Map<string, IncidentRecord>`. |
| **Cluster Candidate Matching** | `IncidentStore.findMergeCandidate` (`server/services/incidentStore.ts`) | **$O(M)$** (active clusters $M$) | Iterates `this.records.values()` matching `(canonicalKey, hazardCategory)` while skipping rejected/suspicious/unlocated items. Sub-millisecond at shift scale; trivial to upgrade to $O(1)$ via secondary `Map` index. |
| **Queue Ranking & Filtering** | `IncidentStore.getAllSorted`, `IncidentQueue` | **$O(M \log M)$** | Sorts active clusters by `URGENCY_RANK` -> `priorityScore` -> `createdAt`. |
| **Batch Ingestion Concurrency** | `triageBatch` (`BATCH_CONCURRENCY = 4`) | **$O(B / 4)$ network latency** ($B \le 50$) | Bounded worker pool (`runWithConcurrency`) executes async `prepareTriagedDraft` up to 4 in flight, then commits `addOrMerge` sequentially in batch order to eliminate duplicate-cluster race conditions. |
| **Live Evaluator Scheduling** | `evaluateTrustMetrics` (`LIVE_MODE_CONCURRENCY = 3`) | **$O(C / 3)$** ($C = 30$) | Schedules distinct `clusterGroup` cases concurrently while serializing same-group cases (`eval-01` & `eval-02`, `eval-03` & `eval-04`) so cluster merge counts stay deterministic. |

### Footprint, Payload & Dependency Efficiency

Measured directly on the repository workspace (excluding `node_modules/` and `.git/`):

- **Source Footprint (excluding `dist/`):** `62` files totaling **`582.77 KB` (~`0.57 MB`)** (`server/` `65.32 KB`, `shared/` `84.73 KB`, `src/` `120.75 KB`, `tests/` `44.12 KB`, plus config/`README.md`/`package-lock.json`/`.agent/`).
- **Total Non-`node_modules` Workspace (including `dist/`):** `81` files totaling **`1062.26 KB` (~`1.04 MB`)**, well under the **10 MB** repository target.
- **Built Client Bundle (`dist/client/`):** `~310.6 KB` JS + `~25.6 KB` CSS + `0.43 KB` `index.html` (`~336.7 KB` total).
- **Zero External Map Tile / Font Dependencies:**
  - `IncidentMap.tsx` renders vector contours (`LANDMASS_PATH`, `HOOGHLY_RIVER_PATH`, `MATLA_CREEK_PATH`, `HALDI_RIVER_PATH`) and `viewBox` zoom (`1x`–`2.8x`) in native SVG with zero third-party map SDKs (no Leaflet/Mapbox/Google Maps tiles).
  - `src/index.css` relies exclusively on local system UI and Indic fonts, keeping control rooms operational even on intermittent cellular backhaul.
- **Bounded Request Surfaces:**
  - Express JSON body limit: `256kb` (`server/app.ts`)
  - Single message max length: `2500` chars; batch max count: `50` messages (`shared/schemas.ts`)
  - Gemini HTTP timeout: `8000ms` (`AbortSignal.timeout`)

---

## 6. Deployment & Scalability Topology

### Current Control-Room Single-Node vs. Multi-Replica Production Evolution

```mermaid
flowchart TD
    subgraph Current["Current Prototype Topology (Single Node.js 22 Process)"]
        OP1["Control Room Browser\n(React 19 + SVG Map + Web Speech)"]
        EXP1["Express 4 + Helmet CSP (Port 3001)\nServes dist/client/ + /api/*"]
        MEM["In-Memory IncidentStore\n(Map records + meta + simulateIndex + epoch)"]
        GEM1["Google Gemini REST API\n(generativelanguage.googleapis.com)"]
        OP1 <-->|"HTTPS / Same-Origin JSON"| EXP1
        EXP1 <--> MEM
        EXP1 -->|"x-goog-api-key (8s timeout)\nAuto-fallback if unreachable"| GEM1
    end

    subgraph Target["Recommended Multi-Operator Production Topology"]
        LB["Reverse Proxy / TLS Termination\n(CSP + Rate Limiting + Auth/RBAC)"]
        N1["CrisisSense API Replica 1"]
        N2["CrisisSense API Replica N"]
        PG["PostgreSQL + PostGIS\n(Durable Incidents, Audit Log, Cluster Lock)"]
        RED["Redis / BullMQ + SSE PubSub\n(Burst Buffering + Live Queue Sync)"]
        GEM2["Gemini REST API\n(Circuit Breaker + Deterministic Fallback)"]
        LB --> N1
        LB --> N2
        N1 <--> PG
        N2 <--> PG
        N1 <--> RED
        N2 <--> RED
        N1 --> GEM2
        N2 --> GEM2
    end
```

### Scaling Path & Known Prototype Boundaries

1. **Durable Storage & Transactional Deduplication:** Replacing the in-memory `IncidentStore` with PostgreSQL allows transactional `SELECT ... FOR UPDATE` or unique partial constraints on `(canonical_key, hazard_category, active_shift_window)` so concurrent batch workers across multiple API replicas merge clusters atomically without losing state on restart.
2. **$O(1)$ Cluster Lookup Index:** Adding a secondary hash index `clusterIndex: Map<string, string>` keyed by `${canonicalKey}::${hazardCategory}` eliminates the $O(M)$ linear scan in `findMergeCandidate()` as incident counts grow during multi-day cyclone events.
3. **Real-Time Multi-Operator Synchronization:** Adding Server-Sent Events (SSE) or WebSockets backed by Redis Pub/Sub plus optimistic record versioning on `PATCH /api/incidents/:id/verify` prevents concurrent operator edit overwrites.
4. **Configurable Sector Packs:** `GAZETTEER_PLACES` and `SECTOR_BOUNDS` (`shared/gazetteer.ts`) are cleanly isolated data structures that can be swapped or loaded per regional deployment (e.g., Odisha, Sundarbans, Brahmaputra basin) without changing pipeline logic.
5. **Channel Ingestion Adapters:** Upstream SMS gateways, WhatsApp Business webhooks, and helpline ASR transcripts can post directly to `POST /api/triage` (`{ messages: [...] }`) while retaining identical sanitization, PII redaction, and human-approval invariants.

---

## 7. Verification Matrix & Empirical Guarantees

CrisisSense pairs static TypeScript strictness (`tsconfig.json` + `tsconfig.server.json`) with 6 automated Vitest suites (`32` tests) and a 30-case isolated evaluation benchmark (`EVAL_DATASET`):

| Test Suite / Module | Scope & Invariants Verified |
|---|---|
| [`tests/piiAndSanitizer.test.ts`](tests/piiAndSanitizer.test.ts) | Phone (`+91`/`0`/10-digit), email, Aadhaar, PAN, EN/HI/BN self-intro name masking; `NON_NAME_STOPLIST` preservation; zero-width/bidi stripping; pre/post-XSS injection detection; `escapeForPromptDelimiter`. |
| [`tests/pipelineAndSafety.test.ts`](tests/pipelineAndSafety.test.ts) | Multilingual extraction across EN, HI Devanagari, Hinglish, BN script, Banglish, mixed+typos; null-location enforcement; Auditor interception of mocked Gemini hallucinations; verified-only cluster merging; Gemini bypass & graceful fallback on missing key, network error, `TimeoutError`, and invalid JSON; `requiresOperatorApproval === true`. |
| [`tests/adversarialRegression.test.ts`](tests/adversarialRegression.test.ts) | Substring false-positive blocking (`"Scanning"` vs `"Canning"`); English `"do"` & `"ward 104"` casualty hallucination blocking; `GEMINI_API_KEY` exfiltration & `\u2060`/`\u2066`/`\u00AD` obfuscation; 6-digit PIN preservation; non-merge on null-location/incompatible-hazard/rejected records; HTTP `429`/`500`/`AbortError`/bad-enum fallback; concurrent `POST /api/triage` & `PATCH /verify` bursts. |
| [`tests/api.test.ts`](tests/api.test.ts) | `/api/health` secret isolation & strict Helmet CSP (`style-src 'self'`, no `'unsafe-inline'`); single/batch `/api/triage`; priority-sorted `/api/incidents`; `confirm`/`edit`/`reject`/404 on `/api/incidents/:id/verify`; `/api/simulate-night/*`; `/api/trust-metrics`; `/api/*` JSON 404. |
| [`tests/evaluator.test.ts`](tests/evaluator.test.ts) | `EVAL_DATASET` (`30` cases): `hallucinationRate === 0`, `falseMergeRate === 0`, `prankAndInjectionDetectionRate === 1`, `urgencyAccuracy >= 0.85`, `languageAccuracy >= 0.85`, `locationPresenceAccuracy >= 0.85`, `criticalHighF1 >= 0.85`, `0%` post-Auditor hallucination per language, and live `incidentStore` isolation. |
| [`tests/uiRender.test.ts`](tests/uiRender.test.ts) | Server-side React rendering (`renderToStaticMarkup`) across `en`, `hi`, `bn`; `SafetyBanner` visibility; zero inline `style=` attributes; `IncidentMap` plotting only verified non-rejected pins; accessible `PipelineDrawer` dialog semantics. |
