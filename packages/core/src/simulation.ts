import type { WeatherMetrics, ZoneProfile, ZoneRiskSnapshot } from './contracts.js';
import { clamp, computeConfidence, scoreZone } from './scoring.js';

export interface StormTrackKeyframe {
  hourOffset: number;
  phaseLabel: string;
  eyeCoordinates: [number, number]; // [lon, lat]
  maxWindKmh: number;
  maxGustKmh: number;
  rain3hMm: number;
  rain24hMm: number;
  wmoCode: number;
  eyewallRadiusKm: number;
  galeRadiusKm: number;
}

export interface StormTrackPreset {
  id: string;
  name: string;
  shortLabel: string;
  signalLevel: string;
  description: string;
  keyframes: StormTrackKeyframe[];
}

export interface StormEyeState {
  hourOffset: number;
  phaseLabel: string;
  eyeCoordinates: [number, number];
  maxWindKmh: number;
  maxGustKmh: number;
  rain3hMm: number;
  rain24hMm: number;
  wmoCode: number;
  eyewallRadiusKm: number;
  galeRadiusKm: number;
}

export interface StormImpactSummary {
  totalZones: number;
  compositeHighCritCount: number;
  powerHighCritCount: number;
  waterHighCritCount: number;
  internetHighCritCount: number;
  avgCompositeScore: number;
  peakZoneGustKmh: number;
  maxOutageHours: number;
}

export interface StormSimulationFrame {
  preset: StormTrackPreset;
  eye: StormEyeState;
  zones: ZoneRiskSnapshot[];
  impact: StormImpactSummary;
  traversedPath: [number, number][];
  fullPath: [number, number][];
}

export const SIM_MIN_HOUR = -12;
export const SIM_MAX_HOUR = 24;

export interface BicolWaypoint {
  id: string;
  label: string;
  coordinates: [number, number];
}

export const BICOL_WAYPOINTS: BicolWaypoint[] = [
  { id: 'philippine-sea', label: 'Philippine Sea (East)', coordinates: [125.05, 13.45] },
  { id: 'catanduanes', label: 'Catanduanes (Virac)', coordinates: [124.22, 13.6] },
  { id: 'partido', label: 'Partido / Lagonoy Gulf', coordinates: [123.72, 13.68] },
  { id: 'naga-city', label: 'Naga City (Cam Sur)', coordinates: [123.22, 13.63] },
  { id: 'legazpi', label: 'Legazpi / Albay', coordinates: [123.73, 13.14] },
  { id: 'sorsogon', label: 'Sorsogon Bay', coordinates: [124.01, 12.97] },
  { id: 'cam-norte', label: 'Daet (Camarines Norte)', coordinates: [122.95, 14.11] },
  { id: 'ragay-gulf', label: 'Ragay Gulf (West)', coordinates: [122.55, 13.98] },
  { id: 'masbate', label: 'Masbate', coordinates: [123.62, 12.37] },
  { id: 'luzon-exit', label: 'Quezon / Luzon Exit', coordinates: [121.5, 14.5] },
];

export interface CustomStormConfig {
  name: string;
  entryCoordinates: [number, number];
  landfallCoordinates: [number, number];
  exitCoordinates: [number, number];
  peakWindKmh: number;
  peakGustKmh: number;
  peakRain24hMm: number;
  eyewallRadiusKm: number;
}

export function getPagasaSignalLabel(windKmh: number): string {
  if (windKmh >= 185) return 'TCWS #5';
  if (windKmh >= 118) return 'TCWS #4';
  if (windKmh >= 89) return 'TCWS #3';
  if (windKmh >= 62) return 'TCWS #2';
  return 'TCWS #1';
}

