import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  scoreAllZones,
  type RiskStore,
  type ZoneProfile,
} from '@usp/core';
import { buildPayloadHash, fetchBicolWeather } from './openMeteo.js';
import { SCENARIO_PRESETS } from './scenarios.js';

export async function loadBicolZones(seedDir?: string): Promise<ZoneProfile[]> {
  const base =
    seedDir ??
    path.resolve(process.cwd(), '..', '..', 'supabase', 'seed');
  try {
    const bicolRaw = await fs.readFile(path.join(base, 'bicol_vulnerability.json'), 'utf8');
    const parsed = JSON.parse(bicolRaw) as { zones: ZoneProfile[] };
    return parsed.zones;
  } catch {
    const vulnPath = path.join(base, 'naga_vulnerability.json');
    const raw = await fs.readFile(vulnPath, 'utf8');
    const parsed = JSON.parse(raw) as { zones: ZoneProfile[] };
    return parsed.zones;
  }
}

export const loadNagaZones = loadBicolZones;

export async function runLiveIngestion(
  store: RiskStore,
  options?: { fetchImpl?: typeof fetch; seedDir?: string }
): Promise<{ status: 'inserted' | 'skipped' | 'degraded_fallback'; runKey?: string }> {
  const zones = await loadBicolZones(options?.seedDir);

  try {
    const weather = await fetchBicolWeather(options?.fetchImpl);
    const runKey = `live:${weather.sourceTimestamp}:open_meteo:bicol-v2`;

    if (await store.hasRunKey(runKey, weather.payloadHash)) {
      return { status: 'skipped', runKey };
    }

    const ageMinutes = Math.max(
      0,
      Math.round((Date.now() - Date.parse(weather.sourceTimestamp)) / 60_000)
    );
    const scored = scoreAllZones(zones, weather.metrics, ageMinutes, {
      provinceWeather: weather.provinceMetrics,
    });

    const res = await store.saveAndActivateRun({
      runId: crypto.randomUUID(),
      runKey,
      mode: 'live',
      scenarioSlug: null,
      source: 'open_meteo',
      payloadHash: weather.payloadHash,
      upstreamTimestamp: weather.sourceTimestamp,
      computedAt: new Date().toISOString(),
      weatherSummary: weather.metrics,
      rawPayload: weather.rawPayload,
      zones: scored.zones,
    });

    return { status: res.skipped ? 'skipped' : 'inserted', runKey };
  } catch {
    // Graceful degradation: preserve previous active live run without crashing
    return { status: 'degraded_fallback' };
  }
}

export async function seedAllScenarios(
  store: RiskStore,
  options?: { seedDir?: string }
): Promise<{ inserted: number; skipped: number }> {
  const zones = await loadBicolZones(options?.seedDir);
  let inserted = 0;
  let skipped = 0;

  for (const preset of SCENARIO_PRESETS) {
    const fixedTs = '2026-11-26T00:00:00.000Z';
    const runKey = `scenario:${preset.slug}:cascade-v2-bicol`;
    const payloadHash = buildPayloadHash('scenario_sim', `${fixedTs}:${preset.slug}:bicol-v2`, preset.metrics);
    const scored = scoreAllZones(zones, preset.metrics, 0, { scenarioSlug: preset.slug });

    const res = await store.saveAndActivateRun({
      runId: crypto.randomUUID(),
      runKey,
      mode: 'scenario',
      scenarioSlug: preset.slug,
      source: 'scenario_sim',
      payloadHash,
      upstreamTimestamp: fixedTs,
      computedAt: new Date().toISOString(),
      weatherSummary: preset.metrics,
      rawPayload: { preset },
      zones: scored.zones,
    });

    if (res.skipped) skipped++;
    else inserted++;
  }

  return { inserted, skipped };
}
