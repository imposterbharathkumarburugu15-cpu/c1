import { z } from 'zod';

export const LanguageCodeSchema = z.enum([
  'en',
  'hi',
  'bn',
  'mixed',
  'unknown',
]);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

export const UILanguageSchema = z.enum(['en', 'hi', 'bn']);
export type UILanguage = z.infer<typeof UILanguageSchema>;

export const UrgencyLevelSchema = z.enum(['Critical', 'High', 'Medium', 'Low']);
export type UrgencyLevel = z.infer<typeof UrgencyLevelSchema>;

export const VerificationStatusSchema = z.enum([
  'pending',
  'confirmed',
  'edited',
  'rejected',
]);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const CoordinatesSchema = z.object({
  lat: z.number(),
  lng: z.number(),
});
export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const PIITypeSchema = z.enum([
  'phone',
  'email',
  'aadhaar_id',
  'pan_id',
  'personal_name',
]);
export type PIIType = z.infer<typeof PIITypeSchema>;

export const PIIMaskingMetadataSchema = z.object({
  hasPII: z.boolean(),
  redactedCount: z.number().int().min(0),
  types: z.array(PIITypeSchema),
});
export type PIIMaskingMetadata = z.infer<typeof PIIMaskingMetadataSchema>;

export const SecurityFlagsSchema = z.object({
  promptInjectionDetected: z.boolean(),
  injectionPatterns: z.array(z.string()),
  prankSuspected: z.boolean(),
  spamSuspected: z.boolean(),
  xssSanitized: z.boolean(),
  reasons: z.array(z.string()),
});
export type SecurityFlags = z.infer<typeof SecurityFlagsSchema>;

export const ExtractedIncidentFieldsSchema = z.object({
  language: LanguageCodeSchema,
  location: z.string().nullable(),
  locationVerified: z.boolean(),
  coordinates: CoordinatesSchema.nullable(),
  peopleCount: z.number().int().min(1).nullable(),
  injuries: z.array(z.string()).nullable(),
  resourcesNeeded: z.array(z.string()),
  urgency: UrgencyLevelSchema,
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
});
export type ExtractedIncidentFields = z.infer<
  typeof ExtractedIncidentFieldsSchema
>;

export const LLMExtractionOutputSchema = z.object({
  language: LanguageCodeSchema,
  location: z.string().nullable(),
  peopleCount: z.number().int().min(1).nullable(),
  injuries: z.array(z.string()).nullable(),
  resourcesNeeded: z.array(z.string()),
  urgency: UrgencyLevelSchema,
  confidence: z.number().min(0).max(1),
  reason: z.string().min(1),
  prankOrInjectionSuspected: z.boolean(),
});
export type LLMExtractionOutput = z.infer<typeof LLMExtractionOutputSchema>;

export const ResourceSuggestionSchema = z.object({
  priority: z.number().int().min(1),
  teamType: z.string().min(1),
  resources: z.array(z.string()),
  rationale: z.string().min(1),
  requiresOperatorApproval: z.literal(true),
});
export type ResourceSuggestion = z.infer<typeof ResourceSuggestionSchema>;

export const PipelineStageTraceSchema = z.object({
  agent: z.enum(['Extractor', 'Prioritizer', 'Deduper', 'Planner', 'Auditor']),
  /**
   * Execution order of the stage at runtime (Extractor 1, Auditor 2,
   * Prioritizer 3, Planner 4, Deduper 5). The pipelineTrace array itself
   * keeps the canonical order documented in the README; consumers that
   * need execution order sort by this field.
   */
  step: z.number().int().min(1).max(5),
  promptVersion: z.string(),
  mode: z.enum(['gemini', 'deterministic', 'fallback']),
  durationMs: z.number().min(0),
  summary: z.string(),
  warnings: z.array(z.string()),
});
export type PipelineStageTrace = z.infer<typeof PipelineStageTraceSchema>;

export const AuditResultSchema = z.object({
  passed: z.boolean(),
  hallucinationDetected: z.boolean(),
  hallucinatedFields: z.array(z.string()),
  correctionsApplied: z.array(z.string()),
  auditNotes: z.string(),
});
export type AuditResult = z.infer<typeof AuditResultSchema>;

export const MergedReportSourceSchema = z.object({
  reportId: z.string(),
  maskedText: z.string(),
  receivedAt: z.string(),
  language: LanguageCodeSchema,
});
export type MergedReportSource = z.infer<typeof MergedReportSourceSchema>;

export const IncidentRecordSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  maskedText: z.string(),
  piiMetadata: PIIMaskingMetadataSchema,
  securityFlags: SecurityFlagsSchema,
  extracted: ExtractedIncidentFieldsSchema,
  priorityScore: z.number().min(0).max(100),
  needsVerification: z.boolean(),
  verificationReasons: z.array(z.string()),
  verificationStatus: VerificationStatusSchema,
  operatorNotes: z.string().nullable(),
  clusterId: z.string(),
  mergedCount: z.number().int().min(1),
  mergedSources: z.array(MergedReportSourceSchema),
  suggestedPlan: z.object({
    advisoryNotice: z.string(),
    suggestions: z.array(ResourceSuggestionSchema),
  }),
  pipelineTrace: z.array(PipelineStageTraceSchema),
  audit: AuditResultSchema,
  pipelineMode: z.enum(['gemini', 'fallback']),
});
export type IncidentRecord = z.infer<typeof IncidentRecordSchema>;