export function buildCustomStormPreset(config: CustomStormConfig): StormTrackPreset {
  const signalLevel = getPagasaSignalLabel(config.peakWindKmh);
  const galeRadiusKm = Math.round(clamp(config.eyewallRadiusKm * 3.8, 90, 210));
  const wmoPeak = config.peakGustKmh >= 95 || config.peakRain24hMm >= 150 ? 95 : 81;

  const interpCoord = (
    a: [number, number],
    b: [number, number],
    t: number
  ): [number, number] => [
    Number((a[0] + (b[0] - a[0]) * t).toFixed(4)),
    Number((a[1] + (b[1] - a[1]) * t).toFixed(4)),
  ];

  const peakRain3h = Math.round(clamp(config.peakRain24hMm * 0.28, 12, 120));

  return {
    id: 'custom-storm',
    name: config.name.trim() || 'Custom Storm Scenario',
    shortLabel: config.name.trim() || 'Custom Storm',
    signalLevel,
    description: `Custom ${signalLevel} track (${config.peakGustKmh} km/h peak gusts, ${config.peakRain24hMm} mm 24h rain).`,
    keyframes: [
      {
        hourOffset: -12,
        phaseLabel: 'Approaching Entry Corridor',
        eyeCoordinates: config.entryCoordinates,
        maxWindKmh: Math.round(config.peakWindKmh * 0.78),
        maxGustKmh: Math.round(config.peakGustKmh * 0.78),
        rain3hMm: Math.round(peakRain3h * 0.35),
        rain24hMm: Math.round(config.peakRain24hMm * 0.3),
        wmoCode: 81,
        eyewallRadiusKm: config.eyewallRadiusKm,
        galeRadiusKm,
      },
      {
        hourOffset: -6,
        phaseLabel: 'Outer Bands & Feeder Impact',
        eyeCoordinates: interpCoord(config.entryCoordinates, config.landfallCoordinates, 0.55),
        maxWindKmh: Math.round(config.peakWindKmh * 0.94),
        maxGustKmh: Math.round(config.peakGustKmh * 0.94),
        rain3hMm: Math.round(peakRain3h * 0.72),
        rain24hMm: Math.round(config.peakRain24hMm * 0.65),
        wmoCode: wmoPeak,
        eyewallRadiusKm: config.eyewallRadiusKm,
        galeRadiusKm: Math.round(galeRadiusKm * 1.05),
      },
      {
        hourOffset: 0,
        phaseLabel: 'Peak Eyewall Landfall',
        eyeCoordinates: config.landfallCoordinates,
        maxWindKmh: config.peakWindKmh,
        maxGustKmh: config.peakGustKmh,
        rain3hMm: peakRain3h,
        rain24hMm: config.peakRain24hMm,
        wmoCode: wmoPeak,
        eyewallRadiusKm: config.eyewallRadiusKm,
        galeRadiusKm: Math.round(galeRadiusKm * 1.1),
      },
      {
        hourOffset: 6,
        phaseLabel: 'Post-Landfall Cascade Peak',
        eyeCoordinates: interpCoord(config.landfallCoordinates, config.exitCoordinates, 0.35),
        maxWindKmh: Math.round(config.peakWindKmh * 0.76),
        maxGustKmh: Math.round(config.peakGustKmh * 0.76),
        rain3hMm: Math.round(peakRain3h * 0.65),
        rain24hMm: Math.round(config.peakRain24hMm * 1.05),
        wmoCode: wmoPeak,
        eyewallRadiusKm: config.eyewallRadiusKm + 4,
        galeRadiusKm,
      },
      {
        hourOffset: 12,
        phaseLabel: 'Battery Exhaustion & Runoff',
        eyeCoordinates: interpCoord(config.landfallCoordinates, config.exitCoordinates, 0.68),
        maxWindKmh: Math.round(config.peakWindKmh * 0.55),
        maxGustKmh: Math.round(config.peakGustKmh * 0.55),
        rain3hMm: Math.round(peakRain3h * 0.35),
        rain24hMm: Math.round(config.peakRain24hMm * 0.85),
        wmoCode: 81,
        eyewallRadiusKm: config.eyewallRadiusKm + 4,
        galeRadiusKm: Math.round(galeRadiusKm * 0.9),
      },
      {
        hourOffset: 24,
        phaseLabel: 'Recovery & Feeder Restoration',
        eyeCoordinates: config.exitCoordinates,
        maxWindKmh: Math.round(config.peakWindKmh * 0.35),
        maxGustKmh: Math.round(config.peakGustKmh * 0.38),
        rain3hMm: Math.round(peakRain3h * 0.14),
        rain24hMm: Math.round(config.peakRain24hMm * 0.45),
        wmoCode: 61,
        eyewallRadiusKm: config.eyewallRadiusKm,
        galeRadiusKm: Math.round(galeRadiusKm * 0.75),
      },
    ],
  };
}

export interface PhtTimeDisplay {
  timeLabel: string;
  dateLabel: string;
  fullLabel: string;
}

/**
 * Formats a Philippine Standard Time (UTC+8) timestamp given a local PHT anchor
 * (YYYY-MM-DDTHH:mm) and a relative simulation hourOffset.
 */
