# CrisisSense

AI emergency triage command center for Coastal and Deltaic Bengal flood and cyclone control rooms.

> **Decision-Support Prototype Disclaimer:** CrisisSense is an advisory triage prototype, not an official emergency service or dispatch system. It never auto-dispatches units. Every suggested team or resource carries `requiresOperatorApproval: true` and requires human review before action.

> **System Design Documentation:** See [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md) for Mermaid architecture/sequence/state diagrams, Zod schemas, trust-boundary analysis, complexity bounds, and deployment topology.

## 1. Vertical & Problem Statement

During coastal cyclones and urban flooding across Greater Kolkata, Howrah, North and South 24 Parganas, the Sundarbans, and Medinipur, control rooms receive unstructured citizen reports over helplines, SMS, WhatsApp, voice notes, and social channels. Those messages arrive in English, Hindi (Devanagari and Hinglish), Bengali (script and romanized Banglish), and code-mixed text, often with typos, emojis, missing or vague landmarks, duplicate reports for the same site, pranks, PII, and prompt-injection payloads.

CrisisSense ingests single or batch citizen messages (up to 50 per request), masks PII, blocks prompt injections, extracts grounded incident fields, ranks urgency, deduplicates only on verified gazetteer locations, and renders an English, Hindi, and Bengali (`EN`, `हिन्दी`, `বাংলা`) operator workspace for confirmation, editing, or rejection.

## 2. Architecture

> Full architecture diagrams, pipeline data contracts, fallback state machine, complexity analysis, and scaling topology live in [`SYSTEM_DESIGN.md`](./SYSTEM_DESIGN.md).

### 5-Stage Triage Pipeline

`server/services/triagePipeline.ts` runs each sanitized, PII-masked report through five agents (`Extractor -> Prioritizer -> Deduper -> Planner -> Auditor` in the canonical inspection trace). At runtime, `Auditor` executes immediately after `Extractor` (`Extractor -> Auditor -> Prioritizer -> Planner -> Deduper`) so fabricated fields cannot influence scoring, planning, or merging.

1. **Extractor (`gemini` or `fallback`):** When `GEMINI_API_KEY` is configured and no prompt injection is detected, `server/services/geminiClient.ts` calls the Gemini REST API (`generateContent`) via Node 22 native `fetch` with an 8-second timeout and strict Zod validation. If the key is absent, the request times out or fails, the JSON fails schema validation, or `promptInjectionDetected` is true, the pipeline falls back automatically to deterministic multilingual NLP in `server/services/fallbackPipeline.ts`.
2. **Auditor (`deterministic`):** Checks every extracted field against the source message and `shared/gazetteer.ts`. It nulls unsupported locations, coordinates, people counts, or injuries, records `hallucinatedFields` and `correctionsApplied`, and sets `needsVerification = true` when confidence is below `0.65`, location is missing or unverified, security flags fire, or corrections are applied.
3. **Prioritizer (`deterministic`):** Assigns `priorityScore` (0 to 100) and final urgency (`Critical`, `High`, `Medium`, `Low`) from life-threat signals, injuries, headcounts, live electrical hazards, verified location presence, and security flags. Pranks and prompt injections are forced to `Low` with score `10`.
4. **Deduper (`deterministic`):** Scans `IncidentStore` (`server/services/incidentStore.ts`) and merges two non-rejected, non-suspicious reports only when both carry verified gazetteer locations with identical `canonicalKey` and compatible hazard categories.
5. **Planner (`deterministic`):** Builds priority-ranked advisory recommendations (`Emergency Medical Team`, `Power & Utility Crew`, `NDRF Swift Water Rescue`, `Municipal Road & Debris Crew`, `Relief & Shelter Logistics`, `Control Room Verification Desk`), each locked to `requiresOperatorApproval: true`.

### Backend & Frontend

The backend (`server/app.ts`, `server/index.ts`) runs on Express 4 with Helmet 8 strict CSP (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, no `'unsafe-inline'`), CORS, a 256 KB JSON payload cap, per-IP rate limiting (120 req/min on `/api`, 6 req/min on `/api/trust-metrics`), Zod request validation, and the in-memory `IncidentStore`.

