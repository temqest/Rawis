import type {
  CascadeContribution,
  ConfidenceTier,
  FactorImpact,
  SeverityTier,
  WeatherMetrics,
  ZoneProfile,
  ZoneRiskSnapshot,
} from './contracts.js';

export const MODEL_VERSION = 'cascade-v2-bicol';
export const STALE_THRESHOLD_MINUTES = 90;
export const HONEST_DISCLAIMER =
  'Predictive risk estimate across Bicol Region (Region V) based on weather forecasts and zone vulnerability modeling—not live utility telemetry or official CASURECO, ALECO, CANORECO, SORECO, FICELCO, MASELCO, water district, or telco dispatch.';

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

function deterministicJitter(slug: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * Spatial weather modulation across Bicol Region so Pacific-facing coasts,
 * Bicol River Basin lowlands, Mayon/Isarog slopes, and island provinces show
 * realistic meteorological gradients instead of uniform single-point weather.
 */
export function deriveZoneWeather(
  zone: ZoneProfile,
  baseWeather: WeatherMetrics,
  scenarioSlug?: string | null
): WeatherMetrics {
  const [lon, lat] = zone.centroid ?? [123.22, 13.63];
  const province = zone.province ?? 'Camarines Sur';
  const coastal = zone.coastalExposure ?? 0.2;
  const microNoise = (deterministicJitter(zone.slug, 19) - 0.5) * 0.08;

  // Pacific northeast exposure (Catanduanes, Cam Norte, Partido, eastern Albay/Sorsogon)
  const pacificFactor = clamp(
    (lon - 122.7) * 0.25 + (lat - 12.6) * 0.14 + coastal * 0.22,
    0.78,
    1.32
  );

  let windScale = 0.92 + (pacificFactor - 0.9) * 0.7 + microNoise;
  let rainScale = 0.92 + (zone.floodSusceptibility - 1) * 0.04 + microNoise;
  let outageBonus = 0;

  if (scenarioSlug === 'signal-4') {
    // Typhoon corridor tracking WNW across Catanduanes -> Cam Sur -> Cam Norte
    const trackDist = Math.abs(lat - (13.65 + (123.4 - lon) * 0.32));
    const eyewallBoost = clamp(1.16 - trackDist * 0.42, 0.52, 1.24);
    windScale = eyewallBoost * (0.88 + coastal * 0.24) + microNoise;
    rainScale = clamp(eyewallBoost * 1.06, 0.62, 1.28) + microNoise;
    outageBonus = province === 'Catanduanes' ? 1.5 : province === 'Camarines Norte' ? 1.0 : 0;
  } else if (scenarioSlug === 'signal-2') {
    windScale = (province === 'Catanduanes' || province === 'Camarines Norte' ? 1.22 : 0.96 + coastal * 0.2) + microNoise;
    rainScale = (province === 'Albay' || province === 'Camarines Sur' ? 1.12 : 0.94) + microNoise;
  } else if (scenarioSlug === 'shearline-flood') {
    // Shearline dumps intense rain on Bicol River Basin (Cam Sur), Albay & Sorsogon
    const basinBoost =
      province === 'Camarines Sur' || province === 'Albay' || province === 'Sorsogon'
        ? 1.18
        : province === 'Masbate'
        ? 0.72
        : 0.96;
    rainScale = basinBoost + (zone.floodSusceptibility - 1) * 0.05 + microNoise;
    windScale = (0.85 + coastal * 0.35) + microNoise;
  } else {
    // Nominal / Live: northeast amihan gusts over Catanduanes, Cam Norte & mountain slopes
    const amihanBoost =
      province === 'Catanduanes' || province === 'Camarines Norte'
        ? 1.45
        : zone.elevationMeanM > 40
        ? 1.28
        : 0.95 + coastal * 0.35;
    windScale = amihanBoost + microNoise;
    rainScale = (province === 'Sorsogon' || province === 'Albay' || province === 'Catanduanes' ? 1.35 : 0.95) + microNoise;
  }

  return {
    windSpeedKmh: Number(clamp(baseWeather.windSpeedKmh * windScale, 0, 280).toFixed(1)),
    windGustKmh: Number(clamp(baseWeather.windGustKmh * windScale, 0, 340).toFixed(1)),
    rain3hMm: Number(clamp(baseWeather.rain3hMm * rainScale, 0, 300).toFixed(1)),
    rain24hMm: Number(clamp(baseWeather.rain24hMm * rainScale, 0, 700).toFixed(1)),
    wmoCode: baseWeather.wmoCode,
    sustainedOutageHours: Number(clamp(baseWeather.sustainedOutageHours + outageBonus, 0, 48).toFixed(1)),
    completeness: baseWeather.completeness,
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
  const coastal = zone.coastalExposure ?? 0.2;

  // Chronic baseline operational load (grid age, salt spray, vegetation, pump reliance)
  // ensures realistic non-flat differentiation across Bicol even in calm/live periods
  const chronicPowerBaseline =
    4 + 12 * zone.canopyExposure + 8 * coastal + (1 - zone.backupMitigation) * 4;
  const chronicWaterBaseline =
    3 + 11 * floodExposureNorm + 7 * zone.pumpPowerDependency * (1 - zone.backupMitigation * 0.6);
  const chronicFiberBaseline =
    3 + 11 * zone.fiberFloodExposure + 6 * zone.canopyExposure + 5 * coastal;

  // 1. Power Outage Risk (wind/treefall + saturation + flood transformer exposure)
  const powerVulnerability =
    0.72 + 0.40 * zone.canopyExposure + 0.16 * floodExposureNorm + 0.10 * coastal;
  const rawPowerHazard = 0.46 * windHazard + 0.30 * rainHazard + 0.24 * stormHazard;
  const powerScore = Math.round(
    clamp(chronicPowerBaseline + rawPowerHazard * powerVulnerability * 92, 0, 100)
  );

  // 2. Water Service Risk (Power->Pump cascade + Flood/Turbidity pathway)
  const pumpCascadePoints =
    0.58 * powerScore * zone.pumpPowerDependency * (1 - zone.backupMitigation * 0.72);
  const turbidityDirectPoints =
    0.42 *
    clamp(0.62 * rainHazard + 0.38 * floodExposureNorm * rainHazard, 0, 1) *
    (0.75 + 0.45 * floodExposureNorm) *
    94;
  const waterScore = Math.round(
    clamp(chronicWaterBaseline + pumpCascadePoints + turbidityDirectPoints, 0, 100)
  );

  // 3. Internet / Connectivity Risk (CPE power + Cell/OLT battery exhaustion + Fiber flood/wind)
  const cpePowerPoints = 0.34 * powerScore;
  const batteryStress =
    powerScore >= 55 && weather.sustainedOutageHours > 0
      ? clamp((weather.sustainedOutageHours - 1.5) / 5.0, 0, 1) * (powerScore / 100)
      : 0;
  const batteryCascadePoints = 0.34 * batteryStress * 100;
  const physicalFiberPoints =
    0.30 *
    clamp(0.52 * windHazard * zone.canopyExposure + 0.48 * rainHazard * zone.fiberFloodExposure, 0, 1) *
    95;
  const internetScore = Math.round(
    clamp(chronicFiberBaseline + cpePowerPoints + batteryCascadePoints + physicalFiberPoints, 0, 100)
  );

  // Composite: weighted blend ensuring critical single-utility failures pull composite up
  const weightedComposite = 0.44 * powerScore + 0.30 * waterScore + 0.26 * internetScore;
  const maxUtility = Math.max(powerScore, waterScore, internetScore);
  const compositeScore = Math.round(
    clamp(0.74 * weightedComposite + 0.26 * maxUtility, 0, 100)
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
    {
      factor: 'Wind gust & canopy exposure',
      impact: Math.round(clamp(windHazard * (0.65 + 0.35 * zone.canopyExposure) * 100 + zone.canopyExposure * 12, 0, 100)),
    },
    {
      factor: 'Rainfall saturation & flood tier',
      impact: Math.round(clamp(rainHazard * (0.6 + 0.4 * floodExposureNorm) * 100 + floodExposureNorm * 14, 0, 100)),
    },
    {
      factor: 'Power -> Water/Telecom cascade',
      impact: Math.round(clamp(Math.max(pumpCascadePoints, cpePowerPoints + batteryCascadePoints), 0, 100)),
    },
  ].sort((a, b) => b.impact - a.impact);

  return {
    zoneId: zone.slug,
    slug: zone.slug,
    name: zone.name,
    province: zone.province,
    municipality: zone.municipality,
    zoneKind: zone.zoneKind,
    electricCoop: zone.electricCoop,
    waterDistrict: zone.waterDistrict,
    centroid: zone.centroid,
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
  upstreamAgeMinutes: number,
  options?: { scenarioSlug?: string | null; provinceWeather?: Record<string, WeatherMetrics> }
): {
  zones: ZoneRiskSnapshot[];
  overallConfidence: { score: number; tier: ConfidenceTier; stale: boolean };
} {
  const confidence = computeConfidence(upstreamAgeMinutes, weather.completeness);
  const scored = zones.map((zone) => {
    const provWeather = zone.province ? options?.provinceWeather?.[zone.province] : undefined;
    const localWeather = deriveZoneWeather(zone, provWeather ?? weather, options?.scenarioSlug);
    return scoreZone(zone, localWeather, confidence);
  });
  return {
    zones: scored,
    overallConfidence: confidence,
  };
}
