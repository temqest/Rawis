import crypto from 'node:crypto';
import type { WeatherMetrics } from '@usp/core';

export interface OpenMeteoFetchResult {
  metrics: WeatherMetrics;
  sourceTimestamp: string;
  payloadHash: string;
  rawPayload: unknown;
}

const NAGA_LAT = 13.6218;
const NAGA_LON = 123.1948;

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

export async function fetchNagaWeather(
  fetchImpl: typeof fetch = fetch
): Promise<OpenMeteoFetchResult> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${NAGA_LAT}&longitude=${NAGA_LON}` +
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
      const data = (await res.json()) as {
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

      const current = data.current ?? {};
      const hourlyPrecip = data.hourly?.precipitation ?? [];
      const rain24hMm = hourlyPrecip.slice(0, 24).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
      const rain3hMm = hourlyPrecip.slice(-3).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);

      const metrics: WeatherMetrics = {
        windSpeedKmh: Number(current.wind_speed_10m ?? 0),
        windGustKmh: Number(current.wind_gusts_10m ?? 0),
        rain3hMm: Number(rain3hMm.toFixed(2)),
        rain24hMm: Number(rain24hMm.toFixed(2)),
        wmoCode: Number(current.weather_code ?? 0),
        sustainedOutageHours: 0,
        completeness: current.wind_gusts_10m !== undefined ? 1 : 0.75,
      };

      const sourceTimestamp = current.time
        ? new Date(`${current.time}:00+08:00`).toISOString()
        : new Date().toISOString();

      return {
        metrics,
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
