'use client';

import { useMemo } from 'react';
import {
  Clock,
  CloudRain,
  Compass,
  Droplets,
  Flame,
  Navigation,
  Sliders,
  Wifi,
  Wind,
  Zap,
} from 'lucide-react';
import type { UtilityType, ZoneRiskSnapshot } from '@usp/core';
import {
  BICOL_WAYPOINTS,
  getPagasaSignalLabel,
  STORM_TRACK_PRESETS,
} from '@usp/core/simulation';
import type { StormSimulationController } from '@/hooks/useStormSimulation';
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
  onSelectProvince: (province: string) => void;
  onSelectZone: (slug: string) => void;
}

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
  onSelectProvince,
  onSelectZone,
}: StormSimulatorViewProps) {
  const {
    trackId,
    isCustom,
    customConfig,
    landfallLocalIso,
    phtDisplay,
    frame,
    setTrackId,
    setHourOffset,
    setLandfallLocalIso,
    updateCustomConfig,
  } = simulation;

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

  return (
    <div
      data-testid="storm-simulator-view"
      className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row"
    >
      {/* Left Builder & PHT Schedule Panel */}
      <aside className="flex w-full shrink-0 flex-col border-b border-white/[0.08] bg-[#0E1319] lg:w-[372px] lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-violet-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F3F6FA]">
              Storm Scenario Studio
            </h2>
          </div>
          <Badge className="border-violet-400/30 bg-violet-500/15 font-mono-tabular text-[10px] text-violet-200">
            {isCustom ? customSignal : simulation.activePreset.signalLevel}
          </Badge>
        </div>

        <ScrollArea className="max-h-[42vh] flex-1 px-4 py-4 lg:max-h-none">
          <div className="space-y-5">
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
                      onChange={(e) => updateCustomConfig({ peakRain24hMm: Number(e.target.value) })}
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
                      onChange={(e) => updateCustomConfig({ eyewallRadiusKm: Number(e.target.value) })}
                      className="h-1.5 w-full cursor-pointer accent-violet-400"
                    />
                  </div>
                </div>
              </div>
            )}

            <Separator className="bg-white/[0.06]" />

            {/* Philippine Standard Time (PHT) Anchor */}
            <div className="space-y-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#637184]">
                <Clock className="h-3 w-3 text-emerald-400" />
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

            {/* Live PHT Impact Snapshot Card */}
            {frame && (
              <div className="rounded-xl border border-violet-500/25 bg-[#11161D] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                    Status at {phtDisplay.fullLabel}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#F8FAFC]">
                    Avg {frame.impact.avgCompositeScore}/100
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#9AA7B8]">{frame.eye.phaseLabel}</p>
                <div className="font-mono-tabular mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
                  <div className="flex items-center gap-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 text-sky-300">
                    <Wind className="h-3.5 w-3.5" />
                    <span>{frame.impact.peakZoneGustKmh} km/h</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 text-amber-300">
                    <Zap className="h-3.5 w-3.5" />
                    <span>{frame.impact.powerHighCritCount} Power</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 text-cyan-300">
                    <Droplets className="h-3.5 w-3.5" />
                    <span>{frame.impact.waterHighCritCount} Water</span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 text-purple-300">
                    <Wifi className="h-3.5 w-3.5" />
                    <span>{frame.impact.internetHighCritCount} Telco</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </ScrollArea>
      </aside>

      {/* Right Live Simulation Map + Timeline Player */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="relative flex-1 overflow-hidden">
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
            onSelectProvince={onSelectProvince}
            onSelectZone={onSelectZone}
          />
        </div>
        <SimulationPlayer simulation={simulation} hideExit />
      </div>
    </div>
  );
}