export function formatPhtTime(landfallLocalIso: string, hourOffset: number): PhtTimeDisplay {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(landfallLocalIso.trim());
  const baseMs = match
    ? Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5])
      ) -
      8 * 3600_000
    : Date.now();

  const targetMs = baseMs + Math.round(hourOffset * 3600_000);
  const phtDate = new Date(targetMs + 8 * 3600_000);

  const hours24 = phtDate.getUTCHours();
  const mins = phtDate.getUTCMinutes();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const timeLabel = `${hours12}:${String(mins).padStart(2, '0')} ${period} PHT`;

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dateLabel = `${months[phtDate.getUTCMonth()] ?? 'Jan'} ${phtDate.getUTCDate()}`;

  return {
    timeLabel,
    dateLabel,
    fullLabel: `${timeLabel} · ${dateLabel}`,
  };
}

export const STORM_TRACK_PRESETS: StormTrackPreset[] = [
  {
    id: 'super-typhoon-wnw',
    name: 'Super Typhoon (Signal #5 · WNW)',
    shortLabel: 'Super Typhoon #5',
    signalLevel: 'TCWS #5',
    description:
      'Cat-5 eyewall tracking WNW from Catanduanes across Partido, Naga City, and Camarines Norte.',
    keyframes: [
      {
        hourOffset: -12,
        phaseLabel: 'Approaching Philippine Sea',
        eyeCoordinates: [125.05, 13.45],
        maxWindKmh: 165,
        maxGustKmh: 205,
        rain3hMm: 22,
        rain24hMm: 65,
        wmoCode: 81,
        eyewallRadiusKm: 32,
        galeRadiusKm: 135,
      },
      {
        hourOffset: -6,
        phaseLabel: 'Catanduanes Landfall',
        eyeCoordinates: [124.22, 13.6],
        maxWindKmh: 185,
        maxGustKmh: 225,
        rain3hMm: 48,
        rain24hMm: 145,
        wmoCode: 95,
        eyewallRadiusKm: 34,
        galeRadiusKm: 150,
      },
      {
        hourOffset: 0,
        phaseLabel: 'Naga & Cam Sur Eyewall',
        eyeCoordinates: [123.22, 13.63],
        maxWindKmh: 175,
        maxGustKmh: 215,
        rain3hMm: 64,
        rain24hMm: 230,
        wmoCode: 95,
        eyewallRadiusKm: 36,
        galeRadiusKm: 155,
      },
      {
        hourOffset: 6,
        phaseLabel: 'Cam Norte Exit & Cascade Peak',
        eyeCoordinates: [122.55, 13.98],
        maxWindKmh: 145,
        maxGustKmh: 180,
        rain3hMm: 42,
        rain24hMm: 245,
        wmoCode: 95,
        eyewallRadiusKm: 38,
        galeRadiusKm: 145,
      },
      {
        hourOffset: 12,
        phaseLabel: 'Post-Landfall Battery Exhaustion',
        eyeCoordinates: [121.85, 14.32],
        maxWindKmh: 110,
        maxGustKmh: 140,
        rain3hMm: 24,
        rain24hMm: 210,
        wmoCode: 81,
        eyewallRadiusKm: 38,
        galeRadiusKm: 130,
      },
      {
        hourOffset: 24,
        phaseLabel: 'Recovery & Feeder Restoration',
        eyeCoordinates: [120.75, 14.8],
        maxWindKmh: 65,
        maxGustKmh: 85,
        rain3hMm: 8,
        rain24hMm: 120,
        wmoCode: 61,
        eyewallRadiusKm: 35,
        galeRadiusKm: 110,
      },
    ],
  },
  {
    id: 'basin-shearline-cyclone',
    name: 'Typhoon + Shearline Flood (Signal #3)',
    shortLabel: 'Basin Flood #3',
    signalLevel: 'TCWS #3',
    description:
      'Slow-moving cyclone + shearline dumping extreme rainfall across Albay, Sorsogon, and the Bicol River Basin.',
    keyframes: [
      {
        hourOffset: -12,
        phaseLabel: 'Pre-Landfall Rainbands',
        eyeCoordinates: [124.85, 12.82],
        maxWindKmh: 88,
        maxGustKmh: 115,
        rain3hMm: 36,
        rain24hMm: 120,
        wmoCode: 81,
        eyewallRadiusKm: 38,
        galeRadiusKm: 155,
      },
      {
        hourOffset: -6,
        phaseLabel: 'Sorsogon–Albay Passage',
        eyeCoordinates: [124.02, 13.02],
        maxWindKmh: 105,
        maxGustKmh: 138,
        rain3hMm: 62,
        rain24hMm: 210,
        wmoCode: 95,
        eyewallRadiusKm: 40,
        galeRadiusKm: 165,
      },
      {
        hourOffset: 0,
        phaseLabel: 'Bicol River Basin Deluge',
        eyeCoordinates: [123.42, 13.34],
        maxWindKmh: 102,
        maxGustKmh: 132,
        rain3hMm: 78,
        rain24hMm: 295,
        wmoCode: 95,
        eyewallRadiusKm: 42,
        galeRadiusKm: 175,
      },
      {
        hourOffset: 6,
        phaseLabel: 'Peak Flood & Pump Cascade',
        eyeCoordinates: [122.95, 13.68],
        maxWindKmh: 85,
        maxGustKmh: 112,
        rain3hMm: 64,
        rain24hMm: 320,
        wmoCode: 95,
        eyewallRadiusKm: 42,
        galeRadiusKm: 170,
      },
      {
        hourOffset: 12,
        phaseLabel: 'Sustained Basin Inundation',
        eyeCoordinates: [122.4, 13.98],
        maxWindKmh: 68,
        maxGustKmh: 90,
        rain3hMm: 38,
        rain24hMm: 280,
        wmoCode: 81,
        eyewallRadiusKm: 40,
        galeRadiusKm: 150,
      },
      {
        hourOffset: 24,
        phaseLabel: 'Receding Runoff',
        eyeCoordinates: [121.5, 14.32],
        maxWindKmh: 45,
        maxGustKmh: 62,
        rain3hMm: 14,
        rain24hMm: 170,
        wmoCode: 61,
        eyewallRadiusKm: 35,
        galeRadiusKm: 120,
      },
    ],
  },
  {
    id: 'tropical-storm-signal2',
    name: 'Tropical Storm (Signal #2 · Coastal)',
    shortLabel: 'Tropical Storm #2',
    signalLevel: 'TCWS #2',
    description:
      'Fast-moving tropical storm grazing Catanduanes and Camarines Norte coastal feeders.',
    keyframes: [
      {
        hourOffset: -12,
        phaseLabel: 'Outer Squall Line',
        eyeCoordinates: [125.1, 13.35],
        maxWindKmh: 58,
        maxGustKmh: 76,
        rain3hMm: 18,
        rain24hMm: 52,
        wmoCode: 61,
        eyewallRadiusKm: 30,
        galeRadiusKm: 115,
      },
      {
        hourOffset: -6,
        phaseLabel: 'Catanduanes Coastal Brush',
        eyeCoordinates: [124.32, 13.78],
        maxWindKmh: 72,
        maxGustKmh: 96,
        rain3hMm: 34,
        rain24hMm: 105,
        wmoCode: 81,
        eyewallRadiusKm: 32,
        galeRadiusKm: 125,
      },
      {
        hourOffset: 0,
        phaseLabel: 'San Miguel Bay & Cam Norte',
        eyeCoordinates: [123.45, 14.02],
        maxWindKmh: 74,
        maxGustKmh: 98,
        rain3hMm: 40,
        rain24hMm: 132,
        wmoCode: 81,
        eyewallRadiusKm: 34,
        galeRadiusKm: 130,
      },
      {
        hourOffset: 6,
        phaseLabel: 'Northern Feeder Gusts',
        eyeCoordinates: [122.72, 14.28],
        maxWindKmh: 64,
        maxGustKmh: 84,
        rain3hMm: 26,
        rain24hMm: 120,
        wmoCode: 80,
        eyewallRadiusKm: 32,
        galeRadiusKm: 120,
      },
      {
        hourOffset: 12,
        phaseLabel: 'Exiting Luzon Strait',
        eyeCoordinates: [122.0, 14.55],
        maxWindKmh: 52,
        maxGustKmh: 68,
        rain3hMm: 14,
        rain24hMm: 92,
        wmoCode: 61,
        eyewallRadiusKm: 30,
        galeRadiusKm: 105,
      },
      {
        hourOffset: 24,
        phaseLabel: 'Clearance & Line Inspection',
        eyeCoordinates: [120.9, 14.92],
        maxWindKmh: 34,
        maxGustKmh: 48,
        rain3hMm: 4,
        rain24hMm: 45,
        wmoCode: 51,
        eyewallRadiusKm: 28,
        galeRadiusKm: 90,
      },
    ],
  },
];

