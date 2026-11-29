'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { GeoFeatureCollection } from '@/lib/microGrid';

export interface HeroProvinceInfo {
  province: string;
  zoneCount: number;
  coops: string;
}

interface BicolHeroStageProps {
  provincesGeoJson: GeoFeatureCollection;
  provinceSummaries: HeroProvinceInfo[];
  totalZones: number;
  totalProvinces: number;
  isAuthenticated: boolean;
}

const PROVINCE_HUBS: Array<{ name: string; lon: number; lat: number; label: string }> = [
  { name: 'Camarines Sur', lon: 123.1948, lat: 13.6218, label: 'NAGA CITY' },
  { name: 'Albay', lon: 123.7438, lat: 13.1391, label: 'LEGAZPI' },
  { name: 'Camarines Norte', lon: 122.955, lat: 14.1122, label: 'DAET' },
  { name: 'Sorsogon', lon: 124.0058, lat: 12.9742, label: 'SORSOGON' },
  { name: 'Catanduanes', lon: 124.2345, lat: 13.5844, label: 'VIRAC' },
  { name: 'Masbate', lon: 123.6249, lat: 12.3712, label: 'MASBATE' },
];

function projectRing(
  ring: number[][],
  minLon: number,
  maxLon: number,
  minLat: number,
  maxLat: number,
  width: number,
  height: number,
  pad: number
): string {
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const lonSpan = maxLon - minLon || 1;
  const latSpan = maxLat - minLat || 1;
  const scale = Math.min(innerW / lonSpan, innerH / latSpan);
  const offsetX = pad + (innerW - lonSpan * scale) / 2;
  const offsetY = pad + (innerH - latSpan * scale) / 2;

  const step = ring.length > 160 ? Math.ceil(ring.length / 85) : 1;
  const pts: string[] = [];

  for (let i = 0; i < ring.length; i += step) {
    const pt = ring[i];
    if (!pt || pt.length < 2) continue;
    const x = offsetX + (pt[0]! - minLon) * scale;
    const y = offsetY + (maxLat - pt[1]!) * scale;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }

  if (pts.length < 3) return '';
  return `M${pts.join('L')}Z`;
}

function extractRings(geom: { type: string; coordinates: unknown }): number[][][] {
  if (geom.type === 'Polygon') {
    return geom.coordinates as number[][][];
  }
  if (geom.type === 'MultiPolygon') {
    const rings: number[][][] = [];
    for (const poly of geom.coordinates as number[][][][]) {
      for (const ring of poly) {
        rings.push(ring);
      }
    }
    return rings;
  }
  return [];
}

