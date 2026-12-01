import type { SeverityTier, ZoneRiskSnapshot } from '@usp/core';
import { getTierForScore, scaleScoreForHorizon, type ForecastHorizonHours } from '@/lib/theme';

export interface DispatchAction {
  id: string;
  category: 'power' | 'water' | 'telecom' | 'standby';
  priority: 'immediate' | 'standby';
  title: string;
  detail: string;
}

export interface FeederZoneItem {
  zone: ZoneRiskSnapshot;
  composite: number;
  power: number;
  water: number;
  internet: number;
  tier: SeverityTier;
}

export interface FeederDispatchGroup {
  feederGroup: string;
  zones: FeederZoneItem[];
  peakComposite: number;
  avgComposite: number;
  peakTier: SeverityTier;
  peakPower: number;
  peakWater: number;
  peakInternet: number;
  highCritCount: number;
  waterDistricts: string[];
  checklist: DispatchAction[];
}

export interface CoopDispatchGroup {
  coopName: string;
  provinces: string[];
  totalZones: number;
  highCritCount: number;
  peakComposite: number;
  peakTier: SeverityTier;
  feeders: FeederDispatchGroup[];
}

function buildFeederChecklist(
  peakPower: number,
  peakWater: number,
  peakInternet: number,
  maxWaterCascadePts: number,
  waterDistricts: string[]
): DispatchAction[] {
  const actions: DispatchAction[] = [];

  if (peakPower >= 50) {
    actions.push({
      id: 'power-crew',
      category: 'power',
      priority: peakPower >= 75 ? 'immediate' : 'standby',
      title: 'Line Crew & Canopy Staging',
      detail: 'Pre-stage line repair crews, spare cutouts, and chainsaw teams along exposed feeder spans.',
    });
  }

  if (peakWater >= 50 || maxWaterCascadePts >= 15) {
    const wdLabel = waterDistricts.length > 0 ? waterDistricts.join(', ') : 'local booster stations';
    actions.push({
      id: 'water-pump',
      category: 'water',
      priority: peakWater >= 75 ? 'immediate' : 'standby',
      title: 'Booster Pump Generator Fueling',
      detail: `Verify diesel reserves and mobile genset hookups for ${wdLabel} (+${maxWaterCascadePts} pts power-cascade risk).`,
    });
  }

  if (peakInternet >= 50) {
    actions.push({
      id: 'telecom-battery',
      category: 'telecom',
      priority: peakInternet >= 75 ? 'immediate' : 'standby',
      title: 'OLT & Cell Site Battery Check',
      detail: 'Inspect backup battery banks and portable gensets at fiber OLT cabinets and cell towers.',
    });
  }

  if (actions.length === 0) {
    actions.push({
      id: 'routine-standby',
      category: 'standby',
      priority: 'standby',
      title: 'Routine Feeder Monitoring',
      detail: 'Maintain normal patrol readiness and monitor upstream PAGASA / Open-Meteo advisories.',
    });
  }

  return actions;
}

export function groupZonesByCoopAndFeeder(
  zones: ZoneRiskSnapshot[],
  horizonHours: ForecastHorizonHours = 0
): CoopDispatchGroup[] {
  const coopMap = new Map<string, Map<string, FeederZoneItem[]>>();

  for (const zone of zones) {
    const coopName = zone.electricCoop?.trim() || `${zone.province ?? 'Bicol'} Grid`;
    const feederName = zone.feederGroup || 'General Feeder';

    const composite = scaleScoreForHorizon(zone.scores.composite, horizonHours);
    const power = scaleScoreForHorizon(zone.scores.power, horizonHours);
    const water = scaleScoreForHorizon(zone.scores.water, horizonHours);
    const internet = scaleScoreForHorizon(zone.scores.internet, horizonHours);

    let feederMap = coopMap.get(coopName);
    if (!feederMap) {
      feederMap = new Map();
      coopMap.set(coopName, feederMap);
    }
    let list = feederMap.get(feederName);
    if (!list) {
      list = [];
      feederMap.set(feederName, list);
    }
    list.push({
      zone,
      composite,
      power,
      water,
      internet,
      tier: getTierForScore(composite),
    });
  }

  const coops: CoopDispatchGroup[] = [];

  for (const [coopName, feederMap] of coopMap.entries()) {
    const feeders: FeederDispatchGroup[] = [];
    const provinceSet = new Set<string>();

    for (const [feederGroup, items] of feederMap.entries()) {
      items.sort((a, b) => b.composite - a.composite);
      const peakComposite = Math.max(...items.map((i) => i.composite));
      const avgComposite = Math.round(
        items.reduce((sum, i) => sum + i.composite, 0) / items.length
      );
      const peakPower = Math.max(...items.map((i) => i.power));
      const peakWater = Math.max(...items.map((i) => i.water));
      const peakInternet = Math.max(...items.map((i) => i.internet));
      const highCritCount = items.filter(
        (i) => i.tier === 'high' || i.tier === 'critical'
      ).length;

      const waterDistrictsSet = new Set<string>();
      let maxWaterCascadePts = 0;
      for (const item of items) {
        if (item.zone.province) provinceSet.add(item.zone.province);
        if (item.zone.waterDistrict) waterDistrictsSet.add(item.zone.waterDistrict);
        const cascadePts = item.zone.cascades.water.reduce((s, c) => s + c.points, 0);
        if (cascadePts > maxWaterCascadePts) maxWaterCascadePts = cascadePts;
      }

      const waterDistricts = Array.from(waterDistrictsSet);
      feeders.push({
        feederGroup,
        zones: items,
        peakComposite,
        avgComposite,
        peakTier: getTierForScore(peakComposite),
        peakPower,
        peakWater,
        peakInternet,
        highCritCount,
        waterDistricts,
        checklist: buildFeederChecklist(
          peakPower,
          peakWater,
          peakInternet,
          maxWaterCascadePts,
          waterDistricts
        ),
      });
    }

    feeders.sort((a, b) => b.peakComposite - a.peakComposite);
    const totalZones = feeders.reduce((s, f) => s + f.zones.length, 0);
    const highCritCount = feeders.reduce((s, f) => s + f.highCritCount, 0);
    const peakComposite = Math.max(...feeders.map((f) => f.peakComposite));

    coops.push({
      coopName,
      provinces: Array.from(provinceSet),
      totalZones,
      highCritCount,
      peakComposite,
      peakTier: getTierForScore(peakComposite),
      feeders,
    });
  }

  return coops.sort((a, b) => b.peakComposite - a.peakComposite);
}
