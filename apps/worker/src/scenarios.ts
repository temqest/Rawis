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
    description: 'Northeast amihan breeze across Catanduanes & Camarines Norte; calm inland bays.',
    metrics: {
      windSpeedKmh: 16,
      windGustKmh: 28,
      rain3hMm: 2,
      rain24hMm: 14,
      wmoCode: 2,
      sustainedOutageHours: 0,
      completeness: 1,
    },
  },
  {
    slug: 'signal-2',
    label: 'Tropical Storm (Signal #2)',
    description: '78 km/h gusts sweeping Pacific coasts, upland feeders, and Bicol River lowlands.',
    metrics: {
      windSpeedKmh: 52,
      windGustKmh: 78,
      rain3hMm: 36,
      rain24hMm: 124,
      wmoCode: 81,
      sustainedOutageHours: 2.0,
      completeness: 1,
    },
  },
  {
    slug: 'signal-4',
    label: 'Major Typhoon (Signal #4)',
    description: '155 km/h typhoon track from Catanduanes across Camarines Sur & Camarines Norte.',
    metrics: {
      windSpeedKmh: 108,
      windGustKmh: 155,
      rain3hMm: 62,
      rain24hMm: 225,
      wmoCode: 95,
      sustainedOutageHours: 6.5,
      completeness: 1,
    },
  },
  {
    slug: 'shearline-flood',
    label: 'Monsoon / Shearline Flood',
    description: 'Intense 24h shearline rainfall inundating Bicol River Basin, Albay & Sorsogon.',
    metrics: {
      windSpeedKmh: 30,
      windGustKmh: 46,
      rain3hMm: 66,
      rain24hMm: 260,
      wmoCode: 65,
      sustainedOutageHours: 2.5,
      completeness: 1,
    },
  },
];
