import { describe, expect, it } from 'vitest';
import type { ZoneProfile } from '../contracts.js';
import {
  buildCustomStormPreset,
  computeZoneWeatherFromEye,
  formatPhtTime,
  haversineDistanceKm,
  interpolateStormState,
  simulateStormFrame,
  STORM_TRACK_PRESETS,
} from '../simulation.js';

const MOCK_ZONES: ZoneProfile[] = [
  {
    slug: 'naga-centro',
    name: 'Naga Centro',
    province: 'Camarines Sur',
    municipality: 'Naga City',
    zoneKind: 'barangay',
    feederGroup: 'Naga-Feeder-1',
    elevationMeanM: 6,
    floodSusceptibility: 4,
    canopyExposure: 0.45,
    pumpPowerDependency: 0.85,
    backupMitigation: 0.2,
    fiberFloodExposure: 0.65,
    coastalExposure: 0.1,
    centroid: [123.185, 13.624],
  },
  {
    slug: 'masbate-south',
    name: 'Cawayan',
    province: 'Masbate',
    municipality: 'Cawayan',
    zoneKind: 'municipality',
    feederGroup: 'MASELCO-S1',
    elevationMeanM: 12,
    floodSusceptibility: 2,
    canopyExposure: 0.3,
    pumpPowerDependency: 0.5,
    backupMitigation: 0.35,
    fiberFloodExposure: 0.25,
    coastalExposure: 0.6,
    centroid: [123.77, 11.93],
  },
];

describe('storm simulation engine', () => {
  const superTyphoon = STORM_TRACK_PRESETS[0]!;

  it('interpolates eye coordinates and intensity smoothly between keyframes', () => {
    const start = interpolateStormState(superTyphoon, -12);
    const mid = interpolateStormState(superTyphoon, -3);
    const landfall = interpolateStormState(superTyphoon, 0);

    expect(start.hourOffset).toBe(-12);
    expect(landfall.eyeCoordinates).toEqual([123.22, 13.63]);
    expect(mid.eyeCoordinates[0]).toBeGreaterThan(123.22);
    expect(mid.eyeCoordinates[0]).toBeLessThan(124.22);
    expect(mid.maxGustKmh).toBeGreaterThan(200);
  });

  it('applies radial distance decay so eyewall zones receive higher gusts than distant zones', () => {
    const eyeAtNaga = interpolateStormState(superTyphoon, 0);
    const nagaWeather = computeZoneWeatherFromEye(MOCK_ZONES[0]!, eyeAtNaga, 2);
    const masbateWeather = computeZoneWeatherFromEye(MOCK_ZONES[1]!, eyeAtNaga, 0);

    expect(haversineDistanceKm(MOCK_ZONES[0]!.centroid!, eyeAtNaga.eyeCoordinates)).toBeLessThan(10);
    expect(nagaWeather.windGustKmh).toBeGreaterThan(masbateWeather.windGustKmh + 70);
  });

  it('models time-lagged telecom battery cascade as sustained outage hours accumulate', () => {
    const atApproach = simulateStormFrame(MOCK_ZONES, superTyphoon, -12);
    const atPreLandfall = simulateStormFrame(MOCK_ZONES, superTyphoon, -6);
    const atLandfall = simulateStormFrame(MOCK_ZONES, superTyphoon, 0);
    const atPostLandfall = simulateStormFrame(MOCK_ZONES, superTyphoon, 5);

    const nagaApproach = atApproach.zones.find((z) => z.slug === 'naga-centro')!;
    const nagaPre = atPreLandfall.zones.find((z) => z.slug === 'naga-centro')!;
    const nagaLandfall = atLandfall.zones.find((z) => z.slug === 'naga-centro')!;

    expect(nagaLandfall.scores.power).toBeGreaterThan(nagaApproach.scores.power + 30);

    const batteryPointsPre = nagaPre.cascades.internet[1]?.points ?? 0;
    const batteryPointsLandfall = nagaLandfall.cascades.internet[1]?.points ?? 0;
    expect(batteryPointsLandfall).toBeGreaterThan(batteryPointsPre);
    expect(atPostLandfall.impact.maxOutageHours).toBeGreaterThan(atLandfall.impact.maxOutageHours);
  });

  it('builds a custom storm preset and formats Philippine Standard Time accurately', () => {
    const custom = buildCustomStormPreset({
      name: 'Typhoon Ulysses Custom',
      entryCoordinates: [125.05, 13.45],
      landfallCoordinates: [123.22, 13.63],
      exitCoordinates: [121.5, 14.5],
      peakWindKmh: 160,
      peakGustKmh: 200,
      peakRain24hMm: 250,
      eyewallRadiusKm: 35,
    });

    expect(custom.signalLevel).toBe('TCWS #4');
    expect(custom.keyframes).toHaveLength(6);

    const frame = simulateStormFrame(MOCK_ZONES, custom, 0);
    expect(frame.eye.eyeCoordinates).toEqual([123.22, 13.63]);
    expect(frame.impact.peakZoneGustKmh).toBeGreaterThan(150);

    const phtAtLandfall = formatPhtTime('2026-11-26T22:30', 0);
    expect(phtAtLandfall.timeLabel).toBe('10:30 PM PHT');
    expect(phtAtLandfall.dateLabel).toBe('Nov 26');

    const phtPlus6 = formatPhtTime('2026-11-26T22:30', 6);
    expect(phtPlus6.timeLabel).toBe('4:30 AM PHT');
    expect(phtPlus6.dateLabel).toBe('Nov 27');
  });
});
