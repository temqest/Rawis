'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Download,
  Droplets,
  Layers,
  LayoutDashboard,
  ListFilter,
  LogOut,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  Table as TableIcon,
  Wifi,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import type { LatestRiskResponse, SeverityTier, UtilityType, ZoneProfile } from '@usp/core';
import {
  FORECAST_HORIZONS,
  getTierForScore,
  getUtilityScoreColor,
  scaleScoreForHorizon,
  SCENARIO_OPTIONS,
  TIER_COLORS,
  UTILITY_LABELS,
  UTILITY_PALETTES,
  type ForecastHorizonHours,
} from '@/lib/theme';
import { MapCanvas, type GeoFeatureCollection, type StormOverlayData } from '@/components/MapCanvas';
import { InspectorDrawer } from '@/components/InspectorDrawer';
import { DispatchView } from '@/components/DispatchView';
import { buildSitrepCsv, buildSitrepMarkdown, triggerFileDownload } from '@/lib/sitrepExport';
import { SimulationPlayer } from '@/components/SimulationPlayer';
import { StormSimulatorView } from '@/components/StormSimulatorView';
import { useStormSimulation } from '@/hooks/useStormSimulation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface CommandDashboardProps {
  initialRun: LatestRiskResponse;
  initialGeoJson: GeoFeatureCollection;
  provincesGeoJson?: GeoFeatureCollection;
  zoneProfiles?: ZoneProfile[];
}

type ActiveView = 'table' | 'map' | 'dispatch' | 'simulator';
type TierFilter = 'all' | SeverityTier;

const UTILITIES: UtilityType[] = ['composite', 'power', 'water', 'internet'];
const PROVINCE_FILTERS = [
  'All',
  'Camarines Norte',
  'Camarines Sur',
  'Naga City',
  'Albay',
  'Sorsogon',
  'Catanduanes',
  'Masbate',
] as const;