export function haversineDistanceKm(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function interpolateStormState(
  preset: StormTrackPreset,
  rawHourOffset: number
): StormEyeState {
  const hourOffset = clamp(rawHourOffset, SIM_MIN_HOUR, SIM_MAX_HOUR);
  const frames = preset.keyframes;
  if (frames.length === 0) {
    throw new Error(`Storm preset ${preset.id} has no keyframes`);
  }

  if (hourOffset <= frames[0]!.hourOffset) {
    const f = frames[0]!;
    return { ...f, hourOffset };
  }

  const last = frames[frames.length - 1]!;
  if (hourOffset >= last.hourOffset) {
    return { ...last, hourOffset };
  }

  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i]!;
    const b = frames[i + 1]!;
    if (hourOffset >= a.hourOffset && hourOffset <= b.hourOffset) {
      const span = b.hourOffset - a.hourOffset || 1;
      const t = (hourOffset - a.hourOffset) / span;
      return {
        hourOffset,
        phaseLabel: t < 0.5 ? a.phaseLabel : b.phaseLabel,
        eyeCoordinates: [
          Number(lerp(a.eyeCoordinates[0], b.eyeCoordinates[0], t).toFixed(4)),
          Number(lerp(a.eyeCoordinates[1], b.eyeCoordinates[1], t).toFixed(4)),
        ],
        maxWindKmh: Number(lerp(a.maxWindKmh, b.maxWindKmh, t).toFixed(1)),
        maxGustKmh: Number(lerp(a.maxGustKmh, b.maxGustKmh, t).toFixed(1)),
        rain3hMm: Number(lerp(a.rain3hMm, b.rain3hMm, t).toFixed(1)),
        rain24hMm: Number(lerp(a.rain24hMm, b.rain24hMm, t).toFixed(1)),
        wmoCode: t < 0.5 ? a.wmoCode : b.wmoCode,
        eyewallRadiusKm: Number(lerp(a.eyewallRadiusKm, b.eyewallRadiusKm, t).toFixed(1)),
        galeRadiusKm: Number(lerp(a.galeRadiusKm, b.galeRadiusKm, t).toFixed(1)),
      };
    }
  }

  return { ...last, hourOffset };
}

