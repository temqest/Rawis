import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  LatestRiskResponse,
  RunMode,
  WeatherMetrics,
  ZoneProfile,
  ZoneRiskSnapshot,
} from './contracts.js';
import {
  HONEST_DISCLAIMER,
  MODEL_VERSION,
  computeConfidence,
} from './scoring.js';

export interface SaveRunInput {
  runId: string;
  runKey: string;
  mode: RunMode;
  scenarioSlug: string | null;
  source: 'open_meteo' | 'pagasa_advisory' | 'scenario_sim';
  payloadHash: string;
  upstreamTimestamp: string;
  computedAt: string;
  weatherSummary: WeatherMetrics;
  rawPayload: unknown;
  zones: ZoneRiskSnapshot[];
}

export interface RiskStore {
  readonly mode: 'supabase' | 'local';
  hasRunKey(runKey: string, payloadHash: string): Promise<boolean>;
  saveAndActivateRun(input: SaveRunInput): Promise<{ skipped: boolean }>;
  getLatestRun(mode: RunMode, scenarioSlug?: string | null): Promise<LatestRiskResponse | null>;
  getHealthSummary(): Promise<{
    latestLiveIngestAt: string | null;
    upstreamAgeMinutes: number | null;
    stale: boolean;
    zoneCount: number;
  }>;
}

interface LocalStoreFile {
  runs: Record<string, SaveRunInput>;
  activeKeys: Record<string, string>; // `${mode}:${scenarioSlug ?? ''}` -> runKey
  hashes: string[];
}

export class LocalFileRiskStore implements RiskStore {
  readonly mode = 'local' as const;
  private readonly filePath: string;

  constructor(storeDir?: string) {
    const baseDir = storeDir ?? process.env.LOCAL_STORE_DIR ?? path.resolve(process.cwd(), '.data');
    this.filePath = path.join(baseDir, 'risk-store.json');
  }

  private async readStore(): Promise<LocalStoreFile> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      return JSON.parse(raw) as LocalStoreFile;
    } catch {
      return { runs: {}, activeKeys: {}, hashes: [] };
    }
  }

  private async writeStore(data: LocalStoreFile): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    await fs.rename(tmpPath, this.filePath);
  }

  async hasRunKey(runKey: string, payloadHash: string): Promise<boolean> {
    const data = await this.readStore();
    return Boolean(data.runs[runKey]) || data.hashes.includes(payloadHash);
  }

  async saveAndActivateRun(input: SaveRunInput): Promise<{ skipped: boolean }> {
    const data = await this.readStore();
    if (data.runs[input.runKey] || data.hashes.includes(input.payloadHash)) {
      return { skipped: true };
    }
    data.runs[input.runKey] = input;
    data.hashes.push(input.payloadHash);
    const activeSlot = `${input.mode}:${input.scenarioSlug ?? ''}`;
    data.activeKeys[activeSlot] = input.runKey;
    await this.writeStore(data);
    return { skipped: false };
  }

  async getLatestRun(mode: RunMode, scenarioSlug?: string | null): Promise<LatestRiskResponse | null> {
    const data = await this.readStore();
    const activeSlot = `${mode}:${scenarioSlug ?? ''}`;
    const runKey = data.activeKeys[activeSlot];
    if (!runKey) return null;
    const saved = data.runs[runKey];
    if (!saved) return null;

    const ageMinutes = Math.max(
      0,
      Math.round((Date.now() - Date.parse(saved.upstreamTimestamp)) / 60_000)
    );
    const conf = computeConfidence(
      saved.mode === 'scenario' ? 0 : ageMinutes,
      saved.weatherSummary.completeness
    );

    const refreshedZones = saved.zones.map((z) => ({
      ...z,
      confidence: conf,
    }));

    return {
      runId: saved.runId,
      mode: saved.mode,
      scenarioSlug: saved.scenarioSlug,
      modelVersion: MODEL_VERSION,
      computedAt: saved.computedAt,
      upstreamTimestamp: saved.upstreamTimestamp,
      upstreamAgeMinutes: saved.mode === 'scenario' ? 0 : ageMinutes,
      stale: saved.mode === 'scenario' ? false : conf.stale,
      overallConfidence: { score: conf.score, tier: conf.tier },
      weatherSummary: saved.weatherSummary,
      zones: refreshedZones,
      disclaimer: HONEST_DISCLAIMER,
    };
  }

  async getHealthSummary() {
    const latest = await this.getLatestRun('live', null);
    return {
      latestLiveIngestAt: latest?.computedAt ?? null,
      upstreamAgeMinutes: latest?.upstreamAgeMinutes ?? null,
      stale: latest?.stale ?? true,
      zoneCount: latest?.zones.length ?? 140,
    };
  }
}