The frontend (`src/App.tsx`) is a React 19 + Vite workspace with localized UI strings (`shared/i18n.ts`), single/bulk ingestion and Web Speech API voice dictation (`en-IN`, `hi-IN`, `bn-IN` in `src/components/IngestionPanel.tsx`), a 15-event night-shift replay bar (`src/components/SimulateNightBar.tsx`), a verified-only SVG sector map (`src/components/IncidentMap.tsx`) using `viewBox` zoom/pan with zero inline styles, an accessible pipeline trace drawer (`src/components/PipelineDrawer.tsx`), and a Trust metrics panel (`src/components/TrustPanel.tsx`).

## 3. Prompt Structure & Versioning

Modular prompt specifications live in `server/prompts/registry.ts` under `PROMPT_VERSIONS`:

| Agent         | Version  | Responsibility                                                            |
| ------------- | -------- | ------------------------------------------------------------------------- |
| `Extractor`   | `v1.2.0` | Multilingual structured extraction from `<untrusted_citizen_message>`     |
| `Prioritizer` | `v1.0.0` | 0 to 100 priority scoring and urgency validation                          |
| `Deduper`     | `v1.1.0` | Canonical gazetteer + hazard cluster merge spec                           |
| `Planner`     | `v1.0.0` | Advisory team and resource suggestions (`requiresOperatorApproval: true`) |
| `Auditor`     | `v1.2.0` | Source-text and gazetteer verification against fabricated fields          |

Prompt isolation and schema enforcement work together:

- `escapeForPromptDelimiter` escapes angle brackets and delimiter tokens before placing citizen input inside `<untrusted_citizen_message>...</untrusted_citizen_message>`, and the system prompt instructs the model to treat that block strictly as untrusted data.
- Gemini calls request `temperature: 0.1` and `responseMimeType: 'application/json'`, then validate against `LLMExtractionOutputSchema` (`language`, `location`, `peopleCount`, `injuries`, `resourcesNeeded`, `urgency`, `confidence`, `reason`, `prankOrInjectionSuspected`).
- `LLMExtractionOutputSchema` omits `coordinates` and `locationVerified`. Coordinates are resolved only on the server from `shared/gazetteer.ts`, and unknown locations, headcounts, or injuries stay `null`.

## 4. Tools & Stack Used

From `package.json`:

- Node.js 22 (native `fetch`, `AbortSignal.timeout`) and TypeScript `^5.7.3` (`NodeNext` ESM in `server/` and `shared/`, `bundler` resolution in `src/`)
- Google Gemini REST API (`gemini-2.5-flash` default via `GEMINI_MODEL`)
- `express` `^4.21.2`, `express-rate-limit` `^7.5.1`, `helmet` `^8.1.0`, `cors` `^2.8.5`, `dotenv` `^16.4.7`, `zod` `^3.24.2`
- `react` `^19.0.0`, `react-dom` `^19.0.0`, `lucide-react` `^0.475.0`, `vite` (`@vitejs/plugin-react` `^4.3.4`)
- `vitest` `^3.0.6`, `supertest` `^7.0.0`, `tsx` `^4.19.3`, `concurrently` `^9.1.2`

The repository ships with zero heavy native binaries, zero external font or map CDN dependencies, and a lightweight footprint (`~0.6 MB` source / `~1.1 MB` including `dist/` and `package-lock.json`, well under the 10 MB cap).

## 5. Approach, Logic & Security

### Zero-Hallucination Grounding

Vague phrases such as `"my house"` or `"near the big banyan tree"` remain `location: null`, `locationVerified: false`, and `coordinates: null`. Coordinates populate only when `shared/gazetteer.ts` matches one of the 32 Coastal and Deltaic Bengal places across English, Hindi, and Bengali aliases (`SECTOR_BOUNDS`: `21.45` to `23.15` N, `87.20` to `89.05` E). `IncidentMap` plots only non-rejected incidents where `locationVerified === true && coordinates !== null`; unlocated or unverified items stay in a separate unplotted list.

### Verified-Location-Only Deduplication

`IncidentStore.addOrMerge` and `findMergeCandidate` merge two incidents only when both have non-null `location`, `locationVerified === true`, non-null `coordinates`, matching gazetteer `canonicalKey`, compatible hazard categories, and neither is rejected or flagged suspicious. When `location` is `null` or unverified on either report, merging is skipped.

