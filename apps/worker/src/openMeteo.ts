import crypto from 'node:crypto';
import type { WeatherMetrics } from '@usp/core';

export interface OpenMeteoFetchResult {
  metrics: WeatherMetrics;
  provinceMetrics?: Record<string, WeatherMetrics>;
  sourceTimestamp: string;
  payloadHash: string;
  rawPayload: unknown;
}

const BICOL_WEATHER_ANCHORS: Array<{ province: string; lat: number; lon: number }> = [
  { province: 'Camarines Norte', lat: 14.1122, lon: 122.9553 },
  { province: 'Camarines Sur', lat: 13.6218, lon: 123.1948 },
  { province: 'Albay', lat: 13.1391, lon: 123.7438 },
  { province: 'Sorsogon', lat: 12.9742, lon: 124.0058 },
  { province: 'Catanduanes', lat: 13.5844, lon: 124.2314 },
  { province: 'Masbate', lat: 12.3702, lon: 123.6249 },
];

type OpenMeteoSinglePayload = {
  current?: {
    time?: string;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    precipitation?: number;
    weather_code?: number;
  };
  hourly?: {
    precipitation?: number[];
  };
};

function extractMetricsFromLocation(data: OpenMeteoSinglePayload): WeatherMetrics {
  const current = data.current ?? {};
  const hourlyPrecip = data.hourly?.precipitation ?? [];
  const rain24hMm = hourlyPrecip.slice(0, 24).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
  const rain3hMm = hourlyPrecip.slice(-3).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);

  return {
    windSpeedKmh: Number(current.wind_speed_10m ?? 0),
    windGustKmh: Number(current.wind_gusts_10m ?? 0),
    rain3hMm: Number(rain3hMm.toFixed(2)),
    rain24hMm: Number(rain24hMm.toFixed(2)),
    wmoCode: Number(current.weather_code ?? 0),
    sustainedOutageHours: 0,
    completeness: current.wind_gusts_10m !== undefined ? 1 : 0.75,
  };
}

export function buildPayloadHash(source: string, sourceTimestamp: string, metrics: WeatherMetrics): string {
  const canonical = JSON.stringify({
    source,
    sourceTimestamp,
    windSpeedKmh: Math.round(metrics.windSpeedKmh),
    windGustKmh: Math.round(metrics.windGustKmh),
    rain3hMm: Number(metrics.rain3hMm.toFixed(1)),
    rain24hMm: Number(metrics.rain24hMm.toFixed(1)),
    wmoCode: metrics.wmoCode,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export async function fetchBicolWeather(
  fetchImpl: typeof fetch = fetch
): Promise<OpenMeteoFetchResult> {
  const lats = BICOL_WEATHER_ANCHORS.map((a) => a.lat).join(',');
  const lons = BICOL_WEATHER_ANCHORS.map((a) => a.lon).join(',');
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=wind_speed_10m,wind_gusts_10m,precipitation,weather_code` +
    `&hourly=precipitation&past_hours=24&forecast_hours=3&timezone=Asia%2FManila`;

  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetchImpl(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`Open-Meteo HTTP ${res.status}`);
      }
      const data = (await res.json()) as OpenMeteoSinglePayload | OpenMeteoSinglePayload[];
      const locations = Array.isArray(data) ? data : [data];
      const provinceMetrics: Record<string, WeatherMetrics> = {};

      BICOL_WEATHER_ANCHORS.forEach((anchor, idx) => {
        const loc = locations[idx] ?? locations[0] ?? {};
        provinceMetrics[anchor.province] = extractMetricsFromLocation(loc);
      });

      const primaryLoc = locations[1] ?? locations[0] ?? {};
      const allMetrics = Object.values(provinceMetrics);
      const peakGust = Math.max(...allMetrics.map((m) => m.windGustKmh));
      const peakSpeed = Math.max(...allMetrics.map((m) => m.windSpeedKmh));
      const peakRain24 = Math.max(...allMetrics.map((m) => m.rain24hMm));
      const peakRain3 = Math.max(...allMetrics.map((m) => m.rain3hMm));
      const worstWmo = Math.max(...allMetrics.map((m) => m.wmoCode));

      const metrics: WeatherMetrics = {
        windSpeedKmh: peakSpeed,
        windGustKmh: peakGust,
        rain3hMm: peakRain3,
        rain24hMm: peakRain24,
        wmoCode: worstWmo,
        sustainedOutageHours: 0,
        completeness: allMetrics.every((m) => m.completeness === 1) ? 1 : 0.8,
      };

      const sourceTimestamp = primaryLoc.current?.time
        ? new Date(`${primaryLoc.current.time}:00+08:00`).toISOString()
        : new Date().toISOString();

      return {
        metrics,
        provinceMetrics,
        sourceTimestamp,
        payloadHash: buildPayloadHash('open_meteo', sourceTimestamp, metrics),
        rawPayload: data,
      };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < 2) {
        const jitter = 150 + Math.floor(Math.random() * 200);
        await new Promise((r) => setTimeout(r, jitter));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Open-Meteo fetch failed');
}

export const fetchNagaWeather = fetchBicolWeather;
