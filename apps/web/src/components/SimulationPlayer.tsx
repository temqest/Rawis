'use client';

import {
  Clock,
  Droplets,
  Gauge,
  Pause,
  Play,
  RotateCcw,
  Wifi,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import {
  SIM_MAX_HOUR,
  SIM_MIN_HOUR,
  STORM_TRACK_PRESETS,
} from '@usp/core/simulation';
import type { StormSimulationController } from '@/hooks/useStormSimulation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface SimulationPlayerProps {
  simulation: StormSimulationController;
  hideExit?: boolean;
  inSimulator?: boolean;
}

const TIMELINE_TICKS = [
  { hour: -12, label: 'T-12h', responsiveClass: '' },
  { hour: -6, label: 'T-6h', responsiveClass: 'hidden sm:inline-flex' },
  { hour: 0, label: 'Landfall (0h)', responsiveClass: '', isLandfall: true },
  { hour: 6, label: 'T+6h', responsiveClass: 'hidden sm:inline-flex' },
  { hour: 12, label: 'T+12h', responsiveClass: 'hidden md:inline-flex' },
  { hour: 24, label: 'T+24h', responsiveClass: '' },
] as const;

function formatHourOffset(hour: number): string {
  const rounded = Math.round(hour * 10) / 10;
  if (Math.abs(rounded) < 0.05) return 'T+0h (LANDFALL)';
  const sign = rounded > 0 ? '+' : '';
  return `T${sign}${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}h`;
}

export function SimulationPlayer({
  simulation,
  hideExit = false,
  inSimulator = false,
}: SimulationPlayerProps) {
  const {
    frame,
    trackId,
    isCustom,
    activePreset,
    phtDisplay,
    hourOffset,
    isPlaying,
    speed,
    togglePlay,
    resetTimeline,
    cycleSpeed,
    setTrackId,
    setHourOffset,
    stopSimulation,
  } = simulation;

  if (!frame) return null;

  const { eye, impact } = frame;

  return (
    <div
      data-testid="simulation-player"
      className="glass-panel border-t border-violet-500/25 bg-[#0E1319]/95 px-4 py-2.5 text-xs shadow-2xl backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-[1440px] flex-col gap-2">
        {/* Top Row: Track Selector, Phase, Live Impact Counters, Close */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="border-violet-400/30 bg-violet-500/15 text-[10px] font-semibold uppercase tracking-wider text-violet-200">
              {activePreset.signalLevel}
            </Badge>
            {inSimulator ? (
              <span className="text-xs font-semibold text-[#F3F6FA]">
                {activePreset.shortLabel}
              </span>
            ) : (
              <select
                aria-label="Select storm track preset"
                data-testid="sim-track-select"
                value={trackId}
                onChange={(e) => setTrackId(e.target.value)}
                className="h-7 rounded-md border border-white/[0.1] bg-[#0B0F14] px-2 text-xs font-medium text-[#F3F6FA] outline-none focus:border-violet-400"
              >
                {STORM_TRACK_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
                <option value="custom-storm">
                  {isCustom ? `Custom: ${activePreset.shortLabel}` : 'Custom Storm Builder'}
                </option>
              </select>
            )}
            <span
              data-testid="sim-phase-label"
              className="hidden rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1] sm:inline-block"
            >
              {eye.phaseLabel}
            </span>
          </div>

          {/* Live Impact Ticker */}
          <div className="flex flex-wrap items-center gap-3 font-mono-tabular text-[11px]">
            <span className="flex items-center gap-1 text-sky-300" title="Peak local wind gust">
              <Wind className="h-3.5 w-3.5" />
              <span data-testid="sim-peak-gust">{impact.peakZoneGustKmh} km/h</span>
            </span>
            <span className="flex items-center gap-1 text-amber-300" title="High/Critical Power zones">
              <Zap className="h-3.5 w-3.5" />
              <span data-testid="sim-power-count">
                {impact.powerHighCritCount}/{impact.totalZones}
              </span>
            </span>
            <span className="flex items-center gap-1 text-cyan-300" title="High/Critical Water zones">
              <Droplets className="h-3.5 w-3.5" />
              <span data-testid="sim-water-count">
                {impact.waterHighCritCount}/{impact.totalZones}
              </span>
            </span>
            <span className="flex items-center gap-1 text-purple-300" title="High/Critical Internet zones">
              <Wifi className="h-3.5 w-3.5" />
              <span data-testid="sim-internet-count">
                {impact.internetHighCritCount}/{impact.totalZones}
              </span>
            </span>
            {!hideExit && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-testid="sim-exit"
                onClick={stopSimulation}
                className="h-7 gap-1 px-2 text-[11px] text-[#9AA7B8] hover:bg-white/[0.08] hover:text-[#F8FAFC]"
              >
                <X className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Exit</span>
              </Button>
            )}
          </div>
        </div>

        {/* Bottom Row: Transport Controls + Scrubber + PHT Clock */}
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              data-testid="sim-play-pause"
              onClick={togglePlay}
              className="h-8 gap-1.5 bg-violet-600 px-3 text-xs font-semibold text-white hover:bg-violet-500"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>Play</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="sim-reset"
              aria-label="Reset timeline"
              onClick={resetTimeline}
              className="h-8 w-8 border-white/[0.1] bg-[#0B0F14] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="sim-speed"
              onClick={cycleSpeed}
              className="font-mono-tabular h-8 gap-1 border-white/[0.1] bg-[#0B0F14] px-2 text-[11px] text-[#CBD5E1] hover:bg-white/[0.08] hover:text-white"
            >
              <Gauge className="h-3 w-3 text-violet-300" />
              <span>{speed}x</span>
            </Button>
          </div>

          <div className="flex flex-1 flex-col gap-1">
            <input
              type="range"
              aria-label="Storm simulation timeline scrubber"
              data-testid="sim-scrubber"
              min={SIM_MIN_HOUR}
              max={SIM_MAX_HOUR}
              step={0.25}
              value={hourOffset}
              onChange={(e) => setHourOffset(Number(e.target.value))}
              className="h-1.5 w-full cursor-pointer accent-violet-500"
            />
            <div className="font-mono-tabular flex justify-between text-[10px] text-[#637184]">
              {TIMELINE_TICKS.map((tick) => {
                const isActive = Math.abs(hourOffset - tick.hour) < 0.5;
                return (
                  <button
                    key={tick.hour}
                    type="button"
                    data-testid={`sim-tick-${tick.hour}`}
                    onClick={() => setHourOffset(tick.hour)}
                    className={`${tick.responsiveClass} cursor-pointer rounded px-1 py-0.5 transition-colors hover:bg-white/[0.08] hover:text-[#F8FAFC] ${
                      isActive
                        ? 'bg-violet-500/20 font-semibold text-violet-200'
                        : 'isLandfall' in tick && tick.isLandfall
                        ? 'font-semibold text-violet-300'
                        : 'text-[#637184]'
                    }`}
                  >
                    {tick.label}
                  </button>
                );
              })}
            </div>
          </div>

          {!inSimulator && (
            <div className="flex shrink-0 flex-col items-end gap-0.5 rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-1">
              <div
                data-testid="sim-pht-readout"
                className="font-mono-tabular flex items-center gap-1 text-xs font-semibold text-[#F8FAFC]"
              >
                <Clock className="h-3 w-3 text-violet-300" />
                <span>{phtDisplay.fullLabel}</span>
              </div>
              <div
                data-testid="sim-time-readout"
                className="font-mono-tabular text-[10px] font-medium text-violet-300"
              >
                {formatHourOffset(hourOffset)}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
