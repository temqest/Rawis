import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalFileRiskStore } from '@usp/core';
import { runLiveIngestion, seedAllScenarios } from '../ingest.js';

const SEED_DIR = path.resolve(process.cwd(), '..', '..', 'supabase', 'seed');

function makeMockFetch(status = 200) {
  return (async () => {
    if (status !== 200) {
      return new Response('Upstream Unavailable', { status });
    }
    return new Response(
      JSON.stringify({
        current: {
          time: '2026-11-26T19:00',
          wind_speed_10m: 32,
          wind_gusts_10m: 54,
          precipitation: 12,
          weather_code: 80,
        },
        hourly: {
          precipitation: Array.from({ length: 24 }, () => 3),
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;
}

describe('Worker Ingestion & Idempotency', () => {
  it('deduplicates identical live payloads idempotently', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'usp-worker-'));
    const store = new LocalFileRiskStore(tmpDir);
    const mockFetch = makeMockFetch(200);

    const first = await runLiveIngestion(store, { fetchImpl: mockFetch, seedDir: SEED_DIR });
    const second = await runLiveIngestion(store, { fetchImpl: mockFetch, seedDir: SEED_DIR });

    expect(first.status).toBe('inserted');
    expect(second.status).toBe('skipped');

    const latest = await store.getLatestRun('live', null);
    expect(latest?.zones.length).toBe(140);
  });

  it('preserves previous active run on upstream 503 failure', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'usp-worker-fail-'));
    const store = new LocalFileRiskStore(tmpDir);

    await runLiveIngestion(store, { fetchImpl: makeMockFetch(200), seedDir: SEED_DIR });
    const degraded = await runLiveIngestion(store, { fetchImpl: makeMockFetch(503), seedDir: SEED_DIR });

    expect(degraded.status).toBe('degraded_fallback');
    const latest = await store.getLatestRun('live', null);
    expect(latest).not.toBeNull();
    expect(latest?.zones.length).toBe(140);
  });

  it('seeds all 4 scenario presets idempotently', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'usp-scenarios-'));
    const store = new LocalFileRiskStore(tmpDir);

    const first = await seedAllScenarios(store, { seedDir: SEED_DIR });
    const second = await seedAllScenarios(store, { seedDir: SEED_DIR });

    expect(first.inserted).toBe(4);
    expect(second.skipped).toBe(4);

    const sig4 = await store.getLatestRun('scenario', 'signal-4');
    expect(sig4?.scenarioSlug).toBe('signal-4');
    expect(sig4?.zones.some((z) => z.tiers.composite === 'critical' || z.tiers.composite === 'high')).toBe(true);
  });
});
