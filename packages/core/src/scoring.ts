import type {
  CascadeContribution,
  ConfidenceTier,
  FactorImpact,
  SeverityTier,
  WeatherMetrics,
  ZoneProfile,
  ZoneRiskSnapshot,
} from './contracts.js';

export const MODEL_VERSION = 'cascade-v1';
export const STALE_THRESHOLD_MINUTES = 90;
export const HONEST_DISCLAIMER =
  'Predictive risk estimate based on weather forecasts and zone vulnerability modeling—not live utility telemetry or official CASURECO, MNWD, or telco dispatch.';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function scoreToTier(score: number): SeverityTier {
  if (score < 25) return 'low';
  if (score < 50) return 'moderate';
  if (score < 75) return 'high';
  return 'critical';
}

export function confidenceToTier(score: number): ConfidenceTier {
  if (score < 0.45) return 'low';
  if (score < 0.75) return 'medium';
  return 'high';
}

export function computeWindHazard(gustKmh: number, speedKmh: number): number {
  const effectiveWind = Math.max(gustKmh, speedKmh * 1.25);
  if (effectiveWind <= 25) return 0.04;
  if (effectiveWind <= 55) return 0.04 + ((effectiveWind - 25) / 30) * 0.36;
  if (effectiveWind <= 90) return 0.4 + ((effectiveWind - 55) / 35) * 0.42;
  if (effectiveWind <= 140) return 0.82 + ((effectiveWind - 90) / 50) * 0.16;
  return 0.98;
}

export function computeRainSaturationHazard(rain3hMm: number, rain24hMm: number): number {
  const shortTerm = clamp(rain3hMm / 65, 0, 1);
  const dailySat = clamp(rain24hMm / 200, 0, 1);
  return clamp(0.55 * shortTerm + 0.45 * dailySat, 0, 1);
}

export function computeStormHazard(wmoCode: number): number {
  if (wmoCode >= 95) return 0.95; // Thunderstorm / hail
  if (wmoCode >= 80) return 0.65; // Violent rain showers
  if (wmoCode >= 61) return 0.42; // Moderate to heavy rain
  if (wmoCode >= 51) return 0.2;  // Drizzle
  return 0.05;
}

export function computeConfidence(
  upstreamAgeMinutes: number,
  completeness: number
): { score: number; tier: ConfidenceTier; stale: boolean } {
  let freshnessFactor = 1.0;
  if (upstreamAgeMinutes > 180) {
    freshnessFactor = 0.3;
  } else if (upstreamAgeMinutes > STALE_THRESHOLD_MINUTES) {
    freshnessFactor = 0.58;
  } else if (upstreamAgeMinutes > 30) {
    freshnessFactor = 0.85;
  }

  const score = Number(clamp(freshnessFactor * clamp(completeness, 0.2, 1), 0, 1).toFixed(3));
  const stale = upstreamAgeMinutes > STALE_THRESHOLD_MINUTES;
  return {
    score,
    tier: confidenceToTier(score),
    stale,
  };
}