export function computeZoneWeatherFromEye(
  zone: ZoneProfile,
  eye: StormEyeState,
  sustainedOutageHours: number
): WeatherMetrics {
  const centroid = zone.centroid ?? [123.22, 13.63];
  const distKm = haversineDistanceKm(centroid, eye.eyeCoordinates);
  const coastal = zone.coastalExposure ?? 0.2;

  // Radial wind profile: peak inside eyewall, smooth exponential decay across outer bands
  let windFactor: number;
  if (distKm <= eye.eyewallRadiusKm) {
    const innerRatio = distKm / Math.max(1, eye.eyewallRadiusKm);
    windFactor = 0.88 + 0.12 * Math.sin(innerRatio * Math.PI * 0.5);
  } else {
    const excessKm = distKm - eye.eyewallRadiusKm;
    const decayScale = Math.max(25, eye.galeRadiusKm * 0.55);
    windFactor = Math.max(0.18, Math.exp(-excessKm / decayScale));
  }

  // Coastal and exposed terrain amplification
  const terrainBoost = 0.92 + coastal * 0.16;
  const rainDecayScale = Math.max(40, eye.galeRadiusKm * 0.9);
  const rainFactor = Math.max(
    0.22,
    Math.exp(-Math.max(0, distKm - eye.eyewallRadiusKm * 0.7) / rainDecayScale)
  );
  const floodRainBoost = 0.9 + (zone.floodSusceptibility - 1) * 0.04;

  const localWind = Number(clamp(eye.maxWindKmh * windFactor * terrainBoost, 0, 280).toFixed(1));
  const localGust = Number(clamp(eye.maxGustKmh * windFactor * terrainBoost, 0, 340).toFixed(1));
  const localRain3h = Number(clamp(eye.rain3hMm * rainFactor * floodRainBoost, 0, 300).toFixed(1));
  const localRain24h = Number(clamp(eye.rain24hMm * rainFactor * floodRainBoost, 0, 700).toFixed(1));

  // Local WMO severity degrades smoothly outside the gale radius
  let localWmo = eye.wmoCode;
  if (distKm > eye.galeRadiusKm * 1.15) {
    localWmo = Math.min(eye.wmoCode, 61);
  } else if (distKm > eye.galeRadiusKm * 0.85) {
    localWmo = Math.min(eye.wmoCode, 81);
  }

  return {
    windSpeedKmh: localWind,
    windGustKmh: localGust,
    rain3hMm: localRain3h,
    rain24hMm: localRain24h,
    wmoCode: localWmo,
    sustainedOutageHours: Number(clamp(sustainedOutageHours, 0, 48).toFixed(1)),
    completeness: 1,
  };
}

