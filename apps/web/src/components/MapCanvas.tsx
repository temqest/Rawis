'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { UtilityType, ZoneRiskSnapshot } from '@usp/core';
import { getScoreColor, scaleScoreForHorizon, type ForecastHorizonHours } from '@/lib/theme';

export interface GeoFeature {
  type: 'Feature';
  id: string;
  properties: {
    slug: string;
    name: string;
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

interface MapCanvasProps {
  geojson: GeoFeatureCollection | null;
  zones: ZoneRiskSnapshot[];
  activeUtility: UtilityType;
  horizonHours?: ForecastHorizonHours;
  selectedSlug: string | null;
  onSelectZone: (slug: string) => void;
}

const NAGA_CENTER: [number, number] = [123.225, 13.635];

function projectGeoToSvg(geojson: GeoFeatureCollection) {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const f of geojson.features) {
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

  const width = 1000;
  const height = 720;
  const pad = 64;
  const lonSpan = maxLon - minLon || 0.1;
  const latSpan = maxLat - minLat || 0.1;
  const scale = Math.min((width - pad * 2) / lonSpan, (height - pad * 2) / latSpan);
  const offsetX = (width - lonSpan * scale) / 2;
  const offsetY = (height - latSpan * scale) / 2;

  const project = (lon: number, lat: number): [number, number] => [
    offsetX + (lon - minLon) * scale,
    height - (offsetY + (lat - minLat) * scale),
  ];

  return geojson.features.map((f) => {
    const d = f.geometry.coordinates
      .map((poly) =>
        poly
          .map((ring) =>
            ring
              .map((pt, idx) => {
                const [x, y] = project(pt[0] ?? 0, pt[1] ?? 0);
                return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ') + ' Z'
          )
          .join(' ')
      )
      .join(' ');
    const [cx, cy] = project(f.properties.centroid[0], f.properties.centroid[1]);
    return { slug: f.properties.slug, name: f.properties.name, d, cx, cy };
  });
}

export function MapCanvas({
  geojson,
  zones,
  activeUtility,
  horizonHours = 0,
  selectedSlug,
  onSelectZone,
}: MapCanvasProps) {
  const mapboxToken = process.env.NEXT_PUBLIC_MAPBOX_TOKEN?.trim() ?? '';
  const hasMapbox = mapboxToken.length > 10;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<import('mapbox-gl').Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [hoveredSlug, setHoveredSlug] = useState<string | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  const scoreBySlug = useMemo(() => {
    const map = new Map<string, ZoneRiskSnapshot>();
    for (const z of zones) map.set(z.slug, z);
    return map;
  }, [zones]);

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
          center: NAGA_CENTER,
          zoom: 12.1,
          pitch: 0,
          attributionControl: true,
          fadeDuration: reducedMotion ? 0 : 250,
        });

        map.addControl(
          new mapboxgl.NavigationControl({ showCompass: true, showZoom: true }),
          'bottom-right'
        );

        map.on('load', () => {
          if (disposed) return;

          const layers = map.getStyle().layers ?? [];
          const firstSymbolId = layers.find((l) => l.type === 'symbol')?.id;

          // Custom-tune dark-v11 basemap hierarchy: mute clutter, sharpen waterways & halos
          for (const layer of layers) {
            try {
              if (layer.id.includes('road') || layer.id.includes('tunnel') || layer.id.includes('bridge')) {
                if (layer.type === 'line') {
                  map.setPaintProperty(layer.id, 'line-opacity', 0.28);
                }
              } else if (layer.id.includes('landuse') || layer.id.includes('building')) {
                if (layer.type === 'fill') {
                  map.setPaintProperty(layer.id, 'fill-opacity', 0.22);
                }
              } else if (layer.id === 'water' || layer.id.includes('waterway')) {
                if (layer.type === 'fill') {
                  map.setPaintProperty(layer.id, 'fill-color', '#0D1B2A');
                } else if (layer.type === 'line') {
                  map.setPaintProperty(layer.id, 'line-color', '#16324F');
                  map.setPaintProperty(layer.id, 'line-opacity', 0.85);
                }
              } else if (layer.type === 'symbol') {
                map.setPaintProperty(layer.id, 'text-halo-color', '#0B0F14');
                map.setPaintProperty(layer.id, 'text-halo-width', 1.5);
                map.setPaintProperty(layer.id, 'text-halo-blur', 0.5);
              }
            } catch {
              // Ignore style layers that do not support a given paint property
            }
          }

          map.addSource('naga-zones', {
            type: 'geojson',
            data: geojson as unknown as import('mapbox-gl').GeoJSONSourceSpecification['data'],
            promoteId: 'slug',
          });

          map.addLayer(
            {
              id: 'zones-fill',
              type: 'fill',
              source: 'naga-zones',
              paint: {
                'fill-color': [
                  'interpolate',
                  ['linear'],
                  ['coalesce', ['feature-state', 'score'], 0],
                  0,
                  '#1E6B5C',
                  25,
                  '#B45309',
                  50,
                  '#C2410C',
                  75,
                  '#B91C1C',
                ],
                'fill-opacity': [
                  'case',
                  ['boolean', ['feature-state', 'selected'], false],
                  0.56,
                  ['boolean', ['feature-state', 'hover'], false],
                  0.5,
                  0.38,
                ],
                'fill-color-transition': { duration: reducedMotion ? 0 : 450 },
                'fill-opacity-transition': { duration: reducedMotion ? 0 : 200 },
              },
            },
            firstSymbolId
          );

          map.addLayer(
            {
              id: 'zones-outline',
              type: 'line',
              source: 'naga-zones',
              paint: {
                'line-color': [
                  'case',
                  ['boolean', ['feature-state', 'selected'], false],
                  '#F3F6FA',
                  ['boolean', ['feature-state', 'hover'], false],
                  '#CBD5E1',
                  'rgba(255,255,255,0.14)',
                ],
                'line-width': [
                  'case',
                  ['boolean', ['feature-state', 'selected'], false],
                  2,
                  ['boolean', ['feature-state', 'hover'], false],
                  1.6,
                  1,
                ],
              },
            },
            firstSymbolId
          );

          let currentHover: string | null = null;
          map.on('mousemove', 'zones-fill', (e) => {
            const slug = (e.features?.[0] as { properties?: { slug?: string } } | undefined)?.properties?.slug;
            if (!slug) return;
            map.getCanvas().style.cursor = 'pointer';
            if (currentHover && currentHover !== slug) {
              map.setFeatureState({ source: 'naga-zones', id: currentHover }, { hover: false });
            }
            currentHover = slug;
            map.setFeatureState({ source: 'naga-zones', id: slug }, { hover: true });
            setHoveredSlug(slug);
          });

          map.on('mouseleave', 'zones-fill', () => {
            map.getCanvas().style.cursor = '';
            if (currentHover) {
              map.setFeatureState({ source: 'naga-zones', id: currentHover }, { hover: false });
            }
            currentHover = null;
            setHoveredSlug(null);
          });

          map.on('click', 'zones-fill', (e) => {
            const slug = (e.features?.[0] as { properties?: { slug?: string } } | undefined)?.properties?.slug;
            if (slug) onSelectZone(slug);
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
    };
  }, [hasMapbox, mapboxToken, geojson, onSelectZone]);

  // Sync feature-state scores & selection without re-parsing GeoJSON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !geojson) return;

    for (const f of geojson.features) {
      const slug = f.properties.slug;
      const z = scoreBySlug.get(slug);
      const baseScore = z ? z.scores[activeUtility] : 0;
      const score = scaleScoreForHorizon(baseScore, horizonHours);
      map.setFeatureState(
        { source: 'naga-zones', id: slug },
        {
          score,
          selected: slug === selectedSlug,
        }
      );
    }

    if (selectedSlug) {
      const feature = geojson.features.find((f) => f.properties.slug === selectedSlug);
      if (feature) {
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        map.flyTo({
          center: feature.properties.centroid,
          zoom: Math.max(map.getZoom(), 12.8),
          pitch: 28,
          duration: reducedMotion ? 0 : 900,
          essential: true,
          padding: { right: 410, top: 72, bottom: 72, left: 360 },
        });
      }
    }
  }, [mapReady, geojson, scoreBySlug, activeUtility, horizonHours, selectedSlug]);

  const svgPaths = useMemo(() => (geojson ? projectGeoToSvg(geojson) : []), [geojson]);
  const hoveredZone = hoveredSlug ? scoreBySlug.get(hoveredSlug) : null;

  if (!hasMapbox || webglFailed) {
    return (
      <div
        className="relative h-full w-full bg-[#0B0F14] flex items-center justify-center overflow-hidden"
        data-testid="svg-map-fallback"
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.22) 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />
        {!geojson ? (
          <div className="text-sm text-[#9AA7B8]">Loading Naga City barangay geometry...</div>
        ) : (
          <svg
            viewBox="0 0 1000 720"
            className="h-full w-full max-h-[92vh] max-w-[1280px] select-none p-4 sm:p-10"
            role="img"
            aria-label="Naga City 27 barangays utility risk map"
          >
            {svgPaths.map((item) => {
              const z = scoreBySlug.get(item.slug);
              const score = z ? z.scores[activeUtility] : 0;
              const isSelected = item.slug === selectedSlug;
              const isHover = item.slug === hoveredSlug;
              const fill = getScoreColor(score);
              return (
                <g
                  key={item.slug}
                  className="cursor-pointer"
                  onClick={() => onSelectZone(item.slug)}
                  onMouseEnter={() => setHoveredSlug(item.slug)}
                  onMouseLeave={() => setHoveredSlug(null)}
                  data-testid={`zone-poly-${item.slug}`}
                >
                  <path
                    d={item.d}
                    fill={fill}
                    fillOpacity={isSelected ? 0.72 : isHover ? 0.6 : 0.42}
                    stroke={isSelected ? '#F3F6FA' : isHover ? '#CBD5E1' : 'rgba(255,255,255,0.22)'}
                    strokeWidth={isSelected ? 2.4 : isHover ? 1.8 : 1}
                    style={{ transition: 'fill 260ms ease, fill-opacity 150ms ease' }}
                  />
                </g>
              );
            })}
            {svgPaths.map((item) => {
              const isSelected = item.slug === selectedSlug;
              return (
                <text
                  key={`label-${item.slug}`}
                  x={item.cx}
                  y={item.cy}
                  textAnchor="middle"
                  className="pointer-events-none fill-[#E2E8F0] text-[9px] font-medium opacity-75"
                  style={{ fontWeight: isSelected ? 700 : 500 }}
                >
                  {item.name}
                </text>
              );
            })}
          </svg>
        )}

        <div className="glass-panel pointer-events-none absolute bottom-4 right-4 hidden rounded-lg px-3 py-1.5 text-[11px] text-[#9AA7B8] sm:block">
          SVG Geospatial Mode · Add <span className="font-mono-tabular text-[#F3F6FA]">NEXT_PUBLIC_MAPBOX_TOKEN</span> for Mapbox GL tiles
        </div>

        {hoveredZone && (
          <div className="glass-panel pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 rounded-lg px-3 py-1.5 text-xs shadow-lg">
            <span className="font-semibold text-[#F3F6FA]">{hoveredZone.name}</span>
            <span className="mx-2 text-[#637184]">·</span>
            <span className="font-mono-tabular text-[#F3F6FA]">
              {hoveredZone.scores[activeUtility]}/100
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full" data-testid="mapbox-container">
      <div ref={containerRef} className="h-full w-full" />
      {hoveredZone && (
        <div className="glass-panel pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 rounded-lg px-3 py-1.5 text-xs">
          <span className="font-semibold text-[#F3F6FA]">{hoveredZone.name}</span>
          <span className="mx-2 text-[#637184]">·</span>
          <span className="font-mono-tabular text-[#F3F6FA]">
            {hoveredZone.scores[activeUtility]}/100
          </span>
        </div>
      )}
    </div>
  );
}
