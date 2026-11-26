import { z } from 'zod';

export const UtilityTypeSchema = z.enum(['composite', 'power', 'water', 'internet']);
export type UtilityType = z.infer<typeof UtilityTypeSchema>;

export const SeverityTierSchema = z.enum(['low', 'moderate', 'high', 'critical']);
export type SeverityTier = z.infer<typeof SeverityTierSchema>;

export const ConfidenceTierSchema = z.enum(['low', 'medium', 'high']);
export type ConfidenceTier = z.infer<typeof ConfidenceTierSchema>;

export const RunModeSchema = z.enum(['live', 'scenario']);
export type RunMode = z.infer<typeof RunModeSchema>;

export const ScenarioSlugSchema = z.enum([
  'normal',
  'signal-2',
  'signal-4',
  'shearline-flood',
]);
export type ScenarioSlug = z.infer<typeof ScenarioSlugSchema>;

export const ZoneKindSchema = z.enum(['barangay', 'municipality', 'city']);
export type ZoneKind = z.infer<typeof ZoneKindSchema>;

export const ZoneProfileSchema = z.object({
  slug: z.string(),
  name: z.string(),
  province: z.string().optional(),
  municipality: z.string().optional(),
  zoneKind: ZoneKindSchema.optional(),
  electricCoop: z.string().optional(),
  waterDistrict: z.string().optional(),
  coastalExposure: z.number().min(0).max(1).optional(),
  feederGroup: z.string(),
  elevationMeanM: z.number(),
  floodSusceptibility: z.number().int().min(1).max(5),
  canopyExposure: z.number().min(0).max(1),
  pumpPowerDependency: z.number().min(0).max(1),
  backupMitigation: z.number().min(0).max(1),
  fiberFloodExposure: z.number().min(0).max(1),
  centroid: z.tuple([z.number(), z.number()]).optional(),
});
export type ZoneProfile = z.infer<typeof ZoneProfileSchema>;

export const WeatherMetricsSchema = z.object({
  windSpeedKmh: z.number().min(0),
  windGustKmh: z.number().min(0),
  rain3hMm: z.number().min(0),
  rain24hMm: z.number().min(0),
  wmoCode: z.number().int().min(0),
  sustainedOutageHours: z.number().min(0).default(0),
  completeness: z.number().min(0).max(1).default(1),
});
export type WeatherMetrics = z.infer<typeof WeatherMetricsSchema>;

export const CascadeContributionSchema = z.object({
  sourceUtility: z.enum(['power', 'weather']),
  points: z.number(),
  label: z.string(),
});
export type CascadeContribution = z.infer<typeof CascadeContributionSchema>;

export const FactorImpactSchema = z.object({
  factor: z.string(),
  impact: z.number().min(0).max(100),
});
export type FactorImpact = z.infer<typeof FactorImpactSchema>;

export const ZoneRiskSnapshotSchema = z.object({
  zoneId: z.string(),
  slug: z.string(),
  name: z.string(),
  province: z.string().optional(),
  municipality: z.string().optional(),
  zoneKind: ZoneKindSchema.optional(),
  electricCoop: z.string().optional(),
  waterDistrict: z.string().optional(),
  centroid: z.tuple([z.number(), z.number()]).optional(),
  feederGroup: z.string(),
  scores: z.object({
    composite: z.number().int().min(0).max(100),
    power: z.number().int().min(0).max(100),
    water: z.number().int().min(0).max(100),
    internet: z.number().int().min(0).max(100),
  }),
  tiers: z.object({
    composite: SeverityTierSchema,
    power: SeverityTierSchema,
    water: SeverityTierSchema,
    internet: SeverityTierSchema,
  }),
  confidence: z.object({
    score: z.number().min(0).max(1),
    tier: ConfidenceTierSchema,
    stale: z.boolean(),
  }),
  cascades: z.object({
    water: z.array(CascadeContributionSchema),
    internet: z.array(CascadeContributionSchema),
  }),
  topDrivers: z.array(FactorImpactSchema),
});
export type ZoneRiskSnapshot = z.infer<typeof ZoneRiskSnapshotSchema>;

export const LatestRiskResponseSchema = z.object({
  runId: z.string(),
  mode: RunModeSchema,
  scenarioSlug: z.string().nullable(),
  modelVersion: z.string(),
  computedAt: z.string(),
  upstreamTimestamp: z.string(),
  upstreamAgeMinutes: z.number().min(0),
  stale: z.boolean(),
  overallConfidence: z.object({
    score: z.number().min(0).max(1),
    tier: ConfidenceTierSchema,
  }),
  weatherSummary: WeatherMetricsSchema,
  zones: z.array(ZoneRiskSnapshotSchema),
  disclaimer: z.string(),
});
export type LatestRiskResponse = z.infer<typeof LatestRiskResponseSchema>;

export const BriefingResponseSchema = z.object({
  runId: z.string(),
  zoneSlug: z.string().nullable(),
  summaryText: z.string(),
  generator: z.enum(['template', 'llm']),
  modelId: z.string().nullable(),
  createdAt: z.string(),
});
export type BriefingResponse = z.infer<typeof BriefingResponseSchema>;

export const HealthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  storeMode: z.enum(['supabase', 'local']),
  latestLiveIngestAt: z.string().nullable(),
  upstreamAgeMinutes: z.number().nullable(),
  stale: z.boolean(),
  zoneCount: z.number().int(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