### PII Masking

`maskPII` in `shared/pii.ts` redacts Indian mobile numbers (`[REDACTED_PHONE]`), email addresses (`[REDACTED_EMAIL]`), 12-digit Aadhaar-like numbers and PAN IDs (`[REDACTED_ID]`), and capitalized self-identified names (`[REDACTED_NAME]`). A non-name stoplist preserves emergency phrases such as `"I am trapped at Howrah Station"` or `"I am bleeding"`, along with landmarks, ward numbers, and PIN codes. Masked text is used for storage, logging, and rendering.

### Prompt Injection, XSS & Secret Isolation

`sanitizeCitizenText` in `shared/sanitizer.ts` strips zero-width and bidi override characters first, removes HTML/script tags and event handlers (`xssSanitized`), and flags prompt injection, prank, and spam patterns. When `promptInjectionDetected` is true, the pipeline bypasses Gemini completely and runs deterministic fallback with `needsVerification = true`.

React renders text with standard JSX escaping, zero `dangerouslySetInnerHTML`, and zero inline `style=` attributes so Helmet's `style-src 'self'` CSP holds. `GEMINI_API_KEY` stays server-side (`process.env.GEMINI_API_KEY`), never enters `src/` or `shared/`, and is omitted from `/api/health` and all responses.

### Trust Evaluation Methodology

`server/services/evaluator.ts` runs `EVAL_DATASET` (`shared/evalDataset.ts`, 30 labelled cases across `en`, `hi`, `bn`, `mixed`, duplicate pairs, unlocated pairs, PII, pranks, and obfuscated injections) in an isolated temporary `IncidentStore` so live queue state is untouched. It measures post-Auditor `hallucinationRate`, `auditorInterceptions`, `urgencyAccuracy`, `languageAccuracy`, `locationPresenceAccuracy`, `criticalHighPrecision`, `criticalHighRecall`, `criticalHighF1`, `needsVerificationPrecision`, `falseMergeCount`, `falseMergeRate`, `prankAndInjectionDetectionRate`, and per-language breakdowns.

## 6. How It Works & Quick Start

### End-to-End Operator Workflow

1. **Ingest:** Operators paste a single report or up to 50 bulk messages (separated by new lines or `---`), dictate via Web Speech API (`en-IN`, `hi-IN`, `bn-IN`), or replay the 15 chronological night-shift events in `SimulateNightBar`.
2. **Sanitize, Mask & Triage:** `POST /api/triage` strips invisible/XSS payloads, redacts PII, runs `Extractor` (Gemini REST or deterministic fallback) -> `Auditor` -> `Prioritizer` -> `Planner` -> `Deduper`, and merges duplicates only when verified gazetteer `canonicalKey` and hazard category match. Injury negation is clause-scoped: a negation such as "no injuries" suppresses only mentions in the same clause (comma, full stop, danda, or a contrastive conjunction like "but", "lekin", "kintu" cuts the scope), so "No one hurt. A child is bleeding at Howrah" still rates Critical. One negation also covers a coordinated list in its clause (`nobody`/`no one`/`none` + "injured or bleeding"), while a negation that governs a different noun ("no rescue boat here and 2 injured") keeps the casualties reportable. Server-generated record IDs are mandatory: any client-supplied `id` or `timestamp` is ignored unless it comes from the internal night-shift simulator.
3. **Inspect & Verify:** Operators review the ranked queue (`Critical` to `Low`), inspect stage-by-stage provenance and audit interceptions in `PipelineDrawer`, view verified-only pins alongside the separate unplotted list in `IncidentMap`, and issue `Confirm`, `Edit` (re-verifying location and score), or `Reject` via `PATCH /api/incidents/:id/verify`.
4. **Evaluate Trust:** Switching to the **Trust & Eval Metrics** tab (`GET /api/trust-metrics`) runs the 30-case `EVAL_DATASET` in an isolated temporary store without altering the live queue.

### Local Setup

```bash
npm install
cp .env.example .env
```

Optional `.env` settings:

