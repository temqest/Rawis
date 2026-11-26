import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  LocalFileRiskStore,
  MODEL_VERSION,
  createRiskStore,
  scoreAllZones,
  type LatestRiskResponse,
  type RiskStore,
  type RunMode,
  type ScenarioSlug,
  type WeatherMetrics,
  type ZoneProfile,
} from '@usp/core';

let cachedZones: ZoneProfile[] | null = null;
let cachedGeoJson: unknown | null = null;
let cachedProvincesGeoJson: unknown | null = null;
let autoSeeded = false;

function resolveRepoRoot(): string {
  const cwd = process.cwd();
  if (cwd.endsWith(`${path.sep}apps${path.sep}web`) || cwd.endsWith('/apps/web')) {
    return path.resolve(cwd, '..', '..');
  }
  return cwd;
}

function getLocalDir(): string {
  const root = resolveRepoRoot();
  return process.env.LOCAL_STORE_DIR ?? path.join(root, '.data');
}

export function getStore(): RiskStore {
  return createRiskStore(getLocalDir());
}

export async function loadSeedZones(): Promise<ZoneProfile[]> {
  if (cachedZones) return cachedZones;
  const root = resolveRepoRoot();
  try {
    const raw = await fs.readFile(path.join(root, 'supabase', 'seed', 'bicol_vulnerability.json'), 'utf8');
    const parsed = JSON.parse(raw) as { zones: ZoneProfile[] };
    cachedZones = parsed.zones;
  } catch {
    const raw = await fs.readFile(path.join(root, 'supabase', 'seed', 'naga_vulnerability.json'), 'utf8');
    const parsed = JSON.parse(raw) as { zones: ZoneProfile[] };
    cachedZones = parsed.zones;
  }
  return cachedZones;
}

export async function loadSeedGeoJson(): Promise<unknown> {
  if (cachedGeoJson) return cachedGeoJson;
  const root = resolveRepoRoot();
  try {
    const raw = await fs.readFile(path.join(root, 'supabase', 'seed', 'bicol_zones.geojson'), 'utf8');
    cachedGeoJson = JSON.parse(raw);
  } catch {
    const raw = await fs.readFile(path.join(root, 'supabase', 'seed', 'naga_barangays.geojson'), 'utf8');
    cachedGeoJson = JSON.parse(raw);
  }
  return cachedGeoJson;
}

export async function loadProvincesGeoJson(): Promise<unknown> {
  if (cachedProvincesGeoJson) return cachedProvincesGeoJson;
  const root = resolveRepoRoot();
  try {
    const raw = await fs.readFile(path.join(root, 'supabase', 'seed', 'bicol_provinces.geojson'), 'utf8');
    cachedProvincesGeoJson = JSON.parse(raw);
  } catch {
    cachedProvincesGeoJson = { type: 'FeatureCollection', features: [] };
  }
  return cachedProvincesGeoJson;
}

const DEFAULT_SCENARIOS: Array<{ slug: ScenarioSlug; metrics: WeatherMetrics }> = [
  {
    slug: 'normal',
    metrics: { windSpeedKmh: 16, windGustKmh: 28, rain3hMm: 2, rain24hMm: 14, wmoCode: 2, sustainedOutageHours: 0, completeness: 1 },
  },
  {
    slug: 'signal-2',
    metrics: { windSpeedKmh: 52, windGustKmh: 78, rain3hMm: 36, rain24hMm: 124, wmoCode: 81, sustainedOutageHours: 2.0, completeness: 1 },
  },
  {
    slug: 'signal-4',
    metrics: { windSpeedKmh: 108, windGustKmh: 155, rain3hMm: 62, rain24hMm: 225, wmoCode: 95, sustainedOutageHours: 6.5, completeness: 1 },
  },
  {
    slug: 'shearline-flood',
    metrics: { windSpeedKmh: 30, windGustKmh: 46, rain3hMm: 66, rain24hMm: 260, wmoCode: 65, sustainedOutageHours: 2.5, completeness: 1 },
  },
];

export async function ensureLocalSeeded(store: RiskStore): Promise<void> {
  if (store.mode !== 'local' || autoSeeded) return;
  autoSeeded = true;

  const existingLive = await store.getLatestRun('live', null);
  const zones = await loadSeedZones();
  const nowIso = new Date().toISOString();
  const needsBicolUpgrade =
    !existingLive || existingLive.zones.length < zones.length;

  if (needsBicolUpgrade) {
    const baselineWeather = DEFAULT_SCENARIOS[0]!.metrics;
    const scored = scoreAllZones(zones, baselineWeather, 5);
    await store.saveAndActivateRun({
      runId: crypto.randomUUID(),
      runKey: `live:bootstrap:${MODEL_VERSION}:${nowIso.slice(0, 13)}`,
      mode: 'live',
      scenarioSlug: null,
      source: 'open_meteo',
      payloadHash: crypto.createHash('sha256').update(`bootstrap-${MODEL_VERSION}-${nowIso.slice(0, 13)}`).digest('hex'),
      upstreamTimestamp: nowIso,
      computedAt: nowIso,
      weatherSummary: baselineWeather,
      rawPayload: { bootstrap: true, region: 'Bicol' },
      zones: scored.zones,
    });
  }

  for (const s of DEFAULT_SCENARIOS) {
    const existingScenario = await store.getLatestRun('scenario', s.slug);
    if (!existingScenario || existingScenario.zones.length < zones.length) {
      const scored = scoreAllZones(zones, s.metrics, 0, { scenarioSlug: s.slug });
      await store.saveAndActivateRun({
        runId: crypto.randomUUID(),
        runKey: `scenario:${s.slug}:${MODEL_VERSION}`,
        mode: 'scenario',
        scenarioSlug: s.slug,
        source: 'scenario_sim',
        payloadHash: crypto.createHash('sha256').update(`scenario-${s.slug}-${MODEL_VERSION}`).digest('hex'),
        upstreamTimestamp: '2026-11-26T00:00:00.000Z',
        computedAt: nowIso,
        weatherSummary: s.metrics,
        rawPayload: { preset: s.slug, region: 'Bicol' },
        zones: scored.zones,
      });
    }
  }
}

export async function getRunWithFallback(
  mode: RunMode,
  scenarioSlug?: string | null
): Promise<LatestRiskResponse | null> {
  const seedZones = await loadSeedZones();
  const primary = getStore();
  if (primary.mode === 'supabase') {
    try {
      const run = await primary.getLatestRun(mode, scenarioSlug);
      if (run && run.zones.length >= seedZones.length) return run;
    } catch {
      // Fall back to local store if Supabase schema/seed is not yet upgraded to Bicol
    }
  }

  const localStore = new LocalFileRiskStore(getLocalDir());
  await ensureLocalSeeded(localStore);
  return localStore.getLatestRun(mode, scenarioSlug);
}