export class SupabaseRiskStore implements RiskStore {
  readonly mode = 'supabase' as const;
  private readonly client: SupabaseClient;

  constructor(url: string, key: string) {
    this.client = createClient(url, key, { auth: { persistSession: false } });
  }

  async hasRunKey(runKey: string, payloadHash: string): Promise<boolean> {
    const [{ data: runData }, { data: snapData }] = await Promise.all([
      this.client.from('risk_runs').select('id').eq('run_key', runKey).maybeSingle(),
      this.client.from('weather_snapshots').select('id').eq('payload_hash', payloadHash).maybeSingle(),
    ]);
    return Boolean(runData || snapData);
  }

  async saveAndActivateRun(input: SaveRunInput): Promise<{ skipped: boolean }> {
    if (await this.hasRunKey(input.runKey, input.payloadHash)) {
      return { skipped: true };
    }

    const { data: snap, error: snapErr } = await this.client
      .from('weather_snapshots')
      .insert({
        source: input.source,
        source_timestamp: input.upstreamTimestamp,
        payload_hash: input.payloadHash,
        raw_json: { summary: input.weatherSummary, payload: input.rawPayload },
        status: 'ok',
      })
      .select('id')
      .single();

    if (snapErr || !snap) throw new Error(`weather_snapshots insert failed: ${snapErr?.message}`);

    const { data: run, error: runErr } = await this.client
      .from('risk_runs')
      .insert({
        id: input.runId,
        run_key: input.runKey,
        mode: input.mode,
        scenario_slug: input.scenarioSlug,
        weather_snapshot_id: snap.id,
        model_version: MODEL_VERSION,
        computed_at: input.computedAt,
        upstream_timestamp: input.upstreamTimestamp,
        overall_confidence: input.zones[0]?.confidence.score ?? 0.9,
        is_active: false,
      })
      .select('id')
      .single();

    if (runErr || !run) throw new Error(`risk_runs insert failed: ${runErr?.message}`);

    const { data: zoneRows, error: zErr } = await this.client
      .from('zones')
      .select('id, slug');
    if (zErr || !zoneRows) throw new Error(`zones lookup failed: ${zErr?.message}`);

    const slugToUuid = new Map<string, string>(
      zoneRows.map((r: { id: string; slug: string }) => [r.slug, r.id])
    );

    const scoreRows = input.zones
      .map((z) => {
        const uuid = slugToUuid.get(z.slug);
        if (!uuid) return null;
        return {
          run_id: run.id,
          zone_id: uuid,
          composite_score: z.scores.composite,
          power_score: z.scores.power,
          water_score: z.scores.water,
          internet_score: z.scores.internet,
          composite_tier: z.tiers.composite,
          power_tier: z.tiers.power,
          water_tier: z.tiers.water,
          internet_tier: z.tiers.internet,
          confidence_score: z.confidence.score,
          confidence_tier: z.confidence.tier,
          cascades_json: z.cascades,
          top_drivers_json: z.topDrivers,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (scoreRows.length > 0) {
      const { error: scoreErr } = await this.client.from('zone_risk_scores').insert(scoreRows);
      if (scoreErr) throw new Error(`zone_risk_scores insert failed: ${scoreErr.message}`);
    }

    const { error: rpcErr } = await this.client.rpc('activate_risk_run', {
      p_run_id: run.id,
      p_mode: input.mode,
      p_scenario_slug: input.scenarioSlug,
    });
    if (rpcErr) throw new Error(`activate_risk_run failed: ${rpcErr.message}`);

    return { skipped: false };
  }

  async getLatestRun(mode: RunMode, scenarioSlug?: string | null): Promise<LatestRiskResponse | null> {
    let query = this.client
      .from('risk_runs')
      .select('id, mode, scenario_slug, model_version, computed_at, upstream_timestamp, overall_confidence, weather_snapshot_id')
      .eq('mode', mode)
      .eq('is_active', true);

    if (scenarioSlug) {
      query = query.eq('scenario_slug', scenarioSlug);
    } else {
      query = query.is('scenario_slug', null);
    }

    const { data: run, error } = await query.maybeSingle();
    if (error || !run) return null;

    const { data: scores } = await this.client
      .from('zone_risk_scores')
      .select('composite_score, power_score, water_score, internet_score, composite_tier, power_tier, water_tier, internet_tier, confidence_score, confidence_tier, cascades_json, top_drivers_json, zones(slug, name, feeder_group)')
      .eq('run_id', run.id);

    const ageMinutes =
      mode === 'scenario'
        ? 0
        : Math.max(0, Math.round((Date.now() - Date.parse(run.upstream_timestamp)) / 60_000));
    const conf = computeConfidence(ageMinutes, 1);

    const zones: ZoneRiskSnapshot[] = (scores ?? []).map((row: Record<string, unknown>) => {
      const z = row.zones as { slug: string; name: string; feeder_group: string };
      return {
        zoneId: z.slug,
        slug: z.slug,
        name: z.name,
        feederGroup: z.feeder_group,
        scores: {
          composite: row.composite_score as number,
          power: row.power_score as number,
          water: row.water_score as number,
          internet: row.internet_score as number,
        },
        tiers: {
          composite: row.composite_tier as ZoneRiskSnapshot['tiers']['composite'],
          power: row.power_tier as ZoneRiskSnapshot['tiers']['power'],
          water: row.water_tier as ZoneRiskSnapshot['tiers']['water'],
          internet: row.internet_tier as ZoneRiskSnapshot['tiers']['internet'],
        },
        confidence: conf,
        cascades: row.cascades_json as ZoneRiskSnapshot['cascades'],
        topDrivers: row.top_drivers_json as ZoneRiskSnapshot['topDrivers'],
      };
    });

    return {
      runId: run.id,
      mode: run.mode as RunMode,
      scenarioSlug: run.scenario_slug,
      modelVersion: run.model_version,
      computedAt: run.computed_at,
      upstreamTimestamp: run.upstream_timestamp,
      upstreamAgeMinutes: ageMinutes,
      stale: conf.stale,
      overallConfidence: { score: conf.score, tier: conf.tier },
      weatherSummary: {
        windSpeedKmh: 0,
        windGustKmh: 0,
        rain3hMm: 0,
        rain24hMm: 0,
        wmoCode: 0,
        sustainedOutageHours: 0,
        completeness: 1,
      },
      zones,
      disclaimer: HONEST_DISCLAIMER,
    };
  }

  async getHealthSummary() {
    const latest = await this.getLatestRun('live', null);
    return {
      latestLiveIngestAt: latest?.computedAt ?? null,
      upstreamAgeMinutes: latest?.upstreamAgeMinutes ?? null,
      stale: latest?.stale ?? true,
      zoneCount: latest?.zones.length ?? 140,
    };
  }
}

export function createRiskStore(localDir?: string): RiskStore {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && (serviceKey || anonKey)) {
    return new SupabaseRiskStore(url, serviceKey ?? anonKey!);
  }
  return new LocalFileRiskStore(localDir);
}

export type { ZoneProfile };
