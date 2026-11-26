import type { ScenarioSlug, WeatherMetrics } from '@usp/core';

export interface ScenarioPreset {
  slug: ScenarioSlug;
  label: string;
  description: string;
  metrics: WeatherMetrics;
}

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    slug: 'normal',
    label: 'Nominal Baseline',
    description: 'Fair weather / light trade winds across Naga City.',
    metrics: {
      windSpeedKmh: 12,
      windGustKmh: 20,
      rain3hMm: 0,
      rain24hMm: 3,
      wmoCode: 2,
      sustainedOutageHours: 0,
      completeness: 1,
    },
  },
  {
    slug: 'signal-2',
    label: 'Tropical Storm (Signal #2)',
    description: '72 km/h gusts and heavy rain stressing upland feeders and river barangays.',
    metrics: {
      windSpeedKmh: 48,
      windGustKmh: 72,
      rain3hMm: 34,
      rain24hMm: 115,
      wmoCode: 81,
      sustainedOutageHours: 1.5,
      completeness: 1,
    },
  },
  {
    slug: 'signal-4',
    label: 'Major Typhoon (Signal #4)',
    description: '145 km/h gusts + 6h sustained outage triggering telecom battery exhaustion.',
    metrics: {
      windSpeedKmh: 102,
      windGustKmh: 145,
      rain3hMm: 58,
      rain24hMm: 210,
      wmoCode: 95,
      sustainedOutageHours: 6,
      completeness: 1,
    },
  },
  {
    slug: 'shearline-flood',
    label: 'Monsoon / Shearline Flood',
    description: 'Moderate winds but extreme 24h rainfall inundating Bicol River corridors.',
    metrics: {
      windSpeedKmh: 28,
      windGustKmh: 42,
      rain3hMm: 62,
      rain24hMm: 245,
      wmoCode: 65,
      sustainedOutageHours: 2,
      completeness: 1,
    },
  },
];
