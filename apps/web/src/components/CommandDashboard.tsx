'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CloudRain,
  Droplets,
  Layers,
  LayoutDashboard,
  Map as MapIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldAlert,
  Table as TableIcon,
  Wifi,
  Wind,
  Zap,
} from 'lucide-react';
import type { LatestRiskResponse, SeverityTier, UtilityType } from '@usp/core';
import {
  FORECAST_HORIZONS,
  getTierForScore,
  scaleScoreForHorizon,
  SCENARIO_OPTIONS,
  TIER_COLORS,
  UTILITY_LABELS,
  type ForecastHorizonHours,
} from '@/lib/theme';
import { MapCanvas, type GeoFeatureCollection } from '@/components/MapCanvas';
import { InspectorDrawer } from '@/components/InspectorDrawer';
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
}

type ActiveView = 'table' | 'map';
type TierFilter = 'all' | SeverityTier;

const UTILITIES: UtilityType[] = ['composite', 'power', 'water', 'internet'];

export function CommandDashboard({ initialRun, initialGeoJson }: CommandDashboardProps) {
  const [run, setRun] = useState<LatestRiskResponse>(initialRun);
  const [geojson] = useState<GeoFeatureCollection>(initialGeoJson);
  const [activeView, setActiveView] = useState<ActiveView>('table');
  const [activeUtility, setActiveUtility] = useState<UtilityType>('composite');
  const [horizonHours, setHorizonHours] = useState<ForecastHorizonHours>(0);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [modeValue, setModeValue] = useState<string>(
    initialRun.mode === 'scenario' && initialRun.scenarioSlug ? initialRun.scenarioSlug : 'live'
  );
  const [loadingMode, setLoadingMode] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [page, setPage] = useState(1);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [criticalOnly, setCriticalOnly] = useState(false);

  const PAGE_SIZE = 10;

  useEffect(() => {
    setPage(1);
  }, [searchQuery, tierFilter, criticalOnly, activeUtility]);

  const handleModeChange = useCallback(async (nextMode: string) => {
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
  }, []);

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
      else if (e.key === 'Escape') setSelectedSlug(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const selectedZone = useMemo(
    () => run.zones.find((z) => z.slug === selectedSlug) ?? null,
    [run.zones, selectedSlug]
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
        if (criticalOnly && z.projected.activeTier !== 'high' && z.projected.activeTier !== 'critical') {
          return false;
        }
        if (tierFilter !== 'all' && z.projected.activeTier !== tierFilter) {
          return false;
        }
        if (q) {
          return (
            z.name.toLowerCase().includes(q) ||
            z.feederGroup.toLowerCase().includes(q) ||
            z.slug.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.projected.activeScore - a.projected.activeScore);
  }, [projectedZones, searchQuery, tierFilter, criticalOnly]);

  const totalPages = Math.max(1, Math.ceil(filteredZones.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedZones = useMemo(
    () => filteredZones.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredZones, safePage]
  );

  const highOrCriticalCount = useMemo(
    () =>
      projectedZones.filter(
        (z) => z.projected.activeTier === 'high' || z.projected.activeTier === 'critical'
      ).length,
    [projectedZones]
  );

  const isSimulation = run.mode === 'scenario';

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[#0B0F14] text-[#F3F6FA]">
      {/* Left Operational Sidebar */}
      <aside
        aria-label="Operations navigation"
        className={`cockpit-transition flex shrink-0 flex-col border-r border-white/[0.08] bg-[#0E1319] ${
          sidebarOpen ? 'w-[252px]' : 'w-0 overflow-hidden border-r-0'
        }`}
      >
        {/* Rawi Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-white/[0.08] px-4">
          <div className="flex items-baseline gap-2">
            <span className="text-base font-bold tracking-tight text-[#F3F6FA]">Rawi</span>
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
          </div>
          <Badge variant="outline" className="font-mono-tabular border-white/10 text-[10px] text-[#9AA7B8]">
            Naga · Ops
          </Badge>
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
                  onClick={() => setActiveView('map')}
                  className={`w-full justify-start gap-2.5 text-xs font-medium ${
                    activeView === 'map'
                      ? 'border border-amber-500/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20 hover:text-amber-100'
                      : 'text-[#9AA7B8] hover:bg-white/[0.05] hover:text-[#F3F6FA]'
                  }`}
                >
                  <MapIcon className="h-4 w-4 shrink-0" />
                  <span>Naga Field Map</span>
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
                          ? 'bg-white/[0.08] text-[#F3F6FA] hover:bg-white/[0.1]'
                          : 'text-[#9AA7B8] hover:bg-white/[0.04] hover:text-[#F3F6FA]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{UTILITY_LABELS[u]}</span>
                      </span>
                      <span className="font-mono-tabular text-[10px] text-[#637184]">{idx + 1}</span>
                    </Button>
                  );
                })}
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

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Breadcrumb & Scenario Bar */}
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
              <span className="text-[#9AA7B8]">Utility Risk</span>
              <ChevronRight className="h-3.5 w-3.5 text-[#637184]" />
              <span className="font-medium text-[#F3F6FA]">
                {activeView === 'table' ? 'Dashboard' : 'Field Map'}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Forecast Horizon Selector */}
            <div className="hidden items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#11161D] p-0.5 md:flex">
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
          </div>
        </header>

        {/* Simulation or Stale Alert Strip */}
        {(isSimulation || run.stale) && (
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
        {activeView === 'table' ? (
          <div className="cockpit-scroll min-h-0 flex-1 overflow-y-auto">
            <div className="space-y-5 p-4 sm:p-6">
              {/* 4-Column KPI Summary Row */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                  <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                    <CardDescription className="text-xs font-medium text-[#9AA7B8]">
                      Monitored Barangays
                    </CardDescription>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
                      <ShieldAlert className="h-3.5 w-3.5" />
                    </span>
                  </CardHeader>
                  <CardContent>
                    <div className="font-mono-tabular text-2xl font-semibold">{run.zones.length}</div>
                    <p className="mt-1 text-[11px] text-[#637184]">Naga City active zones</p>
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
                    <p className="mt-1 text-[11px] text-[#637184]">Surface gust telemetry</p>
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
                    value="table"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.1] data-[state=active]:text-[#F3F6FA]"
                  >
                    <TableIcon className="h-3.5 w-3.5" />
                    Table View
                  </TabsTrigger>
                  <TabsTrigger
                    value="map"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.1] data-[state=active]:text-[#F3F6FA]"
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    Map View
                  </TabsTrigger>
                </TabsList>
              </Tabs>

              {/* Barangay Utility Risk Table Card */}
              <Card className="border-white/[0.08] bg-[#11161D] text-[#F3F6FA] shadow-none">
                <CardHeader className="border-b border-white/[0.08] pb-4">
                  <CardTitle className="text-sm font-semibold">
                    Utility Risk &amp; Exposure Management
                  </CardTitle>
                  <CardDescription className="text-xs text-[#9AA7B8]">
                    Monitor barangay-level power, water, and connectivity disruption risk across Naga City.
                  </CardDescription>

                  {/* Search & Filter Toolbar */}
                  <div className="mt-3 flex flex-col gap-2.5 pt-2 sm:flex-row sm:items-center">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#637184]" />
                      <Input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by barangay or feeder group..."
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
                        <TableHead className="px-5 text-[11px] font-medium text-[#637184]">Barangay</TableHead>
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
                              <p className="font-medium text-[#F3F6FA]">Brgy. {z.name}</p>
                              <p className="font-mono-tabular text-[11px] text-[#637184]">
                                Feeder {z.feederGroup}
                              </p>
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-[#CBD5E1]">
                              {z.projected.power}
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-[#CBD5E1]">
                              {z.projected.water}
                            </TableCell>
                            <TableCell className="font-mono-tabular px-5 py-3.5 text-[#CBD5E1]">
                              {z.projected.internet}
                            </TableCell>
                            <TableCell
                              className="font-mono-tabular px-5 py-3.5 font-semibold"
                              style={{ color: t.text }}
                            >
                              {z.projected.activeScore}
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
                            No barangays match the current search or severity filter.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>

                  {/* Pagination Footer */}
                  <div className="flex items-center justify-between border-t border-white/[0.08] px-5 py-3 text-xs text-[#9AA7B8]">
                    <span className="font-mono-tabular text-[11px]">
                      {filteredZones.length === 0
                        ? '0 barangays'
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
            {/* Floating View Switcher on Map */}
            <div className="fixed left-4 top-16 z-20 sm:left-auto sm:right-4">
              <Tabs value={activeView} onValueChange={(v) => setActiveView(v as ActiveView)}>
                <TabsList className="border border-white/[0.08] bg-[#11161D]/90 backdrop-blur-md">
                  <TabsTrigger
                    value="table"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.12] data-[state=active]:text-[#F3F6FA]"
                  >
                    <TableIcon className="h-3.5 w-3.5" />
                    Table View
                  </TabsTrigger>
                  <TabsTrigger
                    value="map"
                    className="gap-1.5 text-xs data-[state=active]:bg-white/[0.12] data-[state=active]:text-[#F3F6FA]"
                  >
                    <MapIcon className="h-3.5 w-3.5" />
                    Map View
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            <MapCanvas
              geojson={geojson}
              zones={run.zones}
              activeUtility={activeUtility}
              horizonHours={horizonHours}
              selectedSlug={selectedSlug}
              onSelectZone={(slug) => setSelectedSlug(slug)}
            />
          </div>
        )}
      </div>

      {/* Right / Bottom Contextual Barangay Inspector Drawer */}
      <InspectorDrawer
        run={run}
        zone={selectedZone}
        horizonHours={horizonHours}
        onClose={() => setSelectedSlug(null)}
      />
    </div>
  );
}
