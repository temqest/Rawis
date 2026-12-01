'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  ChevronDown,
  Clock,
  CloudRain,
  Compass,
  Download,
  Droplets,
  Flame,
  Layers,
  Maximize2,
  Minimize2,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Sliders,
  Wifi,
  Zap,
} from 'lucide-react';
import type { UtilityType, ZoneRiskSnapshot } from '@usp/core';
import {
  BICOL_WAYPOINTS,
  getPagasaSignalLabel,
  STORM_TRACK_PRESETS,
} from '@usp/core/simulation';
import type { StormSimulationController } from '@/hooks/useStormSimulation';
import { UTILITY_LABELS, UTILITY_PALETTES } from '@/lib/theme';
import { buildSitrepCsv, buildSitrepMarkdown, triggerFileDownload } from '@/lib/sitrepExport';
import {
  MapCanvas,
  type GeoFeatureCollection,
  type StormOverlayData,
} from '@/components/MapCanvas';
import { SimulationPlayer } from '@/components/SimulationPlayer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';

interface StormSimulatorViewProps {
  simulation: StormSimulationController;
  geojson: GeoFeatureCollection;
  provincesGeoJson?: GeoFeatureCollection;
  zones: ZoneRiskSnapshot[];
  activeUtility: UtilityType;
  selectedSlug: string | null;
  activeProvince: string;
  zoomFocusNonce: number;
  stormOverlay: StormOverlayData | null;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onSelectUtility?: (utility: UtilityType) => void;
  onSelectProvince: (province: string) => void;
  onSelectZone: (slug: string) => void;
}

const UTILITIES: UtilityType[] = ['composite', 'power', 'water', 'internet'];

function findWaypointId(coords: [number, number]): string {
  const match = BICOL_WAYPOINTS.find(
    (w) =>
      Math.abs(w.coordinates[0] - coords[0]) < 0.02 &&
      Math.abs(w.coordinates[1] - coords[1]) < 0.02
  );
  return match?.id ?? BICOL_WAYPOINTS[0]!.id;
}