export function CommandDashboard({
  initialRun,
  initialGeoJson,
  provincesGeoJson,
  zoneProfiles = [],
}: CommandDashboardProps) {
  const router = useRouter();
  const [rawRun, setRun] = useState<LatestRiskResponse>(initialRun);
  const simulation = useStormSimulation(zoneProfiles);

  const run = useMemo<LatestRiskResponse>(() => {
    if (simulation.enabled && simulation.frame) {
      const { eye, preset, zones } = simulation.frame;
      return {
        ...rawRun,
        mode: 'scenario',
        scenarioSlug: preset.id,
        stale: false,
        upstreamAgeMinutes: 0,
        weatherSummary: {
          windSpeedKmh: eye.maxWindKmh,
          windGustKmh: eye.maxGustKmh,
          rain3hMm: eye.rain3hMm,
          rain24hMm: eye.rain24hMm,
          wmoCode: eye.wmoCode,
          sustainedOutageHours: Math.max(0, eye.hourOffset),
          completeness: 1,
        },
        zones,
      };
    }
    return rawRun;
  }, [rawRun, simulation.enabled, simulation.frame]);

  const stormOverlay = useMemo<StormOverlayData | null>(() => {
    if (!simulation.enabled || !simulation.frame) return null;
    const { eye, fullPath, traversedPath } = simulation.frame;
    return {
      eyeCoordinates: eye.eyeCoordinates,
      eyewallRadiusKm: eye.eyewallRadiusKm,
      galeRadiusKm: eye.galeRadiusKm,
      maxGustKmh: eye.maxGustKmh,
      fullPath,
      traversedPath,
    };
  }, [simulation.enabled, simulation.frame]);
  const [geojson] = useState<GeoFeatureCollection>(initialGeoJson);
  const [activeView, setActiveView] = useState<ActiveView>('map');
  const [activeUtility, setActiveUtility] = useState<UtilityType>('composite');
  const [horizonHours, setHorizonHours] = useState<ForecastHorizonHours>(0);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [activeProvince, setActiveProvince] = useState<string>('All');
  const [zoomFocusNonce, setZoomFocusNonce] = useState(0);
  const [showHotspotsRail, setShowHotspotsRail] = useState(false);

  const [modeValue, setModeValue] = useState<string>(
    initialRun.mode === 'scenario' && initialRun.scenarioSlug ? initialRun.scenarioSlug : 'live'
  );
  const [loadingMode, setLoadingMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isSimulatorFullscreen, setIsSimulatorFullscreen] = useState(false);
  const dashboardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        setIsSimulatorFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (activeView !== 'simulator' && isSimulatorFullscreen) {
      setIsSimulatorFullscreen(false);
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }, [activeView, isSimulatorFullscreen]);

  const toggleSimulatorFullscreen = useCallback(() => {
    setIsSimulatorFullscreen((prev) => {
      const next = !prev;
      if (next) {
        dashboardRef.current?.requestFullscreen?.().catch(() => {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [page, setPage] = useState(1);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [criticalOnly, setCriticalOnly] = useState(false);

  const PAGE_SIZE = 12;

  useEffect(() => {
    setPage(1);
  }, [searchQuery, tierFilter, criticalOnly, activeUtility, activeProvince]);

  const handleModeChange = useCallback(async (nextMode: string) => {
    simulation.stopSimulation();
    setModeValue(nextMode);
    setLoadingMode(true);
    try {
      const url =
        nextMode === 'live'
          ? '/api/risk/latest'
          : `/api/risk/latest?scenario=${encodeURIComponent(nextMode)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = (await res.json()) as LatestRiskResponse;
        setRun(data);
      }
    } finally {
      setLoadingMode(false);
    }
  }, [simulation]);

  useEffect(() => {
    if (modeValue !== 'live' || !autoRefresh) return;
    const id = setInterval(() => {
      fetch('/api/risk/latest')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: LatestRiskResponse | null) => {
          if (data) setRun(data);
        })
        .catch(() => {});
    }, 60_000);
    return () => clearInterval(id);
  }, [modeValue, autoRefresh]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === '1') setActiveUtility('composite');
      else if (e.key === '2') setActiveUtility('power');
      else if (e.key === '3') setActiveUtility('water');
      else if (e.key === '4') setActiveUtility('internet');
      else if (e.key === 'Escape') {
        if (selectedSlug) setSelectedSlug(null);
        else if (isSimulatorFullscreen) {
          setIsSimulatorFullscreen(false);
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSimulatorFullscreen, selectedSlug]);

  const selectedZone = useMemo(
    () => run.zones.find((z) => z.slug === selectedSlug) ?? null,
    [run.zones, selectedSlug]
  );

  const selectedFeature = useMemo(
    () => (selectedSlug ? geojson.features.find((f) => f.properties.slug === selectedSlug) ?? null : null),
    [geojson.features, selectedSlug]
  );

  const selectedZoneProfile = useMemo(
    () => (selectedSlug ? zoneProfiles.find((zp) => zp.slug === selectedSlug) ?? null : null),
    [zoneProfiles, selectedSlug]
  );

  const projectedZones = useMemo(() => {
    return run.zones.map((z) => {
      const composite = scaleScoreForHorizon(z.scores.composite, horizonHours);
      const power = scaleScoreForHorizon(z.scores.power, horizonHours);
      const water = scaleScoreForHorizon(z.scores.water, horizonHours);
      const internet = scaleScoreForHorizon(z.scores.internet, horizonHours);
      const activeScore = scaleScoreForHorizon(z.scores[activeUtility], horizonHours);
      const activeTier = getTierForScore(activeScore);
      return {
        ...z,
        projected: { composite, power, water, internet, activeScore, activeTier },
      };
    });
  }, [run.zones, activeUtility, horizonHours]);

  const filteredZones = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projectedZones
      .filter((z) => {
        if (activeProvince === 'Naga City') {
          if (z.municipality !== 'Naga City') return false;
        } else if (activeProvince !== 'All') {
          if (z.province !== activeProvince) return false;
        }
        if (criticalOnly && z.projected.activeTier !== 'high' && z.projected.activeTier !== 'critical') {
          return false;
        }
        if (tierFilter !== 'all' && z.projected.activeTier !== tierFilter) {
          return false;
        }
        if (q) {
          return (
            z.name.toLowerCase().includes(q) ||
            (z.province ?? '').toLowerCase().includes(q) ||
            (z.electricCoop ?? '').toLowerCase().includes(q) ||
            z.feederGroup.toLowerCase().includes(q) ||
            z.slug.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.projected.activeScore - a.projected.activeScore);
  }, [projectedZones, activeProvince, searchQuery, tierFilter, criticalOnly]);

  const handleExportSitrep = useCallback(
    (format: 'csv' | 'md') => {
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const scope = activeProvince === 'All' ? 'bicol' : activeProvince.toLowerCase().replace(/\s+/g, '-');
      const modeLabel =
        run.mode === 'scenario' ? `Scenario: ${run.scenarioSlug ?? 'preset'}` : 'Live Operational Feed';
      if (format === 'csv') {
        const csv = buildSitrepCsv({ zones: filteredZones, horizonHours });
        triggerFileDownload(`sitrep-${scope}-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
      } else {
        const md = buildSitrepMarkdown({
          zones: filteredZones,
          title: `Utility Storm Risk SitRep — ${activeProvince === 'All' ? 'Region V (Bicol)' : activeProvince}`,
          subtitle: `${modeLabel} · ${filteredZones.length} filtered zones`,
          horizonHours,
          activeUtility,
          weatherSummary: run.weatherSummary,
          disclaimer: run.disclaimer,
        });
        triggerFileDownload(`sitrep-${scope}-${stamp}.md`, md, 'text/markdown;charset=utf-8');
      }
    },
    [activeProvince, activeUtility, filteredZones, horizonHours, run.disclaimer, run.mode, run.scenarioSlug, run.weatherSummary]
  );

  const totalPages = Math.max(1, Math.ceil(filteredZones.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedZones = useMemo(
    () => filteredZones.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredZones, safePage]
  );

  const topHotspots = useMemo(() => filteredZones.slice(0, 8), [filteredZones]);

  const highOrCriticalCount = useMemo(
    () =>
      projectedZones.filter(
        (z) => z.projected.activeTier === 'high' || z.projected.activeTier === 'critical'
      ).length,
    [projectedZones]
  );

  const handleZoomToDetail = useCallback((slug: string) => {
    setSelectedSlug(slug);
    setActiveView('map');
    setZoomFocusNonce((n) => n + 1);
  }, []);

  const isSimulation = run.mode === 'scenario';
  const hideOuterChrome = isSimulatorFullscreen && activeView === 'simulator';

  return (
    <div
      ref={dashboardRef}
      className="flex h-dvh w-screen overflow-hidden bg-[#0B0F14] text-[#F3F6FA]"
    >
      {/* Left Operational Sidebar (drawer overlay on mobile, static rail on md+) */}
      {!hideOuterChrome && sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      {!hideOuterChrome && (
        <aside
        aria-label="Operations navigation"
        className={`cockpit-transition fixed inset-y-0 left-0 z-40 flex shrink-0 flex-col border-r border-white/[0.08] bg-[#0E1319] md:static ${
          sidebarOpen ? 'w-[258px] translate-x-0' : 'w-0 -translate-x-full overflow-hidden border-r-0 md:translate-x-0'
        }`}
      >
        {/* Rawi Brand Header */}
        <div className="flex h-14 items-center border-b border-white/[0.08] px-4">
          <h1 className="text-base font-bold tracking-tight text-[#F3F6FA]">Rawi</h1>
        </div>

        {/* Sidebar Navigation */}
        <ScrollArea className="flex-1 px-3 py-4">
          <div className="space-y-5">
            <div>
              <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                Operations
              </p>
              <div className="space-y-1">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setActiveView('map')}
                  className={`w-full justify-start gap-2.5 text-xs font-medium ${
                    activeView === 'map'
                      ? 'border border-amber-500/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100'
                      : 'text-[#9AA7B8] hover:bg-white/[0.05] hover:text-[#F3F6FA]'
                  }`}
                >
                  <MapIcon className="h-4 w-4 shrink-0" />
                  <span>Bicol Field Map</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setActiveView('table')}
                  className={`w-full justify-start gap-2.5 text-xs font-medium ${
                    activeView === 'table'
                      ? 'border border-amber-500/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100'
                      : 'text-[#9AA7B8] hover:bg-white/[0.05] hover:text-[#F3F6FA]'
                  }`}
                >
                  <LayoutDashboard className="h-4 w-4 shrink-0" />
                  <span>Risk Dashboard</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="nav-dispatch-view"
                  onClick={() => setActiveView('dispatch')}
                  className={`w-full justify-start gap-2.5 text-xs font-medium ${
                    activeView === 'dispatch'
                      ? 'border border-amber-500/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100'
                      : 'text-[#9AA7B8] hover:bg-white/[0.05] hover:text-[#F3F6FA]'
                  }`}
                >
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>Crew Dispatch</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  data-testid="nav-storm-simulator"
                  onClick={() => {
                    if (!simulation.enabled) simulation.startSimulation();
                    setActiveView('simulator');
                  }}
                  className={`w-full justify-start gap-2.5 text-xs font-medium ${
                    activeView === 'simulator'
                      ? 'border border-violet-500/40 bg-violet-500/15 text-violet-200 hover:bg-violet-500/20 hover:text-violet-100'
                      : 'text-[#9AA7B8] hover:bg-white/[0.05] hover:text-[#F3F6FA]'
                  }`}
                >
                  <Activity className="h-4 w-4 shrink-0 text-violet-400" />
                  <span>Storm Simulator</span>
                </Button>
              </div>
            </div>

            <Separator className="bg-white/[0.06]" />

            <div>
              <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                Utility Layers
              </p>
              <div className="space-y-1">
                {UTILITIES.map((u, idx) => {
                  const active = activeUtility === u;
                  const palette = UTILITY_PALETTES[u];
                  const Icon =
                    u === 'power' ? Zap : u === 'water' ? Droplets : u === 'internet' ? Wifi : Layers;
                  return (
                    <Button
                      key={u}
                      type="button"
                      variant="ghost"
                      data-testid={`utility-tab-${u}`}
                      aria-pressed={active}
                      onClick={() => setActiveUtility(u)}
                      className={`w-full justify-between px-2.5 text-xs font-medium ${
                        active
                          ? 'bg-white/[0.1] text-[#F3F6FA] hover:bg-white/[0.12]'
                          : 'text-[#9AA7B8] hover:bg-white/[0.04] hover:text-[#F3F6FA]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: palette.accent }} />
                        <span>{UTILITY_LABELS[u]}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: palette.accent }}
                        />
                        <span className="font-mono-tabular text-[10px] text-[#637184]">{idx + 1}</span>
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>

            <Separator className="bg-white/[0.06]" />

            <div>
              <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                Province Scope
              </p>
              <div className="px-1">
                <select
                  aria-label="Filter by Bicol province"
                  data-testid="province-select"
                  value={activeProvince}
                  onChange={(e) => setActiveProvince(e.target.value)}
                  className="h-8 w-full rounded-md border border-white/[0.08] bg-[#0B0F14] px-2.5 text-xs text-[#F3F6FA] outline-none focus:border-amber-500"
                >
                  {PROVINCE_FILTERS.map((prov) => (
                    <option key={prov} value={prov}>
                      {prov === 'All' ? 'All 6 Bicol Provinces (140)' : prov}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <Separator className="bg-white/[0.06]" />

            <div>
              <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                Telemetry Controls
              </p>
              <div className="space-y-3 px-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#CBD5E1]">High/Critical Only</span>
                  <Switch checked={criticalOnly} onCheckedChange={setCriticalOnly} />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[#CBD5E1]">Auto-Refresh (60s)</span>
                  <Switch checked={autoRefresh} onCheckedChange={setAutoRefresh} />
                </div>
              </div>
            </div>
          </div>
        </ScrollArea>

        {/* Bottom Feed Status */}
        <div className="border-t border-white/[0.08] p-3">
          <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.08] bg-[#11161D] px-3 py-2.5">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                isSimulation
                  ? 'bg-violet-400'
                  : run.stale
                  ? 'bg-amber-400'
                  : 'live-pulse bg-emerald-400'
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-[#F3F6FA]">
                {isSimulation ? 'Simulation Mode' : 'Open-Meteo Live'}
              </p>
              <p className="truncate font-mono-tabular text-[10px] text-[#9AA7B8]">
                {isSimulation
                  ? run.scenarioSlug
                  : `${run.upstreamAgeMinutes}m ago · ${run.overallConfidence.tier.toUpperCase()}`}
              </p>
            </div>
          </div>
        </div>
      </aside>
      )}

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Breadcrumb & Scenario Bar */}
        {!hideOuterChrome && (
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0B0F14] px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              className="h-8 w-8 text-[#9AA7B8] hover:bg-white/[0.06] hover:text-[#F3F6FA]"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="h-4 w-4" />
              ) : (
                <PanelLeftOpen className="h-4 w-4" />
              )}
            </Button>
            <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-xs sm:flex">
              <span className="text-[#637184]">Rawi</span>
              <ChevronRight className="h-3.5 w-3.5 text-[#637184]" />
              <span className="text-[#9AA7B8]">Region V · Bicol</span>
              <ChevronRight className="h-3.5 w-3.5 text-[#637184]" />
              <span className="font-medium text-[#F3F6FA]">
                {activeView === 'table'
                  ? 'Dashboard'
                  : activeView === 'dispatch'
                  ? 'Crew Dispatch'
                  : activeView === 'simulator'
                  ? 'Storm Simulator'
                  : 'Field Map'}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Compact Map / Table Switcher in Header (hidden in Storm Simulator) */}
            {activeView !== 'simulator' && (
              <Tabs
                value={activeView}
                onValueChange={(v) => setActiveView(v as ActiveView)}
              >
                <TabsList className="h-8 border border-white/[0.08] bg-[#11161D] p-0.5">
                  <TabsTrigger
                    value="map"
                    className="h-7 gap-1 px-2.5 text-[11px] data-[state=active]:bg-white/[0.12] data-[state=active]:text-[#F3F6FA]"
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Map View</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="table"
                    className="h-7 gap-1 px-2.5 text-[11px] data-[state=active]:bg-white/[0.12] data-[state=active]:text-[#F3F6FA]"
                  >
                    <TableIcon className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Table View</span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="dispatch"
                    data-testid="tab-dispatch-view"
                    className="h-7 gap-1 px-2.5 text-[11px] data-[state=active]:bg-white/[0.12] data-[state=active]:text-[#F3F6FA]"
                  >
                    <Wrench className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Dispatch</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}

            {/* Forecast Horizon Selector (hidden in Storm Simulator where timeline controls time) */}
            {activeView !== 'simulator' && (
              <div className="hidden items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#11161D] p-0.5 lg:flex">
                {FORECAST_HORIZONS.map((h) => {
                  const active = horizonHours === h.hours;
                  return (
                    <button
                      key={h.hours}
                      type="button"
                      onClick={() => setHorizonHours(h.hours)}
                      className={`font-mono-tabular rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-white/[0.12] text-[#F3F6FA]'
                          : 'text-[#9AA7B8] hover:text-[#F3F6FA]'
                      }`}
                    >
                      {h.label}
                    </button>
                  );
                })}
              </div>
            )}

            {activeView !== 'simulator' && (
              <>
                <label className="sr-only" htmlFor="mode-selector">
                  Data mode or storm scenario
                </label>
                <select
                  id="mode-selector"
                  data-testid="mode-selector"
                  value={modeValue}
                  disabled={loadingMode}
                  onChange={(e) => void handleModeChange(e.target.value)}
                  className="rounded-lg border border-white/[0.08] bg-[#11161D] px-3 py-1.5 text-xs font-medium text-[#F3F6FA] outline-none transition-colors focus:border-amber-500"
                >
                  {SCENARIO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <div className="hidden items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#11161D] p-0.5 md:flex">
                  <button
                    type="button"
                    data-testid="export-sitrep-csv"
                    onClick={() => handleExportSitrep('csv')}
                    title="Export filtered zones as CSV"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.08] hover:text-[#F3F6FA]"
                  >
                    <Download className="h-3 w-3 text-emerald-400" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    data-testid="export-sitrep-md"
                    onClick={() => handleExportSitrep('md')}
                    title="Export SitRep as Markdown"
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.08] hover:text-[#F3F6FA]"
                  >
                    <span>MD</span>
                  </button>
                </div>

                <Button
                  type="button"
                  size="sm"
                  data-testid="toggle-storm-timeline"
                  aria-pressed={simulation.enabled}
                  onClick={() =>
                    simulation.enabled ? simulation.stopSimulation() : simulation.startSimulation()
                  }
                  className={`h-8 gap-1.5 border px-2.5 text-xs font-medium transition-colors ${
                    simulation.enabled
                      ? 'border-violet-400/50 bg-violet-600 text-white hover:bg-violet-500'
                      : 'border-white/[0.1] bg-[#11161D] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Storm Timeline</span>
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="sign-out-btn"
              onClick={async () => {
                await fetch('/api/auth/logout', { method: 'POST' });
                router.push('/');
                router.refresh();
              }}
              aria-label="Sign out"
              className="h-8 gap-1.5 border border-white/[0.08] bg-[#11161D] px-2.5 text-xs font-medium text-[#9AA7B8] hover:bg-white/[0.06] hover:text-[#F3F6FA]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Sign out</span>
            </Button>
          </div>
        </header>
        )}

        {/* Simulation or Stale Alert Strip (suppressed inside dedicated Storm Simulator view) */}
        {activeView !== 'simulator' && (isSimulation || run.stale) && (
          <div
            data-testid={isSimulation ? 'simulation-banner' : 'stale-banner'}
            className={`flex shrink-0 items-center justify-center gap-2 border-b px-4 py-1.5 text-xs font-medium ${
              isSimulation
                ? 'border-violet-500/20 bg-violet-950/40 text-violet-200'
                : 'border-amber-500/20 bg-amber-950/40 text-amber-200'
            }`}
          >
            {isSimulation ? (
              <>
                <Activity className="h-3.5 w-3.5" />
                <span>SIMULATION MODE: Synthetic storm scenario ({run.scenarioSlug})</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>STALE UPSTREAM WEATHER ({run.upstreamAgeMinutes}m old) — confidence degraded</span>
              </>
            )}
          </div>
        )}

        {/* Main Content Body */}
        {activeView === 'simulator' ? (
          <StormSimulatorView
            simulation={simulation}
            geojson={geojson}
            provincesGeoJson={provincesGeoJson}
            zones={run.zones}
            activeUtility={activeUtility}
            selectedSlug={selectedSlug}
            activeProvince={activeProvince}
            zoomFocusNonce={zoomFocusNonce}
            stormOverlay={stormOverlay}
            isFullscreen={isSimulatorFullscreen}
            onToggleFullscreen={toggleSimulatorFullscreen}
            onSelectUtility={setActiveUtility}
            onSelectProvince={setActiveProvince}
            onSelectZone={(slug) => setSelectedSlug(slug)}
          />
        ) : activeView === 'dispatch' ? (
          <DispatchView
            zones={filteredZones}
            horizonHours={horizonHours}
            selectedSlug={selectedSlug}
            onSelectZone={(slug) => setSelectedSlug(slug)}
          />
        ) : activeView === 'table' ? (
          <div className="cockpit-scroll min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-5 p-4 sm:p-6">
              {/* 4-Column KPI Summary Row */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardDescription className="text-xs font-medium text-[#9AA7B8]">
                      Monitored Bicol Zones
                    </CardDescription>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
                      <ShieldAlert className="h-3.5 w-3.5" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="font-mono-tabular text-2xl font-semibold">{run.zones.length}</div>
                    <p className="mt-1 text-[11px] text-[#637184]">
                      6 provinces · 113 towns &amp; 27 Naga brgys
                    </p>
                  </CardContent>
                </Card>

                <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardDescription className="text-xs font-medium text-[#9AA7B8]">
                      High / Critical Risk
                    </CardDescription>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-400">
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="font-mono-tabular text-2xl font-semibold">
                      {highOrCriticalCount}
                    </div>
                    <p className="mt-1 text-[11px] text-[#637184]">
                      {UTILITY_LABELS[activeUtility]} layer · +{horizonHours}h
                    </p>
                  </CardContent>
                </Card>

                <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardDescription className="text-xs font-medium text-[#9AA7B8]">
                      Peak Wind Gust
                    </CardDescription>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
                      <Wind className="h-3.5 w-3.5" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="font-mono-tabular text-2xl font-semibold">
                      {Math.round(run.weatherSummary.windGustKmh)} km/h
                    </div>
                    <p className="mt-1 text-[11px] text-[#637184]">Regional peak gust telemetry</p>
                  </CardContent>
                </Card>

                <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardDescription className="text-xs font-medium text-[#9AA7B8]">
                      24h Rainfall
                    </CardDescription>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-400">
                      <CloudRain className="h-3.5 w-3.5" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="font-mono-tabular text-2xl font-semibold">
                      {Math.round(run.weatherSummary.rain24hMm)} mm
                    </div>
                    <p className="mt-1 text-[11px] text-[#637184]">Cumulative precipitation</p>
                  </CardContent>
                </Card>
              </div>

              {/* View Switcher (shadcn Tabs) */}
              <Tabs value={activeView} onValueChange={(v) => setActiveView(v as ActiveView)}>
                <TabsList className="border border-white/[0.08] bg-[#11161D]">
                  <TabsTrigger
                    value="map"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.1] data-[state=active]:text-[#F3F6FA]"
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    Map View
                  </TabsTrigger>
                  <TabsTrigger
                    value="table"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.1] data-[state=active]:text-[#F3F6FA]"
                  >
                    <TableIcon className="h-3.5 w-3.5" />
                    Table View
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {/* Bicol Utility Risk Table Card */}
              <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                <CardHeader className="border-b border-white/[0.08] pb-4">
                  <CardTitle className="text-sm font-semibold">
                    Bicol Region Utility Risk &amp; Exposure Matrix
                  </CardTitle>
                  <CardDescription className="text-xs text-[#9AA7B8]">
                    Monitor municipality and barangay-level power, water, and connectivity disruption risk across Region V.
                  </CardDescription>

                  {/* Search & Filter Toolbar */}
                  <div className="mt-3 flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#637184]" />
                      <Input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by municipality, barangay, province, or coop..."
                        className="h-9 border-white/[0.08] bg-[#0B0F14] pl-9 text-xs text-[#F3F6FA] placeholder:text-[#637184] focus-visible:ring-amber-500/40"
                      />
                    </div>
                    <div className="relative">
                      <select
                        aria-label="Filter by severity tier"
                        value={tierFilter}
                        onChange={(e) => setTierFilter(e.target.value as TierFilter)}
                        className="h-9 appearance-none rounded-md border border-white/[0.08] bg-[#0B0F14] pl-3 pr-8 text-xs text-[#F3F6FA] outline-none focus:border-amber-500"
                      >
                        <option value="all">All Severities</option>
                        <option value="critical">Critical</option>
                        <option value="high">High</option>
                        <option value="moderate">Moderate</option>
                        <option value="low">Low</option>
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9AA7B8]" />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-0">
                  <Table>
                    <TableHeader>
                      <TableRow className="border-white/[0.08] hover:bg-transparent">
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Status</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Area / Province</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Power</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Water</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Internet</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Score</TableHead>
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Primary Driver</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedZones.map((z) => {
                        const tier = z.projected.activeTier;
                        const t = TIER_COLORS[tier];
                        const selected = z.slug === selectedSlug;
                        const activeHex = getUtilityScoreColor(activeUtility, z.projected.activeScore);
                        return (
                          <TableRow
                            key={z.slug}
                            data-testid={`quick-jump-${z.slug}`}
                            onClick={() => setSelectedSlug(z.slug)}
                            className={`cursor-pointer border-white/[0.06] ${
                              selected
                                ? 'bg-white/[0.07] hover:bg-white/[0.08]'
                                : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <TableCell className="px-5 py-3.5">
                              <Badge
                                variant="outline"
                                className="font-medium"
                                style={{
                                  backgroundColor: t.badgeBg,
                                  color: t.text,
                                  borderColor: t.border,
                                }}
                              >
                                {t.label}
                              </Badge>
                            </TableCell>
                            <TableCell className="px-5 py-3.5">
                              <p className="font-medium text-[#F3F6FA]">
                                {z.zoneKind === 'barangay' ? `Brgy. ${z.name}` : z.name}
                              </p>
                              <p className="font-mono-tabular text-[11px] text-[#637184]">
                                {z.province ?? 'Camarines Sur'} · {z.electricCoop ?? z.feederGroup}
                              </p>
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-amber-300">
                              {z.projected.power}
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-sky-300">
                              {z.projected.water}
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-violet-300">
                              {z.projected.internet}
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 font-semibold">
                              <span
                                className="inline-block rounded px-1.5 py-0.5 text-xs text-[#F8FAFC]"
                                style={{ backgroundColor: activeHex }}
                              >
                                {z.projected.activeScore}
                              </span>
                            </TableCell>
                            <TableCell className="px-5 py-3.5 text-[#9AA7B8]">
                              {z.topDrivers[0]?.factor ?? '—'}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                      {filteredZones.length === 0 && (
                        <TableRow className="hover:bg-transparent">
                          <TableCell colSpan={7} className="px-5 py-8 text-center text-xs text-[#637184]">
                            No zones match the current search or filter.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>

                  {/* Pagination Footer */}
                  <div className="flex items-center justify-between border-t border-white/[0.08] px-5 py-3 text-xs text-[#9AA7B8]">
                    <span className="font-mono-tabular text-[11px]">
                      {filteredZones.length === 0
                        ? '0 zones'
                        : `Showing ${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(
                            safePage * PAGE_SIZE,
                            filteredZones.length
                          )} of ${filteredZones.length}`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="h-7 border-white/[0.08] bg-[#0B0F14] px-2.5 text-xs text-[#F3F6FA] hover:bg-white/[0.06] disabled:opacity-40"
                      >
                        <ChevronLeft className="mr-1 h-3.5 w-3.5" />
                        Prev
                      </Button>
                      <span className="font-mono-tabular px-2 text-[11px] text-[#CBD5E1]">
                        {safePage} / {totalPages}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= totalPages}
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        className="h-7 border-white/[0.08] bg-[#0B0F14] px-2.5 text-xs text-[#F3F6FA] hover:bg-white/[0.06] disabled:opacity-40"
                      >
                        Next
                        <ChevronRight className="ml-1 h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        ) : (
          <div className="relative flex-1 overflow-hidden">
            {/* Floating Top Hotspots Toggle on Map */}
            {!selectedZone && (
              <div className="absolute right-4 top-14 z-20 sm:top-4">
                <button
                  type="button"
                  data-testid="toggle-hotspots-rail"
                  onClick={() => setShowHotspotsRail((v) => !v)}
                  className="glass-panel flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.1] hover:text-[#F8FAFC]"
                >
                  <ListFilter className="h-3.5 w-3.5 text-amber-400" />
                  <span>Top Hotspots ({topHotspots.length})</span>
                </button>
              </div>
            )}

            {/* Collapsible Top Hotspots Quick-Jump Rail */}
            {showHotspotsRail && !selectedZone && (
              <div
                data-testid="hotspots-rail"
                className="glass-panel absolute right-4 top-24 z-20 w-[280px] rounded-xl p-3 shadow-2xl sm:top-14"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
                    Top {UTILITY_LABELS[activeUtility]} Hotspots
                  </span>
                  <span className="font-mono-tabular text-[10px] text-[#637184]">
                    {activeProvince === 'All' ? 'Bicol' : activeProvince}
                  </span>
                </div>
                <div className="space-y-1">
                  {topHotspots.map((z) => {
                    const color = getUtilityScoreColor(activeUtility, z.projected.activeScore);
                    return (
                      <button
                        key={z.slug}
                        type="button"
                        data-testid={`quick-jump-${z.slug}`}
                        onClick={() => handleZoomToDetail(z.slug)}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-white/[0.06]"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate font-medium text-[#F3F6FA]">
                            {z.zoneKind === 'barangay' ? `Brgy. ${z.name}` : z.name}
                          </p>
                          <p className="truncate font-mono-tabular text-[10px] text-[#637184]">
                            {z.province} · {z.electricCoop}
                          </p>
                        </div>
                        <span
                          className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#F8FAFC]"
                          style={{ backgroundColor: color }}
                        >
                          {z.projected.activeScore}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <MapCanvas
              geojson={geojson}
              provincesGeoJson={provincesGeoJson}
              zones={run.zones}
              activeUtility={activeUtility}
              horizonHours={simulation.enabled ? 0 : horizonHours}
              selectedSlug={selectedSlug}
              activeProvince={activeProvince}
              zoomFocusNonce={zoomFocusNonce}
              stormOverlay={stormOverlay}
              onSelectProvince={setActiveProvince}
              onSelectZone={(slug) => setSelectedSlug(slug)}
            />
          </div>
        )}

        {simulation.enabled && activeView !== 'simulator' && (
          <SimulationPlayer simulation={simulation} />
        )}
      </div>

      {/* Right / Bottom Contextual Zone Inspector Drawer */}
      <InspectorDrawer
        run={run}
        zone={selectedZone}
        zoneProfile={selectedZoneProfile}
        feature={selectedFeature}
        activeUtility={activeUtility}
        horizonHours={horizonHours}
        onZoomToDetail={handleZoomToDetail}
        onClose={() => setSelectedSlug(null)}
      />
    </div>
  );
}
