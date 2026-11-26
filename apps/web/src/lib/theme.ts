import type { SeverityTier, UtilityType } from '@usp/core';

export const TIER_COLORS: Record<
  SeverityTier,
  { fill: string; text: string; badgeBg: string; border: string; label: string }
> = {
  low: {
    fill: '#1E6B5C',
    text: '#34D399',
    badgeBg: 'rgba(30, 107, 92, 0.22)',
    border: 'rgba(52, 211, 153, 0.35)',
    label: 'Low',
  },
  moderate: {
    fill: '#B45309',
    text: '#FBBF24',
    badgeBg: 'rgba(180, 83, 9, 0.24)',
    border: 'rgba(251, 191, 36, 0.38)',
    label: 'Moderate',
  },
  high: {
    fill: '#C2410C',
    text: '#FB923C',
    badgeBg: 'rgba(194, 65, 12, 0.26)',
    border: 'rgba(251, 146, 60, 0.4)',
    label: 'High',
  },
  critical: {
    fill: '#B91C1C',
    text: '#F87171',
    badgeBg: 'rgba(185, 28, 28, 0.28)',
    border: 'rgba(248, 113, 113, 0.45)',
    label: 'Critical',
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

export function getScoreColor(score: number): string {
  if (score < 25) return TIER_COLORS.low.fill;
  if (score < 50) return TIER_COLORS.moderate.fill;
  if (score < 75) return TIER_COLORS.high.fill;
  return TIER_COLORS.critical.fill;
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
