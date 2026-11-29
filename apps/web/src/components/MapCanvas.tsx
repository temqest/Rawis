'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Eye, Layers, RotateCcw, ZoomIn } from 'lucide-react';
import type { UtilityType, ZoneRiskSnapshot } from '@usp/core';
import {
  getMapboxFillExpression,
  getUtilityScoreColor,
  scaleScoreForHorizon,
  UTILITY_PALETTES,
  type ForecastHorizonHours,
} from '@/lib/theme';
import {
  buildAllMicroSectors,
  buildBicolInfrastructure,
  buildMicroSectorsForFeature,
  type GeoFeature,
  type GeoFeatureCollection,
  type MicroSectorFeature,
} from '@/lib/microGrid';

export type { GeoFeature, GeoFeatureCollection };

export interface StormOverlayData {
  eyeCoordinates: [number, number];
  eyewallRadiusKm: number;
  galeRadiusKm: number;
  maxGustKmh: number;
  fullPath: [number, number][];
  traversedPath: [number, number][];
}

interface MapCanvasProps {
  geojson: GeoFeatureCollection | null;
  provincesGeoJson?: GeoFeatureCollection | null;
  zones: ZoneRiskSnapshot[];
  activeUtility: UtilityType;
  horizonHours?: ForecastHorizonHours;
  selectedSlug: string | null;
  activeProvince: string;
  zoomFocusNonce?: number;
  stormOverlay?: StormOverlayData | null;
  leftInset?: boolean;
  onSelectProvince: (province: string) => void;
  onSelectZone: (slug: string) => void;
}

export const BICOL_REGION_OPTIONS = [
  { id: 'All', label: 'All Bicol', center: [123.42, 13.38] as [number, number], zoom: 7.9, pitch: 0 },
  { id: 'Camarines Norte', label: 'Cam. Norte', center: [122.78, 14.12] as [number, number], zoom: 9.7, pitch: 12 },
  { id: 'Camarines Sur', label: 'Cam. Sur', center: [123.32, 13.62] as [number, number], zoom: 9.4, pitch: 12 },
  { id: 'Naga City', label: 'Naga (27 Brgy)', center: [123.225, 13.635] as [number, number], zoom: 12.4, pitch: 24 },
  { id: 'Albay', label: 'Albay', center: [123.62, 13.18] as [number, number], zoom: 9.8, pitch: 14 },
  { id: 'Sorsogon', label: 'Sorsogon', center: [123.95, 12.82] as [number, number], zoom: 9.8, pitch: 14 },
  { id: 'Catanduanes', label: 'Catanduanes', center: [124.24, 13.78] as [number, number], zoom: 10.0, pitch: 18 },
  { id: 'Masbate', label: 'Masbate', center: [123.58, 12.22] as [number, number], zoom: 9.4, pitch: 12 },
] as const;

interface HoveredInfo {
  title: string;
  subtitle: string;
  score: number;
  power?: number;
  water?: number;
  internet?: number;
  accent: string;
}

