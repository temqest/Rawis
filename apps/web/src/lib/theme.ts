import type { SeverityTier, UtilityType } from '@usp/core';

export const TIER_COLORS: Record<
  SeverityTier,
  { fill: string; text: string; badgeBg: string; border: string; label: string }
> = {
  low: {
    fill: '#0F766E',
    text: '#2DD4BF',
    badgeBg: 'rgba(15, 118, 110, 0.22)',
    border: 'rgba(45, 212, 191, 0.35)',
    label: 'Low',
  },
  moderate: {
    fill: '#D97706',
    text: '#FBBF24',
    badgeBg: 'rgba(217, 119, 6, 0.24)',
    border: 'rgba(251, 191, 36, 0.38)',
    label: 'Moderate',
  },
  high: {
    fill: '#EA580C',
    text: '#FB923C',
    badgeBg: 'rgba(234, 88, 12, 0.26)',
    border: 'rgba(251, 146, 60, 0.42)',
    label: 'High',
  },
  critical: {
    fill: '#DC2626',
    text: '#F87171',
    badgeBg: 'rgba(220, 38, 38, 0.28)',
    border: 'rgba(248, 113, 113, 0.45)',
    label: 'Critical',
  },
};

export interface UtilityColorStop {
  score: number;
  color: string;
}

export interface UtilityPalette {
  label: string;
  shortLabel: string;
  accent: string;
  assetColor: string;
  assetLabel: string;
  stops: UtilityColorStop[];
}

export const UTILITY_PALETTES: Record<UtilityType, UtilityPalette> = {
  composite: {
    label: 'Composite',
    shortLabel: 'Multi-Utility Cascade',
    accent: '#F59E0B',
    assetColor: '#F3F6FA',
    assetLabel: 'All Grid, Water & Telco Assets',
    stops: [
      { score: 0, color: '#134E4A' },
      { score: 20, color: '#0F766E' },
      { score: 42, color: '#D97706' },
      { score: 66, color: '#EA580C' },
      { score: 88, color: '#DC2626' },
    ],
  },
  power: {
    label: 'Power',
    shortLabel: 'Grid & Feeders',
    accent: '#FBBF24',
    assetColor: '#F59E0B',
    assetLabel: '69kV / 13.8kV Feeders & Substations',
    stops: [
      { score: 0, color: '#451A03' },
      { score: 25, color: '#B45309' },
      { score: 55, color: '#F59E0B' },
      { score: 78, color: '#F97316' },
      { score: 95, color: '#EF4444' },
    ],
  },
  water: {
    label: 'Water',
    shortLabel: 'Pumping & Flood',
    accent: '#38BDF8',
    assetColor: '#06B6D4',
    assetLabel: 'Booster Pumps & Trunk Mains',
    stops: [
      { score: 0, color: '#082F49' },
      { score: 25, color: '#0369A1' },
      { score: 52, color: '#0EA5E9' },
      { score: 75, color: '#22D3EE' },
      { score: 95, color: '#6366F1' },
    ],
  },
  internet: {
    label: 'Internet',
    shortLabel: 'Telecom & Fiber',
    accent: '#C084FC',
    assetColor: '#A855F7',
    assetLabel: 'Fiber Backbone & Cell Towers',
    stops: [
      { score: 0, color: '#2E1065' },
      { score: 25, color: '#5B21B6' },
      { score: 52, color: '#7C3AED' },
      { score: 75, color: '#A855F7' },
      { score: 95, color: '#EC4899' },
    ],
  },
};

export const UTILITY_LABELS: Record<UtilityType, string> = {
  composite: 'Composite',
  power: 'Power',
  water: 'Water',
  internet: 'Internet',
};

export const SCENARIO_OPTIONS = [
  { value: 'live', label: 'Live Feed (Open-Meteo)' },
  { value: 'normal', label: 'Sim: Nominal Baseline' },
  { value: 'signal-2', label: 'Sim: Tropical Storm (#2)' },
  { value: 'signal-4', label: 'Sim: Major Typhoon (#4)' },
  { value: 'shearline-flood', label: 'Sim: Shearline Flood' },
] as const;

export const FORECAST_HORIZONS = [
  { hours: 0, label: '+0h', factor: 1.0 },
  { hours: 6, label: '+6h', factor: 1.06 },
  { hours: 12, label: '+12h', factor: 1.12 },
  { hours: 24, label: '+24h', factor: 1.18 },
  { hours: 48, label: '+48h', factor: 1.08 },
] as const;

export type ForecastHorizonHours = (typeof FORECAST_HORIZONS)[number]['hours'];

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function getUtilityScoreColor(utility: UtilityType, score: number): string {
  const stops = UTILITY_PALETTES[utility].stops;
  if (score <= stops[0]!.score) return stops[0]!.color;
  const last = stops[stops.length - 1]!;
  if (score >= last.score) return last.color;

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i]!;
    const b = stops[i + 1]!;
    if (score >= a.score && score <= b.score) {
      const t = (score - a.score) / (b.score - a.score || 1);
      const [r1, g1, b1] = hexToRgb(a.color);
      const [r2, g2, b2] = hexToRgb(b.color);
      return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
    }
  }
  return last.color;
}

export function getMapboxFillExpression(utility: UtilityType): unknown[] {
  const stops = UTILITY_PALETTES[utility].stops;
  const expr: unknown[] = ['interpolate', ['linear'], ['coalesce', ['feature-state', 'score'], 0]];
  for (const s of stops) {
    expr.push(s.score, s.color);
  }
  return expr;
}

export function getScoreColor(score: number, utility: UtilityType = 'composite'): string {
  return getUtilityScoreColor(utility, score);
}

export function getTierForScore(score: number): SeverityTier {
  if (score < 25) return 'low';
  if (score < 50) return 'moderate';
  if (score < 75) return 'high';
  return 'critical';
}

export function scaleScoreForHorizon(baseScore: number, horizonHours: ForecastHorizonHours): number {
  const entry = FORECAST_HORIZONS.find((h) => h.hours === horizonHours);
  if (!entry || entry.hours === 0) return baseScore;
  return Math.max(0, Math.min(100, Math.round(baseScore * entry.factor)));
}