function getPhtPresetIso(hour24: number, minute: number, addDays = 0): string {
  const nowPht = new Date(Date.now() + 8 * 3600_000 + addDays * 86400_000);
  const y = nowPht.getUTCFullYear();
  const m = String(nowPht.getUTCMonth() + 1).padStart(2, '0');
  const d = String(nowPht.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function formatOffsetBadge(hour: number): string {
  const rounded = Math.round(hour * 10) / 10;
  if (Math.abs(rounded) < 0.05) return 'LANDFALL (0h)';
  const sign = rounded > 0 ? '+' : '';
  return `T${sign}${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}h`;
}

export function StormSimulatorView({
  simulation,
  geojson,
  provincesGeoJson,
  zones,
  activeUtility,
  selectedSlug,
  activeProvince,
  zoomFocusNonce,
  stormOverlay,
  isFullscreen = false,
  onToggleFullscreen,
  onSelectUtility,
  onSelectProvince,
  onSelectZone,
}: StormSimulatorViewProps) {
  const {
    trackId,
    isCustom,
    customConfig,
    landfallLocalIso,
    phtDisplay,
    hourOffset,
    frame,
    setTrackId,
    setHourOffset,
    setLandfallLocalIso,
    togglePlay,
    updateCustomConfig,
  } = simulation;

  const [studioOpen, setStudioOpen] = useState(true);
  const [landfallPopoverOpen, setLandfallPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // Collapse Studio by default on narrow viewports so the map isn't crushed
  useEffect(() => {
    if (window.innerWidth < 1024) {
      setStudioOpen(false);
    }
  }, []);

  // Close landfall popover on outside click
  useEffect(() => {
    if (!landfallPopoverOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setLandfallPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [landfallPopoverOpen]);

  // Simulator keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setHourOffset(hourOffset - (e.shiftKey ? 0.25 : 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setHourOffset(hourOffset + (e.shiftKey ? 0.25 : 1));
      } else if (e.key === '[' || e.key === 's' || e.key === 'S') {
        setStudioOpen((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        onToggleFullscreen?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hourOffset, onToggleFullscreen, setHourOffset, togglePlay]);

  const entryId = useMemo(
    () => findWaypointId(customConfig.entryCoordinates),
    [customConfig.entryCoordinates]
  );
  const landfallId = useMemo(
    () => findWaypointId(customConfig.landfallCoordinates),
    [customConfig.landfallCoordinates]
  );
  const exitId = useMemo(
    () => findWaypointId(customConfig.exitCoordinates),
    [customConfig.exitCoordinates]
  );

  const customSignal = getPagasaSignalLabel(customConfig.peakWindKmh);
  const activeSignal = isCustom ? customSignal : simulation.activePreset.signalLevel;
  const isLandfall = Math.abs(hourOffset) < 0.05;

  return (
    <div
      data-testid="storm-simulator-view"
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#0B0F14]"
    >
      {/* Unified Simulator Top Command Bar (Time HUD pinned to Top-Right) */}
      <div className="relative z-30 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0E1319]/95 px-3 py-2 backdrop-blur-md sm:px-4">
        {/* Left: Studio Drawer Toggle + Active Storm Badge */}
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-testid="toggle-studio"
            aria-expanded={studioOpen}
            onClick={() => setStudioOpen((v) => !v)}
            className={`h-8 gap-1.5 border text-xs font-medium transition-colors ${
              studioOpen
                ? 'border-violet-400/50 bg-violet-500/15 text-violet-100 hover:bg-violet-500/25'
                : 'border-white/[0.1] bg-[#11161D] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
            }`}
          >
            {studioOpen ? (
              <PanelLeftClose className="h-3.5 w-3.5 text-violet-300" />
            ) : (
              <PanelLeftOpen className="h-3.5 w-3.5 text-violet-300" />
            )}
            <span>Scenario Studio</span>
            <Badge className="ml-0.5 border-violet-400/30 bg-violet-500/20 px-1.5 py-0 font-mono-tabular text-[10px] text-violet-200">
              {activeSignal}
            </Badge>
          </Button>

          <span className="hidden text-xs font-medium text-[#9AA7B8] xl:inline">
            {simulation.activePreset.shortLabel}
          </span>
        </div>

        {/* Top-Right: Prominent Live PHT Time HUD + Utility Quick-Switch + Fullscreen */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {isFullscreen && onSelectUtility && (
            <div className="hidden items-center gap-1 rounded-lg border border-white/[0.08] bg-[#11161D] p-0.5 md:flex">
              {UTILITIES.map((u) => {
                const active = activeUtility === u;
                const palette = UTILITY_PALETTES[u];
                const Icon =
                  u === 'power' ? Zap : u === 'water' ? Droplets : u === 'internet' ? Wifi : Layers;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onSelectUtility(u)}
                    className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'bg-white/[0.14] text-[#F8FAFC]'
                        : 'text-[#9AA7B8] hover:text-[#F3F6FA]'
                    }`}
                  >
                    <Icon className="h-3 w-3" style={{ color: palette.accent }} />
                    <span>{UTILITY_LABELS[u]}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Top-Right Live PHT Time & Landfall HUD */}
          <div
            ref={popoverRef}
            data-testid="sim-time-hud"
            className="relative flex items-center gap-2 rounded-lg border border-violet-500/35 bg-[#11161D] px-2.5 py-1 shadow-sm"
          >
            <div
              data-testid="sim-pht-readout"
              className="flex items-center gap-1.5 font-mono-tabular text-xs font-semibold text-[#F8FAFC]"
            >
              <Clock className="h-3.5 w-3.5 text-violet-400" />
              <span>{phtDisplay.fullLabel}</span>
            </div>

            <span
              data-testid="sim-time-readout"
              className={`font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-bold ${
                isLandfall
                  ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/40'
                  : 'bg-violet-500/20 text-violet-200'
              }`}
            >
              {formatOffsetBadge(hourOffset)}
            </span>

            <button
              type="button"
              data-testid="toggle-landfall-popover"
              onClick={() => setLandfallPopoverOpen((v) => !v)}
              className="flex items-center gap-1 rounded border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.1] hover:text-white"
              title="Set Landfall Time (PHT)"
            >
              <CalendarClock className="h-3 w-3 text-emerald-400" />
              <span className="hidden sm:inline">Landfall</span>
              <ChevronDown className="h-3 w-3 opacity-70" />
            </button>

            {/* Quick Landfall Time Popover (right-aligned so it stays inside viewport) */}
            {landfallPopoverOpen && (
              <div className="glass-panel absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-white/[0.12] bg-[#0E1319]/98 p-3 shadow-2xl">
                <p className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
                  <Clock className="h-3 w-3 text-emerald-400" />
                  <span>Landfall Anchor (PHT · UTC+8)</span>
                </p>
                <input
                  aria-label="Quick landfall date and time"
                  type="datetime-local"
                  value={landfallLocalIso}
                  onChange={(e) => {
                    if (e.target.value) setLandfallLocalIso(e.target.value);
                  }}
                  className="font-mono-tabular mb-2.5 h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0F14] px-2.5 text-xs text-[#F3F6FA] outline-none focus:border-violet-400"
                />
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLandfallLocalIso(getPhtPresetIso(22, 30, 0));
                      setHourOffset(0);
                      setLandfallPopoverOpen(false);
                    }}
                    className="h-7 border-white/[0.1] bg-[#0B0F14] px-2 text-[10px] text-[#CBD5E1] hover:bg-white/[0.08]"
                  >
                    10:30 PM Tonight
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLandfallLocalIso(getPhtPresetIso(6, 0, 1));
                      setHourOffset(0);
                      setLandfallPopoverOpen(false);
                    }}
                    className="h-7 border-white/[0.1] bg-[#0B0F14] px-2 text-[10px] text-[#CBD5E1] hover:bg-white/[0.08]"
                  >
                    6:00 AM Tomorrow
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setHourOffset(0);
                      setLandfallPopoverOpen(false);
                    }}
                    className="h-7 border-violet-500/30 bg-violet-500/15 px-2 text-[10px] text-violet-200 hover:bg-violet-500/25"
                  >
                    Jump to Landfall
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="hidden items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#11161D] p-0.5 md:flex">
            <button
              type="button"
              data-testid="sim-export-csv"
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
                const csv = buildSitrepCsv({ zones, horizonHours: 0 });
                triggerFileDownload(`sim-sitrep-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
              }}
              title="Export simulated frame as CSV"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.08] hover:text-[#F3F6FA]"
            >
              <Download className="h-3 w-3 text-emerald-400" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              data-testid="sim-export-md"
              onClick={() => {
                const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
                const frame = simulation.frame;
                const md = buildSitrepMarkdown({
                  zones,
                  title: `Storm Simulator SitRep — ${frame?.preset.name ?? 'Simulated Track'}`,
                  subtitle: `${formatOffsetBadge(simulation.hourOffset)} · ${frame?.eye.phaseLabel ?? 'Active Track'}`,
                  horizonHours: 0,
                  activeUtility,
                  weatherSummary: frame
                    ? {
                        windSpeedKmh: frame.eye.maxWindKmh,
                        windGustKmh: frame.eye.maxGustKmh,
                        rain3hMm: frame.eye.rain3hMm,
                        rain24hMm: frame.eye.rain24hMm,
                        wmoCode: frame.eye.wmoCode,
                        sustainedOutageHours: frame.impact.maxOutageHours,
                        completeness: 1,
                      }
                    : undefined,
                });
                triggerFileDownload(`sim-sitrep-${stamp}.md`, md, 'text/markdown;charset=utf-8');
              }}
              title="Export simulated frame SitRep as Markdown"
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-white/[0.08] hover:text-[#F3F6FA]"
            >
              <span>MD</span>
            </button>
          </div>

          {onToggleFullscreen && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="sim-fullscreen-toggle"
              aria-pressed={isFullscreen}
              onClick={onToggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
              className={`h-8 gap-1.5 border px-2.5 text-xs font-medium transition-colors ${
                isFullscreen
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-white/[0.1] bg-[#11161D] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Main Map Canvas + Collapsible Studio Overlay Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Collapsible Storm Scenario Studio Drawer */}
        <aside
          data-testid="storm-scenario-studio"
          aria-hidden={!studioOpen}
          className={`cockpit-transition absolute inset-y-0 left-0 z-20 flex w-[340px] max-w-[90vw] flex-col border-r border-white/[0.08] bg-[#0E1319]/95 shadow-2xl backdrop-blur-md ${
            studioOpen ? 'translate-x-0 opacity-100' : '-translate-x-full pointer-events-none opacity-0'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5 text-violet-400" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F3F6FA]">
                Storm Scenario Studio
              </h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-testid="close-studio"
              aria-label="Hide Storm Scenario Studio"
              onClick={() => setStudioOpen(false)}
              className="h-7 w-7 text-[#9AA7B8] hover:bg-white/[0.08] hover:text-white"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          </div>

          <ScrollArea className="cockpit-scroll flex-1 px-4 py-3.5">
            <div className="space-y-4">
              {/* Mode Switch: Preset vs Custom */}
              <div>
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                  Scenario Source
                </p>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-white/[0.08] bg-[#0B0F14] p-1">
                  <button
                    type="button"
                    data-testid="sim-mode-preset"
                    onClick={() => {
                      if (isCustom) setTrackId(STORM_TRACK_PRESETS[0]!.id);
                    }}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      !isCustom
                        ? 'bg-violet-600 text-white'
                        : 'text-[#9AA7B8] hover:text-[#F3F6FA]'
                    }`}
                  >
                    Preset Tracks
                  </button>
                  <button
                    type="button"
                    data-testid="sim-mode-custom"
                    onClick={() => setTrackId('custom-storm')}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      isCustom
                        ? 'bg-violet-600 text-white'
                        : 'text-[#9AA7B8] hover:text-[#F3F6FA]'
                    }`}
                  >
                    Custom Storm
                  </button>
                </div>
              </div>

              {!isCustom ? (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                    Bicol Historical / Reference Tracks
                  </p>
                  {STORM_TRACK_PRESETS.map((preset) => {
                    const active = trackId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setTrackId(preset.id)}
                        className={`w-full rounded-lg border p-3 text-left transition-colors ${
                          active
                            ? 'border-violet-400/50 bg-violet-500/10'
                            : 'border-white/[0.08] bg-[#11161D] hover:border-white/[0.16]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#F3F6FA]">
                            {preset.shortLabel}
                          </span>
                          <Badge
                            variant="outline"
                            className="font-mono-tabular border-white/10 text-[10px] text-violet-200"
                          >
                            {preset.signalLevel}
                          </Badge>
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-[#9AA7B8]">
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Custom Storm Name */}
                  <div>
                    <label
                      htmlFor="custom-storm-name"
                      className="mb-1.5 block text-[10px] font-semibold uppercase tracking-wider text-[#637184]"
                    >
                      Storm Name
                    </label>
                    <Input
                      id="custom-storm-name"
                      data-testid="custom-storm-name"
                      value={customConfig.name}
                      onChange={(e) => updateCustomConfig({ name: e.target.value })}
                      placeholder="e.g. Typhoon Kristine"
                      className="h-8 border-white/[0.1] bg-[#0B0F14] text-xs text-[#F3F6FA]"
                    />
                  </div>

                  {/* Custom Route Waypoints */}
                  <div className="space-y-2.5">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                      <Navigation className="h-3 w-3 text-violet-400" />
                      <span>Track Trajectory</span>
                    </p>

                    <div className="grid grid-cols-1 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] text-[#9AA7B8]">
                          Entry Corridor (T-12h)
                        </label>
                        <select
                          aria-label="Entry corridor"
                          value={entryId}
                          onChange={(e) => {
                            const wp = BICOL_WAYPOINTS.find((w) => w.id === e.target.value);
                            if (wp) updateCustomConfig({ entryCoordinates: wp.coordinates });
                          }}
                          className="h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0F14] px-2 text-xs text-[#F3F6FA] outline-none focus:border-violet-400"
                        >
                          {BICOL_WAYPOINTS.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#9AA7B8]">
                          Landfall Target (T=0h)
                        </label>
                        <select
                          aria-label="Landfall target"
                          data-testid="custom-landfall-select"
                          value={landfallId}
                          onChange={(e) => {
                            const wp = BICOL_WAYPOINTS.find((w) => w.id === e.target.value);
                            if (wp) updateCustomConfig({ landfallCoordinates: wp.coordinates });
                          }}
                          className="h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0F14] px-2 text-xs text-[#F3F6FA] outline-none focus:border-violet-400"
                        >
                          {BICOL_WAYPOINTS.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#9AA7B8]">
                          Exit Corridor (T+24h)
                        </label>
                        <select
                          aria-label="Exit corridor"
                          value={exitId}
                          onChange={(e) => {
                            const wp = BICOL_WAYPOINTS.find((w) => w.id === e.target.value);
                            if (wp) updateCustomConfig({ exitCoordinates: wp.coordinates });
                          }}
                          className="h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0F14] px-2 text-xs text-[#F3F6FA] outline-none focus:border-violet-400"
                        >
                          {BICOL_WAYPOINTS.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Strength & Intensity Sliders */}
                  <div className="space-y-3">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                      <Flame className="h-3 w-3 text-amber-400" />
                      <span>Storm Strength</span>
                    </p>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#CBD5E1]">Peak Sustained Wind</span>
                        <span className="font-mono-tabular font-semibold text-amber-300">
                          {customConfig.peakWindKmh} km/h ({customSignal})
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Peak sustained wind"
                        min={50}
                        max={240}
                        step={5}
                        value={customConfig.peakWindKmh}
                        onChange={(e) => {
                          const wind = Number(e.target.value);
                          updateCustomConfig({
                            peakWindKmh: wind,
                            peakGustKmh: Math.max(customConfig.peakGustKmh, Math.round(wind * 1.22)),
                          });
                        }}
                        className="h-1.5 w-full cursor-pointer accent-amber-400"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="text-[#CBD5E1]">Peak Wind Gusts</span>
                        <span className="font-mono-tabular font-semibold text-rose-300">
                          {customConfig.peakGustKmh} km/h
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Peak wind gusts"
                        data-testid="custom-gust-slider"
                        min={65}
                        max={300}
                        step={5}
                        value={customConfig.peakGustKmh}
                        onChange={(e) => updateCustomConfig({ peakGustKmh: Number(e.target.value) })}
                        className="h-1.5 w-full cursor-pointer accent-rose-400"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="flex items-center gap-1 text-[#CBD5E1]">
                          <CloudRain className="h-3 w-3 text-sky-400" />
                          24h Rainfall Volume
                        </span>
                        <span className="font-mono-tabular font-semibold text-sky-300">
                          {customConfig.peakRain24hMm} mm
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="24 hour rainfall volume"
                        data-testid="custom-rain-slider"
                        min={20}
                        max={450}
                        step={10}
                        value={customConfig.peakRain24hMm}
                        onChange={(e) =>
                          updateCustomConfig({ peakRain24hMm: Number(e.target.value) })
                        }
                        className="h-1.5 w-full cursor-pointer accent-sky-400"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex justify-between text-[11px]">
                        <span className="flex items-center gap-1 text-[#CBD5E1]">
                          <Compass className="h-3 w-3 text-violet-400" />
                          Eyewall Radius
                        </span>
                        <span className="font-mono-tabular font-semibold text-violet-300">
                          {customConfig.eyewallRadiusKm} km
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Eyewall radius"
                        min={18}
                        max={65}
                        step={2}
                        value={customConfig.eyewallRadiusKm}
                        onChange={(e) =>
                          updateCustomConfig({ eyewallRadiusKm: Number(e.target.value) })
                        }
                        className="h-1.5 w-full cursor-pointer accent-violet-400"
                      />
                    </div>
                  </div>
                </div>
              )}

              <Separator className="bg-white/[0.06]" />

              {/* Philippine Standard Time (PHT) Anchor */}
              <div className="space-y-2 rounded-lg border border-emerald-500/20 bg-emerald-950/15 p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  <Clock className="h-3 w-3" />
                  <span>Philippine Time (PHT · UTC+8)</span>
                </p>

                <div>
                  <label
                    htmlFor="sim-landfall-time"
                    className="mb-1 block text-[11px] text-[#9AA7B8]"
                  >
                    Landfall Date & Time (T=0h)
                  </label>
                  <input
                    id="sim-landfall-time"
                    data-testid="sim-landfall-time"
                    type="datetime-local"
                    value={landfallLocalIso}
                    onChange={(e) => {
                      if (e.target.value) setLandfallLocalIso(e.target.value);
                    }}
                    className="font-mono-tabular h-8 w-full rounded-md border border-white/[0.1] bg-[#0B0F14] px-2.5 text-xs text-[#F3F6FA] outline-none focus:border-violet-400"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLandfallLocalIso(getPhtPresetIso(22, 30, 0));
                      setHourOffset(0);
                    }}
                    className="h-7 border-white/[0.1] bg-[#0B0F14] px-2 text-[10px] text-[#CBD5E1] hover:bg-white/[0.08]"
                  >
                    10:30 PM Tonight
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLandfallLocalIso(getPhtPresetIso(6, 0, 1));
                      setHourOffset(0);
                    }}
                    className="h-7 border-white/[0.1] bg-[#0B0F14] px-2 text-[10px] text-[#CBD5E1] hover:bg-white/[0.08]"
                  >
                    6:00 AM Tomorrow
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setHourOffset(0)}
                    className="h-7 border-violet-500/30 bg-violet-500/10 px-2 text-[10px] text-violet-200 hover:bg-violet-500/20"
                  >
                    Jump to Landfall
                  </Button>
                </div>
              </div>
            </div>
          </ScrollArea>
        </aside>

        {/* Full-Width Map Canvas */}
        <MapCanvas
          geojson={geojson}
          provincesGeoJson={provincesGeoJson}
          zones={zones}
          activeUtility={activeUtility}
          horizonHours={0}
          selectedSlug={selectedSlug}
          activeProvince={activeProvince}
          zoomFocusNonce={zoomFocusNonce}
          stormOverlay={stormOverlay}
          leftInset={studioOpen}
          onSelectProvince={onSelectProvince}
          onSelectZone={onSelectZone}
        />
      </div>

      {/* Streamlined Bottom Timeline Player */}
      <SimulationPlayer simulation={simulation} hideExit inSimulator />
    </div>
  );
}