- `GEMINI_API_KEY=` (leave blank to run deterministic multilingual fallback; set a key to enable Gemini extraction)
- `GEMINI_MODEL=gemini-2.5-flash`
- `PORT=3001`
- `API_BEARER_TOKEN=` (optional; when set, every `/api` call except `GET /api/health` requires `Authorization: Bearer <token>` — mutations AND reads, because incident text describes real emergencies. The dashboard never embeds a token in the bundle: operators enter it at runtime via the header token dialog, stored in `localStorage['crisissense.apiToken']`. Required in production: booting with `NODE_ENV=production` (or `prod`, any case) and no token, or a token shorter than 32 characters, throws at startup. Generate one with `openssl rand -base64 32`)
- `API_PUBLIC_READ=` (set to `1` only for intentionally public dashboard deployments; reopens read endpoints while mutations and live trust metrics stay token-gated)
- `TRUST_PROXY=` (set to `1` only when running behind a trusted reverse proxy; left unset, spoofed `X-Forwarded-For` headers cannot rotate rate-limit buckets and client-supplied `X-Request-Id` values are replaced with server-generated IDs)

### Commands

```bash
npm run dev        # Start Express API (3001) and Vite client (5173)
npm run typecheck  # Typecheck client/shared (tsconfig.json) and server (tsconfig.server.json)
npm test           # Run Vitest unit, pipeline, API, evaluator, and SSR UI tests
npm run build      # Build Vite client (dist/client) and TypeScript server (dist/server)
npm start          # Serve built app from dist/server/index.js
```

### API Endpoints

| Method & Path                     | Description                                                                                                                                                                                                                               |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                 | Returns service status, active mode (`gemini` or `fallback`), and `PROMPT_VERSIONS` (no secrets)                                                                                                                                          |
| `POST /api/triage`                | Validates `{ text }` or `{ messages: [...] }` (1 to 50 items) and runs the 5-stage pipeline. Response `mode` reports what actually ran: `gemini`, `fallback`, or `mixed` — a batch that fell back for every message never claims `gemini` |
| `GET /api/incidents`              | Returns sorted incidents (`Critical` to `Low`, score descending) and queue stats                                                                                                                                                          |
| `PATCH /api/incidents/:id/verify` | Operator `confirm`, `edit` (re-verifies location and recalculates score), or `reject` action                                                                                                                                              |
| `DELETE /api/incidents`           | Clears the in-memory incident queue                                                                                                                                                                                                       |
| `POST /api/simulate-night/reset`  | Resets the 15-event night-shift replay cursor                                                                                                                                                                                             |
| `POST /api/simulate-night/step`   | Ingests the next chronological `SIMULATE_NIGHT_MESSAGES` event into the queue                                                                                                                                                             |
| `GET /api/trust-metrics`          | Evaluates `EVAL_DATASET` (`?mode=deterministic` default, or `?mode=live`) without altering live queue state. Live mode fans out to Gemini and always requires the bearer token, in demo mode too                                          |

## 7. Assumptions & Limitations

- `IncidentStore` keeps incidents and replay state in memory, so restarting the server clears the queue.
- Automated coordinate verification covers 32 Coastal and Deltaic Bengal places in `shared/gazetteer.ts`; valid locations outside that list remain `locationVerified: false` with `coordinates: null` and appear in the unplotted list until verified by an operator.
- Voice input depends on browser support for the Web Speech API (`SpeechRecognition` or `webkitSpeechRecognition`); unsupported browsers display a status notice and fall back to text entry.
- The 15-event night replay (`shared/simulateNight.ts`) and 30-case trust benchmark (`shared/evalDataset.ts`) are curated prototype datasets rather than live telecom or social feeds.
- CrisisSense is an advisory decision-support prototype; it never auto-dispatches emergency responders and is not certified for live dispatch operations.
- With `API_BEARER_TOKEN` unset (development demo mode) mutating endpoints are open, reads are open, and live trust metrics still require a token because each call spends Gemini budget. With a token set, every endpoint except `GET /api/health` requires it. `NODE_ENV=production` without an `API_BEARER_TOKEN` of at least 32 characters refuses to boot. No token is ever compiled into the client bundle; operators enter it at runtime and it is stored only in `localStorage`.
