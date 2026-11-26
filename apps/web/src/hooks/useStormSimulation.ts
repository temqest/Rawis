'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ZoneProfile } from '@usp/core';
import {
  BICOL_WAYPOINTS,
  buildCustomStormPreset,
  formatPhtTime,
  SIM_MAX_HOUR,
  SIM_MIN_HOUR,
  simulateStormFrame,
  STORM_TRACK_PRESETS,
  type CustomStormConfig,
  type PhtTimeDisplay,
  type StormSimulationFrame,
  type StormTrackPreset,
} from '@usp/core/simulation';

export type PlaybackSpeed = 1 | 2 | 4;

const DEFAULT_CUSTOM_CONFIG: CustomStormConfig = {
  name: 'Custom Typhoon Bicol',
  entryCoordinates: BICOL_WAYPOINTS[0]!.coordinates, // Philippine Sea (East)
  landfallCoordinates: BICOL_WAYPOINTS[3]!.coordinates, // Naga City
  exitCoordinates: BICOL_WAYPOINTS[9]!.coordinates, // Luzon Exit
  peakWindKmh: 165,
  peakGustKmh: 205,
  peakRain24hMm: 220,
  eyewallRadiusKm: 34,
};

function getDefaultPhtLandfallIso(): string {
  const nowPht = new Date(Date.now() + 8 * 3600_000);
  const y = nowPht.getUTCFullYear();
  const m = String(nowPht.getUTCMonth() + 1).padStart(2, '0');
  const d = String(nowPht.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}T22:30`;
}

export interface StormSimulationController {
  enabled: boolean;
  trackId: string;
  isCustom: boolean;
  customConfig: CustomStormConfig;
  landfallLocalIso: string;
  phtDisplay: PhtTimeDisplay;
  activePreset: StormTrackPreset;
  hourOffset: number;
  isPlaying: boolean;
  speed: PlaybackSpeed;
  frame: StormSimulationFrame | null;
  startSimulation: () => void;
  stopSimulation: () => void;
  togglePlay: () => void;
  resetTimeline: () => void;
  cycleSpeed: () => void;
  setTrackId: (id: string) => void;
  setHourOffset: (hour: number) => void;
  setLandfallLocalIso: (iso: string) => void;
  updateCustomConfig: (patch: Partial<CustomStormConfig>) => void;
}

export function useStormSimulation(zoneProfiles: ZoneProfile[]): StormSimulationController {
  const [enabled, setEnabled] = useState(false);
  const [trackId, setTrackIdState] = useState<string>(STORM_TRACK_PRESETS[0]!.id);
  const [customConfig, setCustomConfig] = useState<CustomStormConfig>(DEFAULT_CUSTOM_CONFIG);
  const [landfallLocalIso, setLandfallLocalIso] = useState<string>(getDefaultPhtLandfallIso);
  const [hourOffset, setHourOffsetState] = useState<number>(SIM_MIN_HOUR);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);

  const isCustom = trackId === 'custom-storm';

  const activePreset = useMemo(() => {
    if (isCustom) {
      return buildCustomStormPreset(customConfig);
    }
    return STORM_TRACK_PRESETS.find((p) => p.id === trackId) ?? STORM_TRACK_PRESETS[0]!;
  }, [isCustom, customConfig, trackId]);

  const phtDisplay = useMemo(
    () => formatPhtTime(landfallLocalIso, hourOffset),
    [landfallLocalIso, hourOffset]
  );

  useEffect(() => {
    if (!enabled || !isPlaying) return;

    const tickMs = 250;
    const stepHours = 0.25 * speed;

    const id = setInterval(() => {
      setHourOffsetState((prev) => {
        const next = prev + stepHours;
        if (next >= SIM_MAX_HOUR) {
          setIsPlaying(false);
          return SIM_MAX_HOUR;
        }
        return Number(next.toFixed(2));
      });
    }, tickMs);

    return () => clearInterval(id);
  }, [enabled, isPlaying, speed]);

  const frame = useMemo(() => {
    if (!enabled || zoneProfiles.length === 0) return null;
    return simulateStormFrame(zoneProfiles, activePreset, hourOffset);
  }, [enabled, zoneProfiles, activePreset, hourOffset]);

  const startSimulation = useCallback(() => {
    setEnabled(true);
    setIsPlaying(false);
  }, []);

  const stopSimulation = useCallback(() => {
    setIsPlaying(false);
    setEnabled(false);
  }, []);

  const togglePlay = useCallback(() => {
    setHourOffsetState((prev) => (prev >= SIM_MAX_HOUR ? SIM_MIN_HOUR : prev));
    setIsPlaying((p) => !p);
  }, []);

  const resetTimeline = useCallback(() => {
    setIsPlaying(false);
    setHourOffsetState(SIM_MIN_HOUR);
  }, []);

  const cycleSpeed = useCallback(() => {
    setSpeed((prev) => (prev === 1 ? 2 : prev === 2 ? 4 : 1));
  }, []);

  const setTrackId = useCallback((id: string) => {
    setTrackIdState(id);
    setIsPlaying(false);
  }, []);

  const setHourOffset = useCallback((hour: number) => {
    setHourOffsetState(Math.max(SIM_MIN_HOUR, Math.min(SIM_MAX_HOUR, hour)));
  }, []);

  const updateCustomConfig = useCallback((patch: Partial<CustomStormConfig>) => {
    setCustomConfig((prev) => ({ ...prev, ...patch }));
    setTrackIdState('custom-storm');
  }, []);

  return {
    enabled,
    trackId,
    isCustom,
    customConfig,
    landfallLocalIso,
    phtDisplay,
    activePreset,
    hourOffset,
    isPlaying,
    speed,
    frame,
    startSimulation,
    stopSimulation,
    togglePlay,
    resetTimeline,
    cycleSpeed,
    setTrackId,
    setHourOffset,
    setLandfallLocalIso,
    updateCustomConfig,
  };
}