export function scoreZone(
  zone: ZoneProfile,
  weather: WeatherMetrics,
  confidence: { score: number; tier: ConfidenceTier; stale: boolean }
): ZoneRiskSnapshot {
  const windHazard = computeWindHazard(weather.windGustKmh, weather.windSpeedKmh);
  const rainHazard = computeRainSaturationHazard(weather.rain3hMm, weather.rain24hMm);
  const stormHazard = computeStormHazard(weather.wmoCode);
  const floodExposureNorm = (zone.floodSusceptibility - 1) / 4; // 0..1

  // 1. Power Outage Risk (wind/treefall + saturation + flood transformer exposure)
  const powerVulnerability =
    0.72 + 0.42 * zone.canopyExposure + 0.18 * floodExposureNorm;
  const rawPowerHazard = 0.46 * windHazard + 0.30 * rainHazard + 0.24 * stormHazard;
  const powerScore = Math.round(clamp(rawPowerHazard * powerVulnerability * 100, 0, 100));

  // 2. Water Service Risk (Power->Pump cascade + Flood/Turbidity pathway)
  const pumpCascadePoints =
    0.60 * powerScore * zone.pumpPowerDependency * (1 - zone.backupMitigation * 0.75);
  const turbidityDirectPoints =
    0.40 * clamp(0.65 * rainHazard + 0.35 * floodExposureNorm * rainHazard, 0, 1) *
    (0.75 + 0.45 * floodExposureNorm) *
    100;
  const waterScore = Math.round(clamp(pumpCascadePoints + turbidityDirectPoints, 0, 100));

  // 3. Internet / Connectivity Risk (CPE power + Cell/OLT battery exhaustion + Fiber flood/wind)
  const cpePowerPoints = 0.36 * powerScore;
  // Time-lagged battery exhaustion: ramps up when power risk >= 55 persists past ~2.5h
  const batteryStress =
    powerScore >= 55 && weather.sustainedOutageHours > 0
      ? clamp((weather.sustainedOutageHours - 1.5) / 5.0, 0, 1) * (powerScore / 100)
      : 0;
  const batteryCascadePoints = 0.34 * batteryStress * 100;
  const physicalFiberPoints =
    0.30 *
    clamp(0.55 * windHazard * zone.canopyExposure + 0.45 * rainHazard * zone.fiberFloodExposure, 0, 1) *
    100;
  const internetScore = Math.round(
    clamp(cpePowerPoints + batteryCascadePoints + physicalFiberPoints, 0, 100)
  );

  // Composite: weighted blend ensuring critical single-utility failures pull composite up
  const weightedComposite = 0.45 * powerScore + 0.30 * waterScore + 0.25 * internetScore;
  const maxUtility = Math.max(powerScore, waterScore, internetScore);
  const compositeScore = Math.round(
    clamp(0.75 * weightedComposite + 0.25 * maxUtility, 0, 100)
  );

  const waterCascades: CascadeContribution[] = [
    {
      sourceUtility: 'power',
      points: Math.round(pumpCascadePoints),
      label: 'Power -> Booster pump dependency',
    },
    {
      sourceUtility: 'weather',
      points: Math.round(turbidityDirectPoints),
      label: 'Runoff turbidity & flood corridor',
    },
  ];

  const internetCascades: CascadeContribution[] = [
    {
      sourceUtility: 'power',
      points: Math.round(cpePowerPoints),
      label: 'Power -> Home router/ONT loss',
    },
    {
      sourceUtility: 'power',
      points: Math.round(batteryCascadePoints),
      label:
        weather.sustainedOutageHours > 0
          ? `Cell/OLT battery decay (${weather.sustainedOutageHours}h)`
          : 'Cell/OLT battery reserve intact',
    },
    {
      sourceUtility: 'weather',
      points: Math.round(physicalFiberPoints),
      label: 'Aerial drop wind & manhole flood',
    },
  ];

  const topDrivers: FactorImpact[] = [
    { factor: 'Wind gust & canopy exposure', impact: Math.round(windHazard * (0.65 + 0.35 * zone.canopyExposure) * 100) },
    { factor: 'Rainfall saturation & flood tier', impact: Math.round(rainHazard * (0.6 + 0.4 * floodExposureNorm) * 100) },
    { factor: 'Power -> Water/Telecom cascade', impact: Math.round(Math.max(pumpCascadePoints, cpePowerPoints + batteryCascadePoints)) },
  ].sort((a, b) => b.impact - a.impact);

  return {
    zoneId: zone.slug,
    slug: zone.slug,
    name: zone.name,
    feederGroup: zone.feederGroup,
    scores: {
      composite: compositeScore,
      power: powerScore,
      water: waterScore,
      internet: internetScore,
    },
    tiers: {
      composite: scoreToTier(compositeScore),
      power: scoreToTier(powerScore),
      water: scoreToTier(waterScore),
      internet: scoreToTier(internetScore),
    },
    confidence,
    cascades: {
      water: waterCascades,
      internet: internetCascades,
    },
    topDrivers,
  };
}

export function scoreAllZones(
  zones: ZoneProfile[],
  weather: WeatherMetrics,
  upstreamAgeMinutes: number
): {
  zones: ZoneRiskSnapshot[];
  overallConfidence: { score: number; tier: ConfidenceTier; stale: boolean };
} {
  const confidence = computeConfidence(upstreamAgeMinutes, weather.completeness);
  const scored = zones.map((zone) => scoreZone(zone, weather, confidence));
  return {
    zones: scored,
    overallConfidence: confidence,
  };
}