export function BicolHeroStage({
  provincesGeoJson,
  provinceSummaries,
  totalZones,
  totalProvinces,
  isAuthenticated,
}: BicolHeroStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredProvince, setHoveredProvince] = useState<string>('Camarines Sur');
  const [tilt, setTilt] = useState<{ rx: number; rz: number }>({ rx: 38, rz: -12 });

  const summaryMap = useMemo(() => {
    const map = new Map<string, HeroProvinceInfo>();
    for (const item of provinceSummaries) {
      map.set(item.province, item);
    }
    return map;
  }, [provinceSummaries]);

  const mapData = useMemo(() => {
    const width = 540;
    const height = 500;
    const pad = 28;

    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;

    for (const feature of provincesGeoJson.features) {
      const geom = feature.geometry;
      if (!geom) continue;
      for (const ring of extractRings(geom)) {
        for (const pt of ring) {
          if (!pt || pt.length < 2) continue;
          if (pt[0]! < minLon) minLon = pt[0]!;
          if (pt[0]! > maxLon) maxLon = pt[0]!;
          if (pt[1]! < minLat) minLat = pt[1]!;
          if (pt[1]! > maxLat) maxLat = pt[1]!;
        }
      }
    }

    if (!Number.isFinite(minLon)) return null;

    const provinces: Array<{ id: string; name: string; d: string }> = [];
    for (let idx = 0; idx < provincesGeoJson.features.length; idx++) {
      const feature = provincesGeoJson.features[idx]!;
      const geom = feature.geometry;
      if (!geom) continue;
      const props = feature.properties as Record<string, unknown>;
      const name = String(props?.adm2_en ?? props?.name ?? `Province ${idx + 1}`);
      const segments: string[] = [];

      for (const ring of extractRings(geom)) {
        const d = projectRing(ring, minLon, maxLon, minLat, maxLat, width, height, pad);
        if (d) segments.push(d);
      }

      if (segments.length > 0) {
        provinces.push({ id: `${name}-${idx}`, name, d: segments.join(' ') });
      }
    }

    const innerW = width - pad * 2;
    const innerH = height - pad * 2;
    const scale = Math.min(innerW / (maxLon - minLon || 1), innerH / (maxLat - minLat || 1));
    const offsetX = pad + (innerW - (maxLon - minLon) * scale) / 2;
    const offsetY = pad + (innerH - (maxLat - minLat) * scale) / 2;

    const projectPoint = (lon: number, lat: number) => ({
      x: offsetX + (lon - minLon) * scale,
      y: offsetY + (maxLat - lat) * scale,
    });

    const hubs = PROVINCE_HUBS.map((h) => ({
      ...h,
      ...projectPoint(h.lon, h.lat),
    }));

    return { width, height, provinces, hubs };
  }, [provincesGeoJson]);

  // Kinetic meteorological wind-streamline & radar pulse canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let animId = 0;
    let width = 0;
    let height = 0;

    interface WindParticle {
      x: number;
      y: number;
      len: number;
      speedMul: number;
      alpha: number;
    }

    let particles: WindParticle[] = [];

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      particles = Array.from({ length: 54 }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        len: 16 + Math.random() * 26,
        speedMul: 0.65 + Math.random() * 0.7,
        alpha: 0.08 + Math.random() * 0.14,
      }));
    };

    resize();
    window.addEventListener('resize', resize);

    let sweepAngle = 0;
    let pulseRadius = 0;

    const drawFrame = () => {
      ctx.clearRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
      ctx.lineWidth = 1;
      const gridStep = 64;
      for (let gx = 0; gx < width; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 0; gy < height; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      const cx = width >= 1024 ? width * 0.72 : width * 0.5;
      const cy = height * 0.5;
      const maxR = Math.min(width, height) * 0.42;

      ctx.strokeStyle = 'rgba(245, 158, 11, 0.08)';
      for (const frac of [0.35, 0.68, 1]) {
        ctx.beginPath();
        ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (!reducedMotion) {
        pulseRadius = (pulseRadius + 0.45) % maxR;
        const pulseAlpha = Math.max(0, 0.2 * (1 - pulseRadius / maxR));
        ctx.strokeStyle = `rgba(245, 158, 11, ${pulseAlpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, pulseRadius, 0, Math.PI * 2);
        ctx.stroke();

        sweepAngle = (sweepAngle + 0.006) % (Math.PI * 2);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(sweepAngle) * maxR, cy + Math.sin(sweepAngle) * maxR);
        ctx.stroke();
      }

      const vxBase = -1.1;
      const vyBase = 0.34;
      for (const p of particles) {
        if (!reducedMotion) {
          p.x += vxBase * p.speedMul;
          p.y += vyBase * p.speedMul;

          if (p.x < -40) p.x = width + 40;
          if (p.y > height + 40) p.y = -40;
        }

        ctx.strokeStyle = `rgba(245, 158, 11, ${p.alpha})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + p.len, p.y - p.len * 0.31);
        ctx.stroke();
      }

      if (!reducedMotion) {
        animId = window.requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();

    return () => {
      window.removeEventListener('resize', resize);
      if (animId) window.cancelAnimationFrame(animId);
    };
  }, []);

  const activeInfo = summaryMap.get(hoveredProvince);
  const nagaHub = mapData?.hubs[0];

  return (
    <section className="relative overflow-hidden border-b border-[#222A35] bg-[#0B0F14]">
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      <div className="relative z-10 mx-auto grid max-w-6xl gap-10 px-6 py-14 sm:px-8 lg:min-h-[calc(100dvh-57px)] lg:grid-cols-12 lg:items-center lg:gap-8 lg:py-16">
        {/* Left Column: Editorial Story & Primary Action */}
        <div className="lg:col-span-6">
          <div className="font-mono-tabular text-[11px] uppercase tracking-[0.16em] text-[#F59E0B]">
            Region V · Bicol Only · In Development
          </div>

          <h1
            className="font-display mt-4 font-bold leading-[1.04] tracking-tight text-[#F3F6FA]"
            style={{ fontSize: 'clamp(2.5rem, 5.2vw, 4.4rem)' }}
          >
            Storm outage cascades, mapped before landfall.
          </h1>

          <p className="mt-6 max-w-xl text-base leading-relaxed text-[#CBD5E1] sm:text-lg">
            When a typhoon crosses the Bicol peninsula, utilities fail in sequence.
            Rawi models how wind and rain hit electric feeders first, then cascade
            into water pumping stations and telecom backup across{' '}
            <span className="text-[#F3F6FA]">
              {totalZones} zones in {totalProvinces} provinces
            </span>
            .
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Link
              href={isAuthenticated ? '/dashboard' : '/login'}
              data-testid="hero-auth-cta"
              className="inline-flex h-11 items-center gap-2 bg-[#F59E0B] px-6 text-sm font-semibold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]"
            >
              <span>{isAuthenticated ? 'Open Command Map' : 'Operator Sign In'}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>

            <a
              href="#story"
              className="inline-flex h-11 items-center border border-[#2A3442] bg-[#11161D]/80 px-5 text-sm font-medium text-[#CBD5E1] transition-colors hover:border-[#475569] hover:text-[#F3F6FA]"
            >
              How it works
            </a>
          </div>

          <p className="mt-4 font-mono-tabular text-[11px] text-[#6E7C8E]">
            Invite-only operator access · No public sign-up
          </p>
        </div>

        {/* Right Column: 3D Tilted Bicol Topographic Relief & Box-Grid Map */}
        <div className="lg:col-span-6">
          {mapData && (
            <div
              className="relative mx-auto max-w-[540px]"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = (e.clientX - rect.left) / rect.width - 0.5;
                const ny = (e.clientY - rect.top) / rect.height - 0.5;
                setTilt({
                  rx: 38 - ny * 8,
                  rz: -12 + nx * 10,
                });
              }}
              onMouseLeave={() => setTilt({ rx: 38, rz: -12 })}
            >
              {/* 3D Perspective Stage */}
              <div
                className="transition-transform duration-300 ease-out"
                style={{
                  transform: `perspective(1100px) rotateX(${tilt.rx}deg) rotateZ(${tilt.rz}deg)`,
                  transformStyle: 'preserve-3d',
                }}
              >
                <svg
                  viewBox={`0 0 ${mapData.width} ${mapData.height}`}
                  className="h-auto w-full overflow-visible"
                  role="img"
                  aria-label="3D topographic relief map of the Bicol Region"
                >
                  <defs>
                    {/* Crisp square box-grid pattern for Bicol landmass */}
                    <pattern
                      id="bicol-box-grid"
                      width="8"
                      height="8"
                      patternUnits="userSpaceOnUse"
                    >
                      <rect x="1" y="1" width="4" height="4" fill="#1F2937" />
                    </pattern>
                    <pattern
                      id="bicol-box-grid-active"
                      width="8"
                      height="8"
                      patternUnits="userSpaceOnUse"
                    >
                      <rect x="1" y="1" width="4.5" height="4.5" fill="#F59E0B" fillOpacity="0.45" />
                    </pattern>
                  </defs>

                  {/* Extruded Depth Layer 3 (deepest base shadow) */}
                  <g transform="translate(0, 22)" opacity="0.35">
                    {mapData.provinces.map((p) => (
                      <path
                        key={`depth3-${p.id}`}
                        d={p.d}
                        fill="#05070A"
                        stroke="#1E293B"
                        strokeWidth="1"
                        fillRule="evenodd"
                      />
                    ))}
                  </g>

                  {/* Extruded Depth Layer 2 */}
                  <g transform="translate(0, 14)" opacity="0.6">
                    {mapData.provinces.map((p) => (
                      <path
                        key={`depth2-${p.id}`}
                        d={p.d}
                        fill="#0D1219"
                        stroke="#253041"
                        strokeWidth="1"
                        fillRule="evenodd"
                      />
                    ))}
                  </g>

                  {/* Extruded Depth Layer 1 */}
                  <g transform="translate(0, 7)" opacity="0.85">
                    {mapData.provinces.map((p) => (
                      <path
                        key={`depth1-${p.id}`}
                        d={p.d}
                        fill="#111822"
                        stroke="#2D3A4F"
                        strokeWidth="1"
                        fillRule="evenodd"
                      />
                    ))}
                  </g>

                  {/* Top Surface: Box-Grid Textured Interactive Provinces */}
                  <g>
                    {mapData.provinces.map((p) => {
                      const active = hoveredProvince === p.name;
                      return (
                        <g
                          key={p.id}
                          transform={active ? 'translate(0, -5)' : 'translate(0, 0)'}
                          className="cursor-pointer transition-transform duration-200"
                          onMouseEnter={() => setHoveredProvince(p.name)}
                          onClick={() => setHoveredProvince(p.name)}
                        >
                          <path
                            d={p.d}
                            fill="#141C26"
                            stroke={active ? '#F59E0B' : '#3B495E'}
                            strokeWidth={active ? 1.8 : 1.1}
                            fillRule="evenodd"
                          />
                          <path
                            d={p.d}
                            fill={active ? 'url(#bicol-box-grid-active)' : 'url(#bicol-box-grid)'}
                            fillRule="evenodd"
                            pointerEvents="none"
                          />
                          <title>{p.name}</title>
                        </g>
                      );
                    })}
                  </g>

                  {/* Inter-Provincial Feeder / Cascade Link Vectors */}
                  {nagaHub && (
                    <g pointerEvents="none">
                      {mapData.hubs.slice(1).map((hub) => (
                        <line
                          key={`link-${hub.name}`}
                          x1={nagaHub.x}
                          y1={nagaHub.y}
                          x2={hub.x}
                          y2={hub.y}
                          stroke={hoveredProvince === hub.name ? '#F59E0B' : '#475569'}
                          strokeWidth={hoveredProvince === hub.name ? 1.4 : 0.9}
                          strokeDasharray="4 4"
                          opacity={hoveredProvince === hub.name ? 0.9 : 0.45}
                        />
                      ))}
                    </g>
                  )}

                  {/* Vertical 3D Beacon Pins rising out of the tilted map plane */}
                  <g pointerEvents="none">
                    {mapData.hubs.map((hub) => {
                      const isActive = hoveredProvince === hub.name;
                      const pinHeight = hub.name === 'Camarines Sur' ? 38 : isActive ? 32 : 20;
                      return (
                        <g key={`pin-${hub.name}`}>
                          {/* Ground anchor square */}
                          <rect
                            x={hub.x - 3}
                            y={hub.y - 3}
                            width="6"
                            height="6"
                            fill={isActive ? '#F59E0B' : '#64748B'}
                          />
                          {/* Vertical stem */}
                          <line
                            x1={hub.x}
                            y1={hub.y}
                            x2={hub.x}
                            y2={hub.y - pinHeight}
                            stroke={isActive ? '#F59E0B' : '#94A3B8'}
                            strokeWidth={isActive ? 1.6 : 1}
                          />
                          {/* Beacon top square */}
                          <rect
                            x={hub.x - 3.5}
                            y={hub.y - pinHeight - 3.5}
                            width="7"
                            height="7"
                            fill={isActive ? '#F59E0B' : '#0B0F14'}
                            stroke={isActive ? '#FDE68A' : '#94A3B8'}
                            strokeWidth="1.2"
                          />
                          {(isActive || hub.name === 'Camarines Sur') && (
                            <text
                              x={hub.x + 10}
                              y={hub.y - pinHeight + 3}
                              fill={isActive ? '#F3F6FA' : '#9AA7B8'}
                              fontSize="10"
                              fontFamily="var(--font-mono), monospace"
                              letterSpacing="0.08em"
                            >
                              {hub.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                </svg>
              </div>

              {/* Fixed-Height Cartographic Callout Box (prevents layout jitter on hover) */}
              <div className="mt-4 grid h-[68px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 overflow-hidden border border-[#222A35] bg-[#11161D]/90 px-4 backdrop-blur-md">
                <div className="min-w-0">
                  <div className="truncate font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#F59E0B]">
                    Province Focus · Click or Hover Map
                  </div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-[#F3F6FA]">
                    {hoveredProvince}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-5 font-mono-tabular text-xs">
                  <div className="whitespace-nowrap">
                    <span className="text-[#6E7C8E]">ZONES </span>
                    <span className="inline-block w-[2.5ch] text-right text-[#F3F6FA]">
                      {activeInfo?.zoneCount ?? 0}
                    </span>
                  </div>
                  <div className="hidden w-[180px] truncate text-right text-[#9AA7B8] sm:block">
                    {activeInfo?.coops ?? 'Regional Baseline'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