/**
 * Integrates prior hourly steps from SIM_MIN_HOUR to current hourOffset so
 * telecom/OLT battery exhaustion and booster-pump cascades lag realistically behind wind peaks.
 */
function estimateZoneOutageHours(
  zone: ZoneProfile,
  preset: StormTrackPreset,
  hourOffset: number,
  confidence: { score: number; tier: 'low' | 'medium' | 'high'; stale: boolean }
): number {
  if (hourOffset <= SIM_MIN_HOUR) return 0;

  let outageHours = 0;
  const stepHours = 1;
  for (let h = SIM_MIN_HOUR + stepHours; h <= hourOffset; h += stepHours) {
    const eyeAtH = interpolateStormState(preset, h);
    const weatherAtH = computeZoneWeatherFromEye(zone, eyeAtH, outageHours);
    const snap = scoreZone(zone, weatherAtH, confidence);

    if (snap.scores.power >= 55) {
      outageHours += stepHours;
    } else if (h > 6 && snap.scores.power < 42 && outageHours > 0) {
      // Gradual feeder restoration during post-landfall clearance
      outageHours = Math.max(0, outageHours - 0.35);
    }
  }

  const remainder = hourOffset - Math.floor(hourOffset);
  if (remainder > 0.05) {
    const eyeNow = interpolateStormState(preset, hourOffset);
    const weatherNow = computeZoneWeatherFromEye(zone, eyeNow, outageHours);
    const snapNow = scoreZone(zone, weatherNow, confidence);
    if (snapNow.scores.power >= 55) {
      outageHours += remainder;
    }
  }

  return outageHours;
}

export function simulateStormFrame(
  zones: ZoneProfile[],
  preset: StormTrackPreset,
  rawHourOffset: number
): StormSimulationFrame {
  const eye = interpolateStormState(preset, rawHourOffset);
  const confidence = computeConfidence(0, 1);

  let compositeHighCritCount = 0;
  let powerHighCritCount = 0;
  let waterHighCritCount = 0;
  let internetHighCritCount = 0;
  let compositeSum = 0;
  let peakZoneGustKmh = 0;
  let maxOutageHours = 0;

  const scoredZones = zones.map((zone) => {
    const outageHours = estimateZoneOutageHours(zone, preset, eye.hourOffset, confidence);
    const localWeather = computeZoneWeatherFromEye(zone, eye, outageHours);
    const snap = scoreZone(zone, localWeather, confidence);

    if (snap.scores.composite >= 50) compositeHighCritCount++;
    if (snap.scores.power >= 50) powerHighCritCount++;
    if (snap.scores.water >= 50) waterHighCritCount++;
    if (snap.scores.internet >= 50) internetHighCritCount++;
    compositeSum += snap.scores.composite;
    if (localWeather.windGustKmh > peakZoneGustKmh) {
      peakZoneGustKmh = localWeather.windGustKmh;
    }
    if (outageHours > maxOutageHours) {
      maxOutageHours = outageHours;
    }

    return snap;
  });

  const fullPath = preset.keyframes.map((k) => k.eyeCoordinates);
  const traversedPath: [number, number][] = [];
  for (const kf of preset.keyframes) {
    if (kf.hourOffset < eye.hourOffset) {
      traversedPath.push(kf.eyeCoordinates);
    }
  }
  traversedPath.push(eye.eyeCoordinates);

  return {
    preset,
    eye,
    zones: scoredZones,
    impact: {
      totalZones: zones.length,
      compositeHighCritCount,
      powerHighCritCount,
      waterHighCritCount,
      internetHighCritCount,
      avgCompositeScore: zones.length > 0 ? Math.round(compositeSum / zones.length) : 0,
      peakZoneGustKmh: Math.round(peakZoneGustKmh),
      maxOutageHours: Number(maxOutageHours.toFixed(1)),
    },
    traversedPath,
    fullPath,
  };
}