function getBoundsForFeatures(features: GeoFeature[]): {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
} {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const f of features) {
    for (const poly of f.geometry.coordinates) {
      for (const ring of poly) {
        for (const pt of ring) {
          const lon = pt[0] ?? 0;
          const lat = pt[1] ?? 0;
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }
  }
  return { minLon, maxLon, minLat, maxLat };
}

function projectRingToPath(
  ring: number[][],
  project: (lon: number, lat: number) => [number, number]
): string {
  return (
    ring
      .map((pt, idx) => {
        const [x, y] = project(pt[0] ?? 0, pt[1] ?? 0);
        return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ') + ' Z'
  );
}

function createCircleRing(
  center: [number, number],
  radiusKm: number,
  steps = 48
): [number, number][] {
  const [lon, lat] = center;
  const latDeg = radiusKm / 110.574;
  const lonDeg = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    ring.push([lon + Math.cos(angle) * lonDeg, lat + Math.sin(angle) * latDeg]);
  }
  return ring;
}

export function MapCanvas({
  geojson,
  provincesGeoJson,
  zones,
  activeUtility,
  horizonHours = 0,
  selectedSlug,
  activeProvince,
  zoomFocusNonce = 0,
  stormOverlay = null,
  leftInset = false,
  onSelectProvince,
  onSelectZone,
}: MapCanvasProps) {
  const mapboxToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() ?? '';
  const hasMapbox = mapboxToken.length > 10;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('mapbox-gl').Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [currentZoom, setCurrentZoom] = useState(7.9);
  const [hoveredInfo, setHoveredInfo] = useState<HoveredInfo | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const [showMicroGrid, setShowMicroGrid] = useState(true);
  const [showInfrastructure, setShowInfrastructure] = useState(true);

  const onSelectZoneRef = useRef(onSelectZone);
  onSelectZoneRef.current = onSelectZone;
  const activeUtilityRef = useRef(activeUtility);
  activeUtilityRef.current = activeUtility;

  const scoreBySlug = useMemo(() => {
    const map = new Map<string, ZoneRiskSnapshot>();
    for (const z of zones) map.set(z.slug, z);
    return map;
  }, [zones]);
  const scoreBySlugRef = useRef(scoreBySlug);
  scoreBySlugRef.current = scoreBySlug;

  const microSectors = useMemo(() => {
    if (!geojson) return null;
    return buildAllMicroSectors(geojson, scoreBySlug, activeUtility, horizonHours);
  }, [geojson, scoreBySlug, activeUtility, horizonHours]);

  const infrastructure = useMemo(() => {
    if (!geojson) return null;
    return buildBicolInfrastructure(geojson, scoreBySlug, activeUtility, horizonHours);
  }, [geojson, scoreBySlug, activeUtility, horizonHours]);

  // Initialize Mapbox GL JS once when token is present
  useEffect(() => {
    if (!hasMapbox || !geojson || !containerRef.current || mapRef.current) return;

    let disposed = false;
    (async () => {
      try {
        const mapboxgl = (await import('mapbox-gl')).default;
        if (disposed || !containerRef.current) return;

        mapboxgl.accessToken = mapboxToken;
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const map = new mapboxgl.Map({
          container: containerRef.current,
          style: 'mapbox://styles/mapbox/dark-v11',
          center: BICOL_REGION_OPTIONS[0].center,
          zoom: BICOL_REGION_OPTIONS[0].zoom,
          pitch: 0,
          attributionControl: true,
          fadeDuration: reducedMotion ? 0 : 250,
        });

        map.addControl(
          new mapboxgl.NavigationControl({ showCompass: true, showZoom: true }),
          'bottom-right'
        );

        map.on('zoom', () => {
          setCurrentZoom(Number(map.getZoom().toFixed(2)));
        });

        map.on('load', () => {
          if (disposed) return;

          const layers = map.getStyle().layers ?? [];
          const firstSymbolId = layers.find((l) => l.type === 'symbol')?.id;

          for (const layer of layers) {
            try {
              if (layer.id.includes('road') || layer.id.includes('tunnel') || layer.id.includes('bridge')) {
                if (layer.type === 'line') {
                  map.setPaintProperty(layer.id, 'line-opacity', 0.34);
                }
              } else if (layer.id.includes('landuse') || layer.id.includes('building')) {
                if (layer.type === 'fill') {
                  map.setPaintProperty(layer.id, 'fill-opacity', 0.24);
                }
              } else if (layer.id === 'water' || layer.id.includes('waterway')) {
                if (layer.type === 'fill') {
                  map.setPaintProperty(layer.id, 'fill-color', '#091523');
                } else if (layer.type === 'line') {
                  map.setPaintProperty(layer.id, 'line-color', '#1A3A5C');
                  map.setPaintProperty(layer.id, 'line-opacity', 0.85);
                }
              } else if (layer.type === 'symbol') {
                map.setPaintProperty(layer.id, 'text-halo-color', '#0B0F14');
                map.setPaintProperty(layer.id, 'text-halo-width', 1.6);
                map.setPaintProperty(layer.id, 'text-halo-blur', 0.5);
              }
            } catch {
              // Ignore style layers that do not support a given paint property
            }
          }

          map.addSource('bicol-zones', {
            type: 'geojson',
            data: geojson as unknown as import('mapbox-gl').GeoJSONSourceSpecification['data'],
            promoteId: 'slug',
          });

          if (provincesGeoJson && provincesGeoJson.features.length > 0) {
            map.addSource('bicol-provinces', {
              type: 'geojson',
              data: provincesGeoJson as unknown as import('mapbox-gl').GeoJSONSourceSpecification['data'],
            });
          }

          map.addSource('micro-sectors', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('infra-lines', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('infra-nodes', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('storm-track-full', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('storm-track-traversed', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('storm-wind-field', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          map.addSource('storm-eye', {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          });

          // 1. Primary Zone Choropleth (fades gently at high zoom so micro-sectors shine)
          map.addLayer(
            {
              id: 'zones-fill',
              type: 'fill',
              source: 'bicol-zones',
              paint: {
                'fill-color': getMapboxFillExpression(activeUtilityRef.current) as import('mapbox-gl').ExpressionSpecification,
                'fill-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  8.5,
                  [
                    'case',
                    ['boolean', ['feature-state', 'selected'], false],
                    0.72,
                    ['boolean', ['feature-state', 'hover'], false],
                    0.64,
                    0.50,
                  ],
                  12.4,
                  [
                    'case',
                    ['boolean', ['feature-state', 'selected'], false],
                    0.22,
                    0.16,
                  ],
                ],
                'fill-color-transition': { duration: reducedMotion ? 0 : 400 },
              },
            },
            firstSymbolId
          );

          // 2. Intra-Area Micro-Sectors (reveals neighborhood variance as user zooms in)
          map.addLayer(
            {
              id: 'micro-sectors-fill',
              type: 'fill',
              source: 'micro-sectors',
              paint: {
                'fill-color': ['get', 'fillColor'],
                'fill-opacity': [
                  'interpolate',
                  ['linear'],
                  ['zoom'],
                  9.4,
                  0,
                  10.8,
                  0.68,
                  13.5,
                  0.78,
                ],
              },
            },
            firstSymbolId
          );

          map.addLayer(
            {
              id: 'micro-sectors-outline',
              type: 'line',
              source: 'micro-sectors',
              paint: {
                'line-color': 'rgba(11, 15, 20, 0.55)',
                'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.3, 13.5, 1.0],
                'line-opacity': ['interpolate', ['linear'], ['zoom'], 9.6, 0, 11.0, 0.75],
              },
            },
            firstSymbolId
          );

          // 3. Zone Boundaries & Province Boundaries
          map.addLayer(
            {
              id: 'zones-outline',
              type: 'line',
              source: 'bicol-zones',
              paint: {
                'line-color': [
                  'case',
                  ['boolean', ['feature-state', 'selected'], false],
                  '#F8FAFC',
                  ['boolean', ['feature-state', 'hover'], false],
                  '#CBD5E1',
                  'rgba(255,255,255,0.16)',
                ],
                'line-width': [
                  'case',
                  ['boolean', ['feature-state', 'selected'], false],
                  2.4,
                  ['boolean', ['feature-state', 'hover'], false],
                  1.6,
                  0.8,
                ],
              },
            },
            firstSymbolId
          );

          if (map.getSource('bicol-provinces')) {
            map.addLayer(
              {
                id: 'provinces-outline',
                type: 'line',
                source: 'bicol-provinces',
                paint: {
                  'line-color': 'rgba(226, 232, 240, 0.35)',
                  'line-width': ['interpolate', ['linear'], ['zoom'], 7.5, 1.4, 11, 2.2],
                  'line-dasharray': [4, 2],
                },
              },
              firstSymbolId
            );
          }

          // 4. Utility Infrastructure Corridors & Nodes (Distinct per-utility colors)
          map.addLayer(
            {
              id: 'infra-lines-layer',
              type: 'line',
              source: 'infra-lines',
              paint: {
                'line-color': [
                  'match',
                  ['get', 'utility'],
                  'power',
                  '#F59E0B',
                  'water',
                  '#06B6D4',
                  'internet',
                  '#A855F7',
                  '#E2E8F0',
                ],
                'line-width': ['interpolate', ['linear'], ['zoom'], 7.5, 1.4, 12, 2.6],
                'line-opacity': 0.8,
                'line-dasharray': [2, 1.5],
              },
            },
            firstSymbolId
          );

          map.addLayer({
            id: 'infra-nodes-layer',
            type: 'circle',
            source: 'infra-nodes',
            paint: {
              'circle-radius': [
                'interpolate',
                ['linear'],
                ['zoom'],
                8,
                2.5,
                11,
                4.5,
                13.5,
                6.5,
              ],
              'circle-color': [
                'match',
                ['get', 'utility'],
                'power',
                '#FBBF24',
                'water',
                '#22D3EE',
                'internet',
                '#C084FC',
                '#F8FAFC',
              ],
              'circle-stroke-color': '#0B0F14',
              'circle-stroke-width': 1.5,
              'circle-opacity': ['interpolate', ['linear'], ['zoom'], 8.2, 0.35, 10.2, 0.95],
              'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 8.2, 0.35, 10.2, 0.95],
            },
          });

          // 5. Animated Storm Simulation Layers (wind field, track path, pulsing eyewall)
          map.addLayer({
            id: 'storm-wind-gale-fill',
            type: 'fill',
            source: 'storm-wind-field',
            filter: ['==', ['get', 'band'], 'gale'],
            paint: {
              'fill-color': '#8B5CF6',
              'fill-opacity': 0.11,
              'fill-outline-color': 'rgba(167, 139, 250, 0.45)',
            },
          });

          map.addLayer({
            id: 'storm-wind-eyewall-fill',
            type: 'fill',
            source: 'storm-wind-field',
            filter: ['==', ['get', 'band'], 'eyewall'],
            paint: {
              'fill-color': '#F43F5E',
              'fill-opacity': 0.22,
              'fill-outline-color': 'rgba(251, 113, 133, 0.75)',
            },
          });

          map.addLayer({
            id: 'storm-track-full-line',
            type: 'line',
            source: 'storm-track-full',
            paint: {
              'line-color': 'rgba(226, 232, 240, 0.4)',
              'line-width': 2,
              'line-dasharray': [3, 3],
            },
          });

          map.addLayer({
            id: 'storm-track-traversed-line',
            type: 'line',
            source: 'storm-track-traversed',
            paint: {
              'line-color': '#A855F7',
              'line-width': 3.2,
              'line-opacity': 0.9,
            },
          });

          map.addLayer({
            id: 'storm-eye-halo',
            type: 'circle',
            source: 'storm-eye',
            paint: {
              'circle-radius': 18,
              'circle-color': '#F43F5E',
              'circle-opacity': 0.28,
              'circle-stroke-width': 1.5,
              'circle-stroke-color': '#FB7185',
            },
          });

          map.addLayer({
            id: 'storm-eye-core',
            type: 'circle',
            source: 'storm-eye',
            paint: {
              'circle-radius': 6.5,
              'circle-color': '#F8FAFC',
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#F43F5E',
            },
          });

          // Interactive hover for Infrastructure Nodes > Micro-Sectors > Zones
          let currentHover: string | null = null;

          map.on('mousemove', 'infra-nodes-layer', (e) => {
            const props = (e.features?.[0] as { properties?: { name?: string; kind?: string; utility?: UtilityType; riskScore?: number } } | undefined)?.properties;
            if (!props?.name) return;
            map.getCanvas().style.cursor = 'pointer';
            const u = props.utility ?? 'composite';
            setHoveredInfo({
              title: props.name,
              subtitle: props.kind ?? 'Utility Asset',
              score: Number(props.riskScore ?? 0),
              accent: UTILITY_PALETTES[u]?.accent ?? '#F3F6FA',
            });
          });

          map.on('mousemove', 'micro-sectors-fill', (e) => {
            if (map.getZoom() < 10.2) return;
            const nodeHits = map.queryRenderedFeatures(e.point, { layers: ['infra-nodes-layer'] });
            if (nodeHits.length > 0) return;
            const props = (e.features?.[0] as {
              properties?: {
                parentSlug?: string;
                parentName?: string;
                sectorLabel?: string;
                activeScore?: number;
                power?: number;
                water?: number;
                internet?: number;
              };
            } | undefined)?.properties;
            if (!props?.parentName) return;
            map.getCanvas().style.cursor = 'pointer';
            setHoveredInfo({
              title: `${props.parentName} · ${props.sectorLabel}`,
              subtitle: `P:${props.power}  W:${props.water}  I:${props.internet}`,
              score: Number(props.activeScore ?? 0),
              power: Number(props.power ?? 0),
              water: Number(props.water ?? 0),
              internet: Number(props.internet ?? 0),
              accent: UTILITY_PALETTES[activeUtilityRef.current].accent,
            });
          });

          map.on('mousemove', 'zones-fill', (e) => {
            const props = (e.features?.[0] as {
              properties?: { slug?: string; name?: string; province?: string; municipality?: string };
            } | undefined)?.properties;
            const slug = props?.slug;
            if (!slug) return;
            map.getCanvas().style.cursor = 'pointer';
            if (currentHover && currentHover !== slug) {
              map.setFeatureState({ source: 'bicol-zones', id: currentHover }, { hover: false });
            }
            currentHover = slug;
            map.setFeatureState({ source: 'bicol-zones', id: slug }, { hover: true });

            if (map.getZoom() < 10.2) {
              const z = scoreBySlugRef.current.get(slug);
              if (z) {
                setHoveredInfo({
                  title: props?.name ?? z.name,
                  subtitle: `${props?.province ?? z.province ?? 'Bicol'} · ${z.electricCoop ?? z.feederGroup}`,
                  score: z.scores[activeUtilityRef.current],
                  accent: UTILITY_PALETTES[activeUtilityRef.current].accent,
                });
              }
            }
          });

          map.on('mouseleave', 'zones-fill', () => {
            map.getCanvas().style.cursor = '';
            if (currentHover) {
              map.setFeatureState({ source: 'bicol-zones', id: currentHover }, { hover: false });
            }
            currentHover = null;
            setHoveredInfo(null);
          });

          map.on('click', 'infra-nodes-layer', (e) => {
            const parentSlug = (e.features?.[0] as { properties?: { parentSlug?: string } } | undefined)?.properties?.parentSlug;
            if (parentSlug) onSelectZoneRef.current(parentSlug);
          });

          map.on('click', 'zones-fill', (e) => {
            const slug = (e.features?.[0] as { properties?: { slug?: string } } | undefined)?.properties?.slug;
            if (slug) onSelectZoneRef.current(slug);
          });

          mapRef.current = map;
          setMapReady(true);
        });

        map.on('error', () => {
          if (!mapRef.current) {
            setWebglFailed(true);
          }
        });
      } catch {
        setWebglFailed(true);
      }
    })();

    return () => {
      disposed = true;
      mapRef.current?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [hasMapbox, mapboxToken, geojson, provincesGeoJson]);

  // Update fill-color expression only when utility palette changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.setPaintProperty(
      'zones-fill',
      'fill-color',
      getMapboxFillExpression(activeUtility) as import('mapbox-gl').ExpressionSpecification
    );
  }, [mapReady, activeUtility]);

  // Update dynamic per-utility colors, micro-sectors, and infrastructure overlays
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !geojson) return;

    for (const f of geojson.features) {
      const slug = f.properties.slug;
      const z = scoreBySlug.get(slug);
      const baseScore = z ? z.scores[activeUtility] : 0;
      const score = scaleScoreForHorizon(baseScore, horizonHours);
      map.setFeatureState(
        { source: 'bicol-zones', id: slug },
        {
          score,
          selected: slug === selectedSlug,
        }
      );
    }

    type GeoData = import('mapbox-gl').GeoJSONSourceSpecification['data'];
    const microSource = map.getSource('micro-sectors') as import('mapbox-gl').GeoJSONSource | undefined;
    if (microSource && microSectors) {
      microSource.setData(
        (showMicroGrid ? microSectors : { type: 'FeatureCollection', features: [] }) as unknown as GeoData
      );
    }

    const linesSource = map.getSource('infra-lines') as import('mapbox-gl').GeoJSONSource | undefined;
    const nodesSource = map.getSource('infra-nodes') as import('mapbox-gl').GeoJSONSource | undefined;
    if (linesSource && nodesSource && infrastructure) {
      linesSource.setData(
        (showInfrastructure ? infrastructure.lines : { type: 'FeatureCollection', features: [] }) as unknown as GeoData
      );
      nodesSource.setData(
        (showInfrastructure ? infrastructure.nodes : { type: 'FeatureCollection', features: [] }) as unknown as GeoData
      );
    }
  }, [
    mapReady,
    geojson,
    scoreBySlug,
    activeUtility,
    horizonHours,
    selectedSlug,
    microSectors,
    infrastructure,
    showMicroGrid,
    showInfrastructure,
  ]);

  // Sync Animated Storm Track, Wind Radii & Eye Position in Mapbox
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    type GeoData = import('mapbox-gl').GeoJSONSourceSpecification['data'];
    const empty: GeoData = { type: 'FeatureCollection', features: [] };

    const fullSrc = map.getSource('storm-track-full') as import('mapbox-gl').GeoJSONSource | undefined;
    const travSrc = map.getSource('storm-track-traversed') as import('mapbox-gl').GeoJSONSource | undefined;
    const windSrc = map.getSource('storm-wind-field') as import('mapbox-gl').GeoJSONSource | undefined;
    const eyeSrc = map.getSource('storm-eye') as import('mapbox-gl').GeoJSONSource | undefined;

    if (!stormOverlay) {
      fullSrc?.setData(empty);
      travSrc?.setData(empty);
      windSrc?.setData(empty);
      eyeSrc?.setData(empty);
      return;
    }

    fullSrc?.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: stormOverlay.fullPath },
        },
      ],
    } as unknown as GeoData);

    travSrc?.setData({
      type: 'FeatureCollection',
      features:
        stormOverlay.traversedPath.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: stormOverlay.traversedPath },
              },
            ]
          : [],
    } as unknown as GeoData);

    windSrc?.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { band: 'gale' },
          geometry: {
            type: 'Polygon',
            coordinates: [createCircleRing(stormOverlay.eyeCoordinates, stormOverlay.galeRadiusKm)],
          },
        },
        {
          type: 'Feature',
          properties: { band: 'eyewall' },
          geometry: {
            type: 'Polygon',
            coordinates: [createCircleRing(stormOverlay.eyeCoordinates, stormOverlay.eyewallRadiusKm)],
          },
        },
      ],
    } as unknown as GeoData);

    eyeSrc?.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { maxGustKmh: stormOverlay.maxGustKmh },
          geometry: { type: 'Point', coordinates: stormOverlay.eyeCoordinates },
        },
      ],
    } as unknown as GeoData);
  }, [mapReady, stormOverlay]);

  // Fly to selected zone (deep zoom into micro-sectors)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !geojson || !selectedSlug) return;
    const feature = geojson.features.find((f) => f.properties.slug === selectedSlug);
    if (!feature) return;
    const isBarangay = feature.properties.zoneKind === 'barangay';
    const targetZoom = zoomFocusNonce > 0 ? (isBarangay ? 14.0 : 12.2) : isBarangay ? 13.2 : 11.4;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({
      center: feature.properties.centroid,
      zoom: Math.max(map.getZoom(), targetZoom),
      pitch: 28,
      duration: reducedMotion ? 0 : 900,
      essential: true,
      padding: { right: 410, top: 72, bottom: 72, left: 260 },
    });
  }, [mapReady, geojson, selectedSlug, zoomFocusNonce]);

  // Fly to province preset when activeProvince changes (from sidebar or pills)
  const flyToProvince = useCallback((provinceId: string) => {
    onSelectProvince(provinceId);
  }, [onSelectProvince]);

  const prevProvinceRef = useRef<string>(activeProvince);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (prevProvinceRef.current === activeProvince) return;
    prevProvinceRef.current = activeProvince;
    const preset = BICOL_REGION_OPTIONS.find((p) => p.id === activeProvince) ?? BICOL_REGION_OPTIONS[0];
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.flyTo({
      center: preset.center,
      zoom: preset.zoom,
      pitch: preset.pitch,
      duration: reducedMotion ? 0 : 850,
      essential: true,
      padding: { top: 64, bottom: 64, left: 40, right: 40 },
    });
  }, [mapReady, activeProvince]);

  const activePalette = UTILITY_PALETTES[activeUtility];
  const zoomTierLabel =
    currentZoom >= 12.2
      ? 'Micro-Sector Detail'
      : currentZoom >= 10.0
      ? 'Municipal / Barangay'
      : 'Bicol Regional';

  // SVG Fallback computations (supports province zoom, zone zoom, micro-sectors, and distinct colors)
  const svgScene = useMemo(() => {
    if (!geojson) return null;

    let focusFeatures = geojson.features;
    const selectedFeature = selectedSlug
      ? geojson.features.find((f) => f.properties.slug === selectedSlug) ?? null
      : null;

    if (selectedFeature) {
      focusFeatures = [selectedFeature];
    } else if (activeProvince === 'Naga City') {
      focusFeatures = geojson.features.filter((f) => f.properties.municipality === 'Naga City');
    } else if (activeProvince !== 'All') {
      focusFeatures = geojson.features.filter((f) => f.properties.province === activeProvince);
    }

    const bounds = getBoundsForFeatures(focusFeatures.length > 0 ? focusFeatures : geojson.features);
    const width = 1000;
    const height = 720;
    const pad = selectedFeature ? 90 : 54;
    const lonSpan = bounds.maxLon - bounds.minLon || 0.04;
    const latSpan = bounds.maxLat - bounds.minLat || 0.04;
    const scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
    const offsetX = (width - lonSpan * scale) / 2;
    const offsetY = (height - latSpan * scale) / 2;

    const project = (lon: number, lat: number): [number, number] => [
      offsetX + (lon - bounds.minLon) * scale,
      height - (offsetY + (lat - bounds.minLat) * scale),
    ];

    const zonePaths = geojson.features.map((f) => {
      const d = f.geometry.coordinates
        .map((poly) => poly.map((ring) => projectRingToPath(ring, project)).join(' '))
        .join(' ');
      const [cx, cy] = project(f.properties.centroid[0], f.properties.centroid[1]);
      return {
        slug: f.properties.slug,
        name: f.properties.name,
        province: f.properties.province,
        d,
        cx,
        cy,
      };
    });

    const focusedMicroSectors: Array<{
      sector: MicroSectorFeature;
      d: string;
    }> = [];
    if (showMicroGrid && (selectedFeature || activeProvince !== 'All')) {
      const targetList = selectedFeature ? [selectedFeature] : focusFeatures.slice(0, 27);
      for (const f of targetList) {
        const z = scoreBySlug.get(f.properties.slug);
        const sectors = buildMicroSectorsForFeature(f, z, activeUtility, horizonHours);
        for (const s of sectors) {
          focusedMicroSectors.push({
            sector: s,
            d: projectRingToPath(s.geometry.coordinates[0]!, project),
          });
        }
      }
    }

    const svgNodes =
      showInfrastructure && infrastructure
        ? infrastructure.nodes.features
            .filter((n) => !selectedFeature || n.properties.parentSlug === selectedFeature.properties.slug)
            .map((n) => {
              const [x, y] = project(n.geometry.coordinates[0]!, n.geometry.coordinates[1]!);
              return { node: n, x, y };
            })
        : [];

    const stormSvg = stormOverlay
      ? {
          fullPathPoints: stormOverlay.fullPath
            .map(([lon, lat]) => {
              const [x, y] = project(lon, lat);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' '),
          traversedPathPoints: stormOverlay.traversedPath
            .map(([lon, lat]) => {
              const [x, y] = project(lon, lat);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' '),
          eyePx: project(stormOverlay.eyeCoordinates[0], stormOverlay.eyeCoordinates[1]),
          eyewallR: (stormOverlay.eyewallRadiusKm / 111.32) * scale,
          galeR: (stormOverlay.galeRadiusKm / 111.32) * scale,
        }
      : null;

    return {
      zonePaths,
      focusedMicroSectors,
      svgNodes,
      stormSvg,
      isZoomed: Boolean(selectedFeature || activeProvince !== 'All'),
    };
  }, [geojson, selectedSlug, activeProvince, showMicroGrid, showInfrastructure, infrastructure, scoreBySlug, activeUtility, horizonHours, stormOverlay]);

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[#0B0F14]"
      data-testid={!hasMapbox || webglFailed ? 'svg-map-fallback' : 'mapbox-container'}
    >
      {/* Top Province & Region Quick-Focus Bar */}
      <div
        className={`pointer-events-none absolute left-3 right-3 top-3 z-10 flex flex-wrap items-center gap-1.5 transition-[left] duration-200 sm:left-4 sm:right-40 sm:top-4 ${
          leftInset ? 'lg:left-[356px]' : ''
        }`}
      >
        <div className="glass-panel pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-lg p-1">
          {BICOL_REGION_OPTIONS.map((opt) => {
            const active = activeProvince === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`province-pill-${opt.id}`}
                onClick={() => flyToProvince(opt.id)}
                className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-white/[0.15] text-[#F8FAFC]'
                    : 'text-[#9AA7B8] hover:bg-white/[0.06] hover:text-[#F3F6FA]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
          {(selectedSlug || activeProvince !== 'All') && (
            <button
              type="button"
              onClick={() => flyToProvince('All')}
              title="Reset to full Bicol Region view"
              className="flex shrink-0 items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[11px] text-[#CBD5E1] hover:bg-white/[0.1]"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Utility Palette Legend & Detail Layer Toggles */}
      <div
        className={`glass-panel absolute bottom-10 left-3 z-10 w-[248px] rounded-xl p-3 text-xs transition-[left] duration-200 sm:left-4 sm:w-[268px] ${
          leftInset ? 'lg:left-[356px]' : ''
        }`}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: activePalette.accent }}
            />
            <span className="font-semibold text-[#F3F6FA]">{activePalette.label} Risk</span>
          </div>
          <span className="font-mono-tabular flex items-center gap-1 text-[10px] text-[#9AA7B8]">
            <Compass className="h-3 w-3" />
            {zoomTierLabel}
          </span>
        </div>

        <p className="mt-0.5 text-[10px] text-[#9AA7B8]">{activePalette.shortLabel}</p>

        {/* Smooth Multi-Stop Utility Gradient Bar */}
        <div className="mt-2">
          <div
            className="h-2 w-full rounded-full"
            style={{
              background: `linear-gradient(90deg, ${activePalette.stops
                .map((s) => `${s.color} ${s.score}%`)
                .join(', ')})`,
            }}
          />
          <div className="font-mono-tabular mt-1 flex justify-between text-[9px] text-[#637184]">
            <span>0 Low</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100 Crit</span>
          </div>
        </div>

        {/* Detail Layer Toggles */}
        <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.08] pt-2.5">
          <button
            type="button"
            data-testid="toggle-micro-grid"
            onClick={() => setShowMicroGrid((v) => !v)}
            className={`flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
              showMicroGrid
                ? 'border-sky-400/30 bg-sky-500/15 text-sky-200'
                : 'border-white/[0.08] bg-white/[0.02] text-[#9AA7B8]'
            }`}
          >
            <ZoomIn className="h-3 w-3" />
            <span>Micro-Grid</span>
          </button>
          <button
            type="button"
            data-testid="toggle-infra-assets"
            onClick={() => setShowInfrastructure((v) => !v)}
            className={`flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
              showInfrastructure
                ? 'border-amber-400/30 bg-amber-500/15 text-amber-200'
                : 'border-white/[0.08] bg-white/[0.02] text-[#9AA7B8]'
            }`}
          >
            <Layers className="h-3 w-3" />
            <span>Assets</span>
          </button>
        </div>

        {showInfrastructure && (
          <div className="mt-2 flex items-center justify-between text-[10px] text-[#9AA7B8]">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#FBBF24]" /> Power
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#22D3EE]" /> Water
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#C084FC]" /> Telco
            </span>
          </div>
        )}
      </div>

      {/* Mapbox Canvas OR Interactive SVG Fallback */}
      {!hasMapbox || webglFailed ? (
        <div className="relative flex h-full w-full items-center justify-center">
          <div
            className="pointer-events-none absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.22) 1px, transparent 0)',
              backgroundSize: '28px 28px',
            }}
          />
          {!geojson || !svgScene ? (
            <div className="text-sm text-[#9AA7B8]">Loading Bicol Region geospatial grid...</div>
          ) : (
            <svg
              viewBox="0 0 1000 720"
              className="h-full w-full max-h-[92vh] max-w-[1280px] select-none p-4 sm:p-8"
              role="img"
              aria-label="Bicol Region multi-utility storm risk map"
            >
              {svgScene.zonePaths.map((item) => {
                const z = scoreBySlug.get(item.slug);
                const score = scaleScoreForHorizon(z ? z.scores[activeUtility] : 0, horizonHours);
                const isSelected = item.slug === selectedSlug;
                const fill = getUtilityScoreColor(activeUtility, score);
                return (
                  <g
                    key={item.slug}
                    className="cursor-pointer"
                    onClick={() => onSelectZone(item.slug)}
                    onMouseEnter={() =>
                      z &&
                      setHoveredInfo({
                        title: item.name,
                        subtitle: `${z.province ?? 'Bicol'} · ${z.electricCoop ?? z.feederGroup}`,
                        score,
                        accent: activePalette.accent,
                      })
                    }
                    onMouseLeave={() => setHoveredInfo(null)}
                    data-testid={`zone-poly-${item.slug}`}
                  >
                    <path
                      d={item.d}
                      fill={fill}
                      fillOpacity={svgScene.isZoomed && isSelected ? 0.18 : isSelected ? 0.72 : 0.48}
                      stroke={isSelected ? '#F8FAFC' : 'rgba(255,255,255,0.2)'}
                      strokeWidth={isSelected ? 2.2 : 0.8}
                      style={{ transition: 'fill 260ms ease, fill-opacity 150ms ease' }}
                    />
                  </g>
                );
              })}

              {/* Clipped Intra-Area Micro-Sectors when zoomed into a province or zone */}
              {svgScene.focusedMicroSectors.map(({ sector, d }) => (
                <path
                  key={sector.properties.sectorId}
                  d={d}
                  fill={sector.properties.fillColor}
                  fillOpacity={0.76}
                  stroke="rgba(11,15,20,0.65)"
                  strokeWidth={0.9}
                  className="cursor-pointer"
                  onClick={() => onSelectZone(sector.properties.parentSlug)}
                  onMouseEnter={() =>
                    setHoveredInfo({
                      title: `${sector.properties.parentName} · ${sector.properties.sectorLabel}`,
                      subtitle: `P:${sector.properties.power} W:${sector.properties.water} I:${sector.properties.internet}`,
                      score: sector.properties.activeScore,
                      accent: activePalette.accent,
                    })
                  }
                  onMouseLeave={() => setHoveredInfo(null)}
                />
              ))}

              {/* Utility Infrastructure Nodes */}
              {svgScene.svgNodes.map(({ node, x, y }) => {
                const color =
                  node.properties.utility === 'power'
                    ? '#FBBF24'
                    : node.properties.utility === 'water'
                    ? '#22D3EE'
                    : '#C084FC';
                return (
                  <circle
                    key={node.properties.id}
                    cx={x}
                    cy={y}
                    r={svgScene.isZoomed ? 5.2 : 2.6}
                    fill={color}
                    stroke="#0B0F14"
                    strokeWidth={1.3}
                    className="cursor-pointer"
                    onClick={() => onSelectZone(node.properties.parentSlug)}
                  />
                );
              })}

              {/* Animated Storm Track, Wind Radii & Pulsing Eye (SVG Fallback) */}
              {svgScene.stormSvg && (
                <g data-testid="svg-storm-overlay" className="pointer-events-none">
                  <circle
                    cx={svgScene.stormSvg.eyePx[0]}
                    cy={svgScene.stormSvg.eyePx[1]}
                    r={svgScene.stormSvg.galeR}
                    fill="rgba(139, 92, 246, 0.11)"
                    stroke="rgba(167, 139, 250, 0.45)"
                    strokeWidth={1.2}
                    strokeDasharray="4 3"
                  />
                  <circle
                    cx={svgScene.stormSvg.eyePx[0]}
                    cy={svgScene.stormSvg.eyePx[1]}
                    r={svgScene.stormSvg.eyewallR}
                    fill="rgba(244, 63, 94, 0.22)"
                    stroke="rgba(251, 113, 133, 0.78)"
                    strokeWidth={1.6}
                  />
                  <polyline
                    points={svgScene.stormSvg.fullPathPoints}
                    fill="none"
                    stroke="rgba(226, 232, 240, 0.38)"
                    strokeWidth={1.8}
                    strokeDasharray="5 4"
                  />
                  <polyline
                    points={svgScene.stormSvg.traversedPathPoints}
                    fill="none"
                    stroke="#A855F7"
                    strokeWidth={2.8}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={svgScene.stormSvg.eyePx[0]}
                    cy={svgScene.stormSvg.eyePx[1]}
                    r={14}
                    fill="rgba(244, 63, 94, 0.25)"
                    stroke="#FB7185"
                    strokeWidth={1.5}
                  />
                  <circle
                    data-testid="svg-storm-eye"
                    cx={svgScene.stormSvg.eyePx[0]}
                    cy={svgScene.stormSvg.eyePx[1]}
                    r={5.5}
                    fill="#F8FAFC"
                    stroke="#F43F5E"
                    strokeWidth={2.5}
                  />
                </g>
              )}
            </svg>
          )}
        </div>
      ) : (
        <div ref={containerRef} className="h-full w-full" />
      )}

      {/* Floating Hover Tactical Tooltip */}
      {hoveredInfo && (
        <div className="glass-panel pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-lg px-3.5 py-2 text-xs shadow-xl">
          <div className="flex items-center gap-2">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: hoveredInfo.accent }}
            />
            <span className="font-semibold text-[#F3F6FA]">{hoveredInfo.title}</span>
            <span className="text-[#637184]">·</span>
            <span className="font-mono-tabular font-semibold text-[#F3F6FA]">
              {hoveredInfo.score}/100
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono-tabular text-[10px] text-[#9AA7B8]">
            <Eye className="h-2.5 w-2.5 text-[#637184]" />
            <span>{hoveredInfo.subtitle}</span>
          </div>
        </div>
      )}
    </div>
  );
}