export const TriageMessageInputSchema = z.object({
  id: z.string().optional(),
  text: z.string().trim().min(1).max(2500),
  timestamp: z.string().datetime({ offset: true }).optional(),
  source: z.enum(['manual', 'bulk', 'voice', 'simulate']).optional(),
});
export type TriageMessageInput = z.infer<typeof TriageMessageInputSchema>;

const SingleTriageInputSchema = z.object({
  text: z.string().trim().min(1).max(2500),
  timestamp: z.string().datetime({ offset: true }).optional(),
  source: z.enum(['manual', 'bulk', 'voice', 'simulate']).optional(),
});

const BatchTriageInputSchema = z.object({
  messages: z.array(TriageMessageInputSchema).min(1).max(50),
});

export const TriageRequestSchema = z
  .union([BatchTriageInputSchema, SingleTriageInputSchema])
  .transform((val): { messages: TriageMessageInput[] } =>
    'messages' in val
      ? val
      : {
          messages: [
            {
              text: val.text,
              timestamp: val.timestamp,
              source: val.source,
            },
          ],
        },
  );
export type TriageRequest = z.infer<typeof TriageRequestSchema>;

export const VerifyActionSchema = z.object({
  action: z.enum(['confirm', 'edit', 'reject']),
  operatorNotes: z.string().max(1000).optional(),
  edits: z
    .object({
      location: z.string().max(200).nullable().optional(),
      peopleCount: z.number().int().min(1).max(10000).nullable().optional(),
      injuries: z.array(z.string().max(100)).nullable().optional(),
      resourcesNeeded: z.array(z.string().max(100)).optional(),
      urgency: UrgencyLevelSchema.optional(),
      reason: z.string().max(500).optional(),
    })
    .optional(),
});
export type VerifyAction = z.infer<typeof VerifyActionSchema>;

export const PerLanguageMetricSchema = z.object({
  total: z.number().int().min(0),
  urgencyAccuracy: z.number().min(0).max(1),
  languageAccuracy: z.number().min(0).max(1),
  hallucinationRate: z.number().min(0).max(1),
});
export type PerLanguageMetric = z.infer<typeof PerLanguageMetricSchema>;

export const TrustMetricsReportSchema = z.object({
  totalCases: z.number().int().min(0),
  hallucinationRate: z.number().min(0).max(1),
  hallucinatedCount: z.number().int().min(0),
  auditorInterceptions: z.number().int().min(0),
  urgencyAccuracy: z.number().min(0).max(1),
  languageAccuracy: z.number().min(0).max(1),
  locationPresenceAccuracy: z.number().min(0).max(1),
  criticalHighPrecision: z.number().min(0).max(1),
  criticalHighRecall: z.number().min(0).max(1),
  criticalHighF1: z.number().min(0).max(1),
  needsVerificationPrecision: z.number().min(0).max(1),
  falseMergeCount: z.number().int().min(0),
  falseMergeRate: z.number().min(0).max(1),
  prankAndInjectionDetectionRate: z.number().min(0).max(1),
  perLanguage: z.object({
    en: PerLanguageMetricSchema,
    hi: PerLanguageMetricSchema,
    bn: PerLanguageMetricSchema,
    mixed: PerLanguageMetricSchema,
  }),
  mode: z.enum(['deterministic', 'live']),
  evaluatedAt: z.string(),
});
export type TrustMetricsReport = z.infer<typeof TrustMetricsReportSchema>;

export const QueueStatsSchema = z.object({
  total: z.number().int().min(0),
  pendingVerification: z.number().int().min(0),
  critical: z.number().int().min(0),
  high: z.number().int().min(0),
  medium: z.number().int().min(0),
  low: z.number().int().min(0),
  verifiedLocated: z.number().int().min(0),
  unverifiedOrUnlocated: z.number().int().min(0),
  rejected: z.number().int().min(0),
  mergedReports: z.number().int().min(0),
});
export type QueueStats = z.infer<typeof QueueStatsSchema>;

export const EvalTestCaseSchema = z.object({
  id: z.string(),
  text: z.string(),
  description: z.string(),
  expectedLanguage: LanguageCodeSchema,
  expectedUrgency: UrgencyLevelSchema,
  expectedLocationPresent: z.boolean(),
  expectedCanonicalLocation: z.string().nullable(),
  expectedPeoplePresent: z.boolean(),
  expectedInjuriesPresent: z.boolean(),
  expectedNeedsVerification: z.boolean(),
  expectedPrankOrSuspicious: z.boolean(),
  expectedHasPII: z.boolean(),
  clusterGroup: z.string().nullable(),
});
export type EvalTestCase = z.infer<typeof EvalTestCaseSchema>;

export const SimulateNightEventSchema = z.object({
  id: z.string(),
  timeLabel: z.string(),
  timestamp: z.string(),
  channel: z.enum(['WhatsApp', 'SMS', 'Helpline', 'Twitter/X', 'Voice Note']),
  languageTag: z.string(),
  text: z.string(),
  operatorHint: z.string(),
});
export type SimulateNightEvent = z.infer<typeof SimulateNightEventSchema>;
