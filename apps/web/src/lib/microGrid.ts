import type { UtilityType, ZoneRiskSnapshot } from '@usp/core';
import { getUtilityScoreColor, scaleScoreForHorizon, type ForecastHorizonHours } from '@/lib/theme';

export interface GeoFeature {
  type: 'Feature';
  id: string;
  properties: {
    slug: string;
    name: string;
    province?: string;
    municipality?: string;
    zoneKind?: 'barangay' | 'municipality' | 'city';
    centroid: [number, number];
  };
  geometry: {
    type: 'MultiPolygon';
    coordinates: number[][][][];
  };
}

export interface GeoFeatureCollection {
  type: 'FeatureCollection';
  features: GeoFeature[];
}

export interface MicroSectorFeature {
  type: 'Feature';
  id: string;
  properties: {
    sectorId: string;
    parentSlug: string;
    parentName: string;
    sectorLabel: string;
    composite: number;
    power: number;
    water: number;
    internet: number;
    activeScore: number;
    fillColor: string;
  };
  geometry: {
    type: 'Polygon';
    coordinates: number[][][];
  };
}

export interface MicroSectorCollection {
  type: 'FeatureCollection';
  features: MicroSectorFeature[];
}

export interface InfraLineFeature {
  type: 'Feature';
  properties: {
    utility: 'power' | 'water' | 'internet';
    name: string;
    corridorType: string;
  };
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

export interface InfraNodeFeature {
  type: 'Feature';
  properties: {
    id: string;
    utility: 'power' | 'water' | 'internet';
    name: string;
    kind: string;
    parentSlug: string;
    parentName: string;
    riskScore: number;
  };
  geometry: {
    type: 'Point';
    coordinates: [number, number];
  };
}

export interface InfrastructureBundle {
  lines: { type: 'FeatureCollection'; features: InfraLineFeature[] };
  nodes: { type: 'FeatureCollection'; features: InfraNodeFeature[] };
}

function hashUnit(str: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
}

function clampScore(v: number): number {
  return Math.max(2, Math.min(100, Math.round(v)));
}

/**
 * Sutherland-Hodgman polygon clipping against an axis-aligned cell [minX, minY, maxX, maxY].
 */
function clipRingToRect(
  ring: number[][],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number[][] {
  type Edge = {
    inside: (p: number[]) => boolean;
    intersect: (a: number[], b: number[]) => number[];
  };

  const edges: Edge[] = [
    {
      inside: (p) => p[0]! >= minX,
      intersect: (a, b) => {
        const t = (minX - a[0]!) / (b[0]! - a[0]! || 1e-12);
        return [minX, a[1]! + t * (b[1]! - a[1]!)];
      },
    },
    {
      inside: (p) => p[0]! <= maxX,
      intersect: (a, b) => {
        const t = (maxX - a[0]!) / (b[0]! - a[0]! || 1e-12);
        return [maxX, a[1]! + t * (b[1]! - a[1]!)];
      },
    },
    {
      inside: (p) => p[1]! >= minY,
      intersect: (a, b) => {
        const t = (minY - a[1]!) / (b[1]! - a[1]! || 1e-12);
        return [a[0]! + t * (b[0]! - a[0]!), minY];
      },
    },
    {
      inside: (p) => p[1]! <= maxY,
      intersect: (a, b) => {
        const t = (maxY - a[1]!) / (b[1]! - a[1]! || 1e-12);
        return [a[0]! + t * (b[0]! - a[0]!), maxY];
      },
    },
  ];

  let output = ring.slice(0, ring.length - 1);
  for (const edge of edges) {
    if (output.length < 3) return [];
    const input = output;
    output = [];
    let s = input[input.length - 1]!;
    for (const e of input) {
      if (edge.inside(e)) {
        if (!edge.inside(s)) {
          output.push(edge.intersect(s, e));
        }
        output.push(e);
      } else if (edge.inside(s)) {
        output.push(edge.intersect(s, e));
      }
      s = e;
    }
  }

  if (output.length < 3) return [];
  output.push([...output[0]!]);
  return output;
}

function ringSignedArea(ring: number[][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const p1 = ring[i]!;
    const p2 = ring[i + 1]!;
    area += p1[0]! * p2[1]! - p2[0]! * p1[1]!;
  }
  return Math.abs(area) / 2;
}

function describeSectorPosition(nx: number, ny: number, floodBias: number): string {
  if (Math.abs(nx) < 0.34 && Math.abs(ny) < 0.34) return 'Poblacion / Core Hub';
  const ns = ny > 0.28 ? 'North' : ny < -0.28 ? 'South' : '';
  const ew = nx > 0.28 ? 'East' : nx < -0.28 ? 'West' : '';
  const dir = [ns, ew].filter(Boolean).join('-') || 'Central';
  if (floodBias > 0.35) return `${dir} River / Flood Pocket`;
  if (floodBias < -0.25) return `${dir} Elevated Ridge`;
  return `${dir} Feeder Corridor`;
}

/**
 * Generates clipped intra-area micro-sectors for a single zone or all zones,
 * creating realistic sub-area spatial variance when zoomed in.
 */
export function buildMicroSectorsForFeature(
  feature: GeoFeature,
  zone: ZoneRiskSnapshot | undefined,
  activeUtility: UtilityType,
  horizonHours: ForecastHorizonHours,
  gridSteps?: number
): MicroSectorFeature[] {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const poly of feature.geometry.coordinates) {
    const outer = poly[0];
    if (!outer) continue;
    for (const pt of outer) {
      if (pt[0]! < minX) minX = pt[0]!;
      if (pt[0]! > maxX) maxX = pt[0]!;
      if (pt[1]! < minY) minY = pt[1]!;
      if (pt[1]! > maxY) maxY = pt[1]!;
    }
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (spanX <= 0 || spanY <= 0) return [];

  const isBarangay = feature.properties.zoneKind === 'barangay';
  const steps = gridSteps ?? (isBarangay ? 3 : 4);
  const dx = spanX / steps;
  const dy = spanY / steps;

  const basePower = scaleScoreForHorizon(zone?.scores.power ?? 18, horizonHours);
  const baseWater = scaleScoreForHorizon(zone?.scores.water ?? 14, horizonHours);
  const baseInternet = scaleScoreForHorizon(zone?.scores.internet ?? 12, horizonHours);

  const floodAngle = hashUnit(feature.properties.slug, 101) * Math.PI * 2;
  const canopyAngle = hashUnit(feature.properties.slug, 203) * Math.PI * 2;
  const results: MicroSectorFeature[] = [];

  for (let ix = 0; ix < steps; ix++) {
    for (let iy = 0; iy < steps; iy++) {
      const cx0 = minX + ix * dx;
      const cx1 = cx0 + dx;
      const cy0 = minY + iy * dy;
      const cy1 = cy0 + dy;

      // Normalized coordinates [-1, 1] inside bbox
      const nx = ((ix + 0.5) / steps) * 2 - 1;
      const ny = ((iy + 0.5) / steps) * 2 - 1;
      const radial = Math.min(1, Math.hypot(nx, ny) / 1.414);

      const floodGradient = nx * Math.cos(floodAngle) + ny * Math.sin(floodAngle);
      const canopyGradient = nx * Math.cos(canopyAngle) + ny * Math.sin(canopyAngle);
      const cellNoise = (hashUnit(`${feature.properties.slug}-${ix}-${iy}`, 313) - 0.5) * 10;

      // Intra-area variance: tail-end power lines & vegetated fringes vs core hub
      const powerDelta = (radial - 0.42) * 24 + canopyGradient * 10 + cellNoise;
      const waterDelta = floodGradient * 22 + (radial - 0.3) * 8 + cellNoise * 0.8;
      const internetDelta = (radial - 0.38) * 20 + floodGradient * 9 - (1 - radial) * 6 + cellNoise;

      const power = clampScore(basePower + powerDelta);
      const water = clampScore(baseWater + waterDelta);
      const internet = clampScore(baseInternet + internetDelta);
      const composite = clampScore(0.44 * power + 0.30 * water + 0.26 * internet);

      const scoreMap = { composite, power, water, internet };
      const activeScore = scoreMap[activeUtility];
      const fillColor = getUtilityScoreColor(activeUtility, activeScore);
      const sectorLabel = describeSectorPosition(nx, ny, floodGradient);

      let polyIdx = 0;
      for (const poly of feature.geometry.coordinates) {
        const outer = poly[0];
        if (!outer || outer.length < 4) continue;
        const clipped = clipRingToRect(outer, cx0, cy0, cx1, cy1);
        if (clipped.length >= 4 && ringSignedArea(clipped) > spanX * spanY * 0.004) {
          const sectorId = `${feature.properties.slug}-s${ix}-${iy}-${polyIdx}`;
          results.push({
            type: 'Feature',
            id: sectorId,
            properties: {
              sectorId,
              parentSlug: feature.properties.slug,
              parentName: feature.properties.name,
              sectorLabel,
              composite,
              power,
              water,
              internet,
              activeScore,
              fillColor,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [clipped],
            },
          });
          polyIdx++;
        }
      }
    }
  }

  return results;
}

export function buildAllMicroSectors(
  geojson: GeoFeatureCollection,
  zonesBySlug: Map<string, ZoneRiskSnapshot>,
  activeUtility: UtilityType,
  horizonHours: ForecastHorizonHours
): MicroSectorCollection {
  const features: MicroSectorFeature[] = [];
  for (const f of geojson.features) {
    const z = zonesBySlug.get(f.properties.slug);
    features.push(...buildMicroSectorsForFeature(f, z, activeUtility, horizonHours));
  }
  return { type: 'FeatureCollection', features };
}

/**
 * Generates regional Bicol transmission/fiber/water corridors and per-zone
 * utility infrastructure nodes (substations, pump stations, cell towers).
 */
export function buildBicolInfrastructure(
  geojson: GeoFeatureCollection,
  zonesBySlug: Map<string, ZoneRiskSnapshot>,
  activeUtility: UtilityType,
  horizonHours: ForecastHorizonHours
): InfrastructureBundle {
  const lines: InfraLineFeature[] = [
    // Power 69kV / 230kV Regional Spine
    {
      type: 'Feature',
      properties: { utility: 'power', name: 'Bicol 230kV/69kV Main Grid Spine', corridorType: 'Transmission' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [122.83, 14.16], // Labo
          [122.95, 14.11], // Daet
          [122.98, 13.78], // Sipocot
          [123.06, 13.69], // Libmanan
          [123.19, 13.62], // Naga
          [123.27, 13.56], // Pili
          [123.41, 13.42], // Iriga
          [123.48, 13.30], // Polangui
          [123.54, 13.22], // Ligao
          [123.71, 13.14], // Daraga
          [123.74, 13.14], // Legazpi
          [123.95, 13.00], // Castilla
          [124.01, 12.97], // Sorsogon
          [123.88, 12.67], // Bulan
          [124.08, 12.58], // Matnog
        ],
      },
    },
    {
      type: 'Feature',
      properties: { utility: 'power', name: 'Partido–Caramoan 69kV Feeder', corridorType: 'Sub-transmission' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [123.27, 13.56], // Pili
          [123.49, 13.63], // Tigaon
          [123.50, 13.70], // Goa
          [123.86, 13.77], // Caramoan
        ],
      },
    },
    {
      type: 'Feature',
      properties: { utility: 'power', name: 'Albay–Catanduanes Submarine Link', corridorType: 'Submarine Cable' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [123.73, 13.36], // Tabaco
          [124.10, 13.60], // San Andres
          [124.23, 13.58], // Virac
        ],
      },
    },
    // Fiber Backbone
    {
      type: 'Feature',
      properties: { utility: 'internet', name: 'Bicol Pan-Philippine Fiber Trunk', corridorType: 'National Fiber' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [122.46, 14.23], // Sta Elena
          [122.95, 14.11], // Daet
          [123.19, 13.62], // Naga
          [123.41, 13.42], // Iriga
          [123.74, 13.14], // Legazpi
          [124.01, 12.97], // Sorsogon
          [123.62, 12.37], // Masbate submarine hop
        ],
      },
    },
    {
      type: 'Feature',
      properties: { utility: 'internet', name: 'Catanduanes Submarine Fiber Spur', corridorType: 'Submarine Fiber' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [123.74, 13.14], // Legazpi
          [124.23, 13.58], // Virac
          [124.28, 13.85], // Viga
        ],
      },
    },
    // Major Water Aqueduct / River Corridor
    {
      type: 'Feature',
      properties: { utility: 'water', name: 'Metro Naga–Pili–Isarog Spring Main', corridorType: 'Bulk Water Main' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [123.33, 13.66], // Panicuason / Isarog springs
          [123.24, 13.65], // Pacol
          [123.20, 13.63], // Balatas
          [123.19, 13.62], // Naga CBD
          [123.18, 13.61], // Sabang / Mabolo
        ],
      },
    },
    {
      type: 'Feature',
      properties: { utility: 'water', name: 'Mayon–Legazpi–Daraga Aqueduct', corridorType: 'Bulk Water Main' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [123.66, 13.20], // Mayon slope intake
          [123.71, 13.14], // Daraga
          [123.74, 13.14], // Legazpi
        ],
      },
    },
  ];

  const nodes: InfraNodeFeature[] = [];
  for (const f of geojson.features) {
    const slug = f.properties.slug;
    const z = zonesBySlug.get(slug);
    const [cx, cy] = f.properties.centroid;
    const isBarangay = f.properties.zoneKind === 'barangay';
    const spread = isBarangay ? 0.0028 : 0.018;

    const pScore = scaleScoreForHorizon(z?.scores.power ?? 18, horizonHours);
    const wScore = scaleScoreForHorizon(z?.scores.water ?? 14, horizonHours);
    const iScore = scaleScoreForHorizon(z?.scores.internet ?? 12, horizonHours);

    const a1 = hashUnit(slug, 17) * Math.PI * 2;
    const a2 = a1 + 2.1;
    const a3 = a1 + 4.2;

    if (activeUtility === 'composite' || activeUtility === 'power') {
      nodes.push({
        type: 'Feature',
        properties: {
          id: `${slug}-pwr`,
          utility: 'power',
          name: `${f.properties.name} ${isBarangay ? 'Feeder Node' : 'Substation'}`,
          kind: isBarangay ? 'Distribution Transformer' : '69kV Substation',
          parentSlug: slug,
          parentName: f.properties.name,
          riskScore: pScore,
        },
        geometry: {
          type: 'Point',
          coordinates: [cx + Math.cos(a1) * spread, cy + Math.sin(a1) * spread],
        },
      });
    }

    if (activeUtility === 'composite' || activeUtility === 'water') {
      nodes.push({
        type: 'Feature',
        properties: {
          id: `${slug}-wat`,
          utility: 'water',
          name: `${f.properties.name} ${isBarangay ? 'Booster Pump' : 'Pump Station'}`,
          kind: isBarangay ? 'Booster Station' : 'Water Treatment & Pump',
          parentSlug: slug,
          parentName: f.properties.name,
          riskScore: wScore,
        },
        geometry: {
          type: 'Point',
          coordinates: [cx + Math.cos(a2) * spread, cy + Math.sin(a2) * spread],
        },
      });
    }

    if (activeUtility === 'composite' || activeUtility === 'internet') {
      nodes.push({
        type: 'Feature',
        properties: {
          id: `${slug}-net`,
          utility: 'internet',
          name: `${f.properties.name} ${isBarangay ? 'OLT / BTS' : 'Core Cell Hub'}`,
          kind: isBarangay ? 'Optical Line Terminal' : 'Macro BTS & Fiber Hub',
          parentSlug: slug,
          parentName: f.properties.name,
          riskScore: iScore,
        },
        geometry: {
          type: 'Point',
          coordinates: [cx + Math.cos(a3) * spread, cy + Math.sin(a3) * spread],
        },
      });
    }
  }

  return {
    lines: {
      type: 'FeatureCollection',
      features:
        activeUtility === 'composite'
          ? lines
          : lines.filter((l) => l.properties.utility === activeUtility),
    },
    nodes: {
      type: 'FeatureCollection',
      features: nodes,
    },
  };
}
