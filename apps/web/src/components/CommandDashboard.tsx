'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, ChevronDown, ChevronUp, ShieldAlert } from 'lucide-react';
import type { LatestRiskResponse, UtilityType } from '@usp/core';
import { SCENARIO_OPTIONS, TIER_COLORS, UTILITY_LABELS } from '@/lib/theme';
import { MapCanvas, type GeoFeatureCollection } from '@/components/MapCanvas';
import { InspectorDrawer } from '@/components/InspectorDrawer';

interface CommandDashboardProps {
  initialRun: LatestRiskResponse;
  initialGeoJson: GeoFeatureCollection;
}

const UTILITIES: UtilityType[] = ['composite', 'power', 'water', 'internet'];

export function CommandDashboard({ initialRun, initialGeoJson }: CommandDashboardProps) {
  const [run, setRun] = useState<LatestRiskResponse>(initialRun);
  const [geojson] = useState<GeoFeatureCollection>(initialGeoJson);
  const [activeUtility, setActiveUtility] = useState<UtilityType>('composite');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [modeValue, setModeValue] = useState<string>(
    initialRun.mode === 'scenario' && initialRun.scenarioSlug ? initialRun.scenarioSlug : 'live'
  );
  const [loadingMode, setLoadingMode] = useState(false);
  const [legendOpen, setLegendOpen] = useState(true);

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

  // Poll live feed every 60s when in live mode
  useEffect(() => {
    if (modeValue !== 'live') return;
    const id = setInterval(() => {
      fetch('/api/risk/latest')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: LatestRiskResponse | null) => {
          if (data) setRun(data);
        })
        .catch(() => {});
    }, 60_000);
    return () => clearInterval(id);
  }, [modeValue]);

  const selectedZone = useMemo(
    () => run.zones.find((z) => z.slug === selectedSlug) ?? null,
    [run.zones, selectedSlug]
  );

  const topAtRisk = useMemo(
    () =>
      [...run.zones]
        .sort((a, b) => b.scores[activeUtility] - a.scores[activeUtility])
        .slice(0, 5),
    [run.zones, activeUtility]
  );

  const isSimulation = run.mode === 'scenario';

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-[#0B0F14]">
      {/* Full-bleed Geospatial Viewport */}
      <MapCanvas
        geojson={geojson}
        zones={run.zones}
        activeUtility={activeUtility}
        selectedSlug={selectedSlug}
        onSelectZone={(slug) => setSelectedSlug(slug)}
      />

      {/* Top Floating Command Bar */}
      <header className="pointer-events-none fixed left-3 right-3 top-3 z-20 flex flex-col gap-2 sm:left-4 sm:right-4 sm:top-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="glass-panel pointer-events-auto flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2 sm:justify-start sm:gap-3">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                isSimulation
                  ? 'bg-violet-400'
                  : run.stale
                  ? 'bg-amber-400'
                  : 'live-pulse bg-emerald-400'
              }`}
            />
            <div>
              <h1 className="text-xs font-semibold tracking-tight text-[#F3F6FA] sm:text-sm">
                Naga Utility Storm Predictor
              </h1>
              <p className="font-mono-tabular text-[10px] text-[#9AA7B8]">
                {isSimulation
                  ? `SIMULATION · ${run.scenarioSlug?.toUpperCase()}`
                  : run.stale
                  ? `STALE FEED · ${run.upstreamAgeMinutes}m old`
                  : `LIVE · ${run.upstreamAgeMinutes}m ago · ${run.overallConfidence.tier.toUpperCase()} CONF`}
              </p>
            </div>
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
            className="rounded-lg border border-white/15 bg-[#121923] px-2.5 py-1 text-xs font-medium text-[#F3F6FA] outline-none focus:border-amber-400"
          >
            {SCENARIO_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Utility Segmented Control */}
        <nav
          aria-label="Utility risk layer"
          className="glass-panel pointer-events-auto flex items-center gap-1 self-start rounded-2xl p-1 sm:self-auto"
        >
          {UTILITIES.map((u) => {
            const active = activeUtility === u;
            return (
              <button
                key={u}
                type="button"
                data-testid={`utility-tab-${u}`}
                aria-pressed={active}
                onClick={() => setActiveUtility(u)}
                className={`rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 sm:px-3 ${
                  active
                    ? 'bg-[#F3F6FA] text-[#0B0F14]'
                    : 'text-[#9AA7B8] hover:bg-white/5 hover:text-[#F3F6FA]'
                }`}
              >
                {UTILITY_LABELS[u]}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Simulation or Stale Alert Banner */}
      {(isSimulation || run.stale) && (
        <div
          data-testid={isSimulation ? 'simulation-banner' : 'stale-banner'}
          className={`pointer-events-none fixed left-1/2 top-28 z-20 -translate-x-1/2 rounded-full border px-3.5 py-1 text-[11px] font-medium backdrop-blur-md sm:top-20 ${
            isSimulation
              ? 'border-violet-400/40 bg-violet-950/75 text-violet-200'
              : 'border-amber-400/40 bg-amber-950/80 text-amber-200'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            {isSimulation ? (
              <>
                <Activity className="h-3.5 w-3.5" />
                SIMULATION MODE: Synthetic storm scenario ({run.scenarioSlug}) — not live conditions
              </>
            ) : (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                STALE UPSTREAM WEATHER ({run.upstreamAgeMinutes}m old) — confidence degraded
              </>
            )}
          </span>
        </div>
      )}

      {/* Bottom-Left Compact Legend & Top-Risk Quick Jump */}
      <section
        aria-label="Risk legend and top exposed barangays"
        className="glass-panel fixed bottom-3 left-3 z-20 hidden w-72 rounded-2xl sm:bottom-4 sm:left-4 sm:block"
      >
        <button
          type="button"
          onClick={() => setLegendOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[#F3F6FA]"
        >
          <span className="flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
            {UTILITY_LABELS[activeUtility]} Risk · Naga (27 Brgys)
          </span>
          {legendOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-[#9AA7B8]" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 text-[#9AA7B8]" />
          )}
        </button>

        {legendOpen && (
          <div className="border-t border-white/10 px-3.5 pb-3 pt-2.5">
            {/* 4-tier colorblind-safe legend */}
            <div className="grid grid-cols-4 gap-1 text-center text-[10px]">
              {(['low', 'moderate', 'high', 'critical'] as const).map((tier) => (
                <div key={tier} className="space-y-1">
                  <div
                    className="h-1.5 w-full rounded-full"
                    style={{ backgroundColor: TIER_COLORS[tier].fill }}
                  />
                  <span className="text-[#9AA7B8]">{TIER_COLORS[tier].label}</span>
                </div>
              ))}
            </div>

            {/* Weather telemetry strip */}
            <div className="mt-2.5 flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5 font-mono-tabular text-[10px] text-[#CBD5E1]">
              <span>Gust: {Math.round(run.weatherSummary.windGustKmh)} km/h</span>
              <span>24h Rain: {Math.round(run.weatherSummary.rain24hMm)} mm</span>
            </div>

            {/* Top 5 Quick Jump */}
            <div className="mt-2.5">
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                Highest Exposure
              </p>
              <ul className="space-y-1">
                {topAtRisk.map((z) => {
                  const score = z.scores[activeUtility];
                  const tier = z.tiers[activeUtility];
                  const selected = z.slug === selectedSlug;
                  return (
                    <li key={z.slug}>
                      <button
                        type="button"
                        data-testid={`quick-jump-${z.slug}`}
                        onClick={() => setSelectedSlug(z.slug)}
                        className={`flex w-full items-center justify-between rounded-lg px-2 py-1 text-xs transition-colors ${
                          selected
                            ? 'bg-white/15 text-[#F3F6FA]'
                            : 'text-[#CBD5E1] hover:bg-white/5'
                        }`}
                      >
                        <span className="truncate">{z.name}</span>
                        <span
                          className="font-mono-tabular text-[11px] font-semibold"
                          style={{ color: TIER_COLORS[tier].text }}
                        >
                          {score}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </section>

      {/* Right / Bottom Inspector Drawer */}
      <InspectorDrawer
        run={run}
        zone={selectedZone}
        onClose={() => setSelectedSlug(null)}
      />
    </main>
  );
}
