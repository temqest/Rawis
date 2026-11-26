import { describe, expect, it } from 'vitest';
import {
  buildDeterministicBriefing,
  computeConfidence,
  generateBoundedBriefing,
  scoreAllZones,
  scoreZone,
  type LatestRiskResponse,
  type WeatherMetrics,
  type ZoneProfile,
} from '../index.js';

const uplandZone: ZoneProfile = {
  slug: 'panicuason',
  name: 'Panicuason',
  feederGroup: 'Naga-Upland-Isarog',
  elevationMeanM: 210,
  floodSusceptibility: 1,
  canopyExposure: 0.92,
  pumpPowerDependency: 0.45,
  backupMitigation: 0.08,
  fiberFloodExposure: 0.2,
};

const riverZone: ZoneProfile = {
  slug: 'sabang',
  name: 'Sabang',
  feederGroup: 'Naga-River-West',
  elevationMeanM: 2.9,
  floodSusceptibility: 5,
  canopyExposure: 0.26,
  pumpPowerDependency: 0.8,
  backupMitigation: 0.2,
  fiberFloodExposure: 0.88,
};

const calmWeather: WeatherMetrics = {
  windSpeedKmh: 10,
  windGustKmh: 16,
  rain3hMm: 0,
  rain24hMm: 2,
  wmoCode: 1,
  sustainedOutageHours: 0,
  completeness: 1,
};

const severeTyphoon: WeatherMetrics = {
  windSpeedKmh: 95,
  windGustKmh: 145,
  rain3hMm: 58,
  rain24hMm: 190,
  wmoCode: 95,
  sustainedOutageHours: 6,
  completeness: 1,
};

describe('Deterministic Cascade Scoring Engine', () => {
  it('clamps all utility scores within 0..100 across extreme inputs', () => {
    const extreme: WeatherMetrics = {
      windSpeedKmh: 240,
      windGustKmh: 310,
      rain3hMm: 250,
      rain24hMm: 600,
      wmoCode: 99,
      sustainedOutageHours: 24,
      completeness: 1,
    };

    const result = scoreAllZones([uplandZone, riverZone], extreme, 0);
    for (const z of result.zones) {
      expect(z.scores.composite).toBeGreaterThanOrEqual(0);
      expect(z.scores.composite).toBeLessThanOrEqual(100);
      expect(z.scores.power).toBeGreaterThanOrEqual(0);
      expect(z.scores.power).toBeLessThanOrEqual(100);
      expect(z.scores.water).toBeGreaterThanOrEqual(0);
      expect(z.scores.water).toBeLessThanOrEqual(100);
      expect(z.scores.internet).toBeGreaterThanOrEqual(0);
      expect(z.scores.internet).toBeLessThanOrEqual(100);
    }
  });

  it('satisfies monotonicity: stronger storm never lowers risk', () => {
    const conf = computeConfidence(5, 1);
    const calm = scoreZone(riverZone, calmWeather, conf);
    const storm = scoreZone(riverZone, severeTyphoon, conf);

    expect(storm.scores.power).toBeGreaterThan(calm.scores.power);
    expect(storm.scores.water).toBeGreaterThan(calm.scores.water);
    expect(storm.scores.internet).toBeGreaterThan(calm.scores.internet);
    expect(storm.scores.composite).toBeGreaterThan(calm.scores.composite);
  });

  it('models Power -> Water pump dependency cascade', () => {
    const conf = computeConfidence(5, 1);
    const lowPumpZone: ZoneProfile = { ...riverZone, pumpPowerDependency: 0.1 };
    const highPumpZone: ZoneProfile = { ...riverZone, pumpPowerDependency: 0.95, backupMitigation: 0 };

    const lowPump = scoreZone(lowPumpZone, severeTyphoon, conf);
    const highPump = scoreZone(highPumpZone, severeTyphoon, conf);

    expect(highPump.scores.water).toBeGreaterThan(lowPump.scores.water);
    expect(highPump.cascades.water[0]?.points ?? 0).toBeGreaterThan(
      lowPump.cascades.water[0]?.points ?? 0
    );
  });

  it('models time-lagged telecom battery exhaustion on sustained power outage', () => {
    const conf = computeConfidence(5, 1);
    const initialHit = scoreZone(uplandZone, { ...severeTyphoon, sustainedOutageHours: 0 }, conf);
    const sixHourOutage = scoreZone(uplandZone, { ...severeTyphoon, sustainedOutageHours: 6 }, conf);

    expect(sixHourOutage.scores.internet).toBeGreaterThan(initialHit.scores.internet);
    expect(sixHourOutage.cascades.internet[1]?.points ?? 0).toBeGreaterThan(0);
  });

  it('flags data as stale and degrades confidence past 90 minutes', () => {
    const fresh = computeConfidence(12, 1);
    const aging = computeConfidence(60, 1);
    const stale = computeConfidence(95, 1);
    const veryStale = computeConfidence(210, 1);

    expect(fresh.stale).toBe(false);
    expect(fresh.tier).toBe('high');

    expect(aging.stale).toBe(false);
    expect(aging.score).toBeLessThan(fresh.score);

    expect(stale.stale).toBe(true);
    expect(stale.score).toBeLessThan(aging.score);

    expect(veryStale.stale).toBe(true);
    expect(veryStale.tier).toBe('low');
  });

  it('falls back to deterministic template briefing when LLM key is missing', async () => {
    const { zones, overallConfidence } = scoreAllZones([uplandZone, riverZone], severeTyphoon, 10);
    const run: LatestRiskResponse = {
      runId: 'run-test-1',
      mode: 'scenario',
      scenarioSlug: 'signal-4',
      modelVersion: 'cascade-v1',
      computedAt: new Date().toISOString(),
      upstreamTimestamp: new Date().toISOString(),
      upstreamAgeMinutes: 0,
      stale: false,
      overallConfidence: { score: overallConfidence.score, tier: overallConfidence.tier },
      weatherSummary: severeTyphoon,
      zones,
      disclaimer: 'Test disclaimer',
    };

    const templateOnly = buildDeterministicBriefing(run, zones[0] ?? null);
    const bounded = await generateBoundedBriefing(run, zones[0] ?? null, undefined);

    expect(bounded.generator).toBe('template');
    expect(bounded.summaryText).toContain('Panicuason');
    expect(templateOnly.summaryText).toContain('SIMULATION: signal-4');
  });

  it('produces regional spatial differentiation across Bicol provinces', () => {
    const catanduanesZone: ZoneProfile = {
      ...uplandZone,
      slug: 'virac',
      name: 'Virac',
      province: 'Catanduanes',
      coastalExposure: 0.88,
      centroid: [124.23, 13.58],
    };
    const masbateZone: ZoneProfile = {
      ...riverZone,
      slug: 'masbate-city',
      name: 'Masbate City',
      province: 'Masbate',
      coastalExposure: 0.42,
      centroid: [123.62, 12.37],
    };
    const res = scoreAllZones([catanduanesZone, masbateZone], calmWeather, 0, { scenarioSlug: 'signal-4' });
    const virac = res.zones.find((z) => z.slug === 'virac')!;
    const masbate = res.zones.find((z) => z.slug === 'masbate-city')!;
    expect(virac.scores.power).toBeGreaterThan(masbate.scores.power);
    expect(virac.province).toBe('Catanduanes');
  });
});
