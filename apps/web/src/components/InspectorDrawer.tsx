'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Droplets,
  Info,
  MapPin,
  RotateCcw,
  Sliders,
  Wifi,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { clamp, deriveZoneWeather, scoreZone } from '@usp/core/scoring';
import type {
  BriefingResponse,
  LatestRiskResponse,
  UtilityType,
  ZoneProfile,
  ZoneRiskSnapshot,
} from '@usp/core';
import {
  getTierForScore,
  getUtilityScoreColor,
  scaleScoreForHorizon,
  TIER_COLORS,
  UTILITY_PALETTES,
  type ForecastHorizonHours,
} from '@/lib/theme';
import { buildMicroSectorsForFeature, type GeoFeature } from '@/lib/microGrid';

interface InspectorDrawerProps {
  run: LatestRiskResponse;
  zone: ZoneRiskSnapshot | null;
  zoneProfile?: ZoneProfile | null;
  feature?: GeoFeature | null;
  activeUtility?: UtilityType;
  horizonHours?: ForecastHorizonHours;
  onZoomToDetail?: (slug: string) => void;
  onClose: () => void;
}

export function InspectorDrawer({
  run,
  zone,
  zoneProfile,
  feature,
  activeUtility = 'composite',
  horizonHours = 0,
  onZoomToDetail,
  onClose,
}: InspectorDrawerProps) {
  const [briefing, setBriefing] = useState<BriefingResponse | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);
  const [whatIfOpen, setWhatIfOpen] = useState(false);
  const [backupBoostPct, setBackupBoostPct] = useState(0);
  const [pumpDecouplePct, setPumpDecouplePct] = useState(0);
  const [canopyClearPct, setCanopyClearPct] = useState(0);

  useEffect(() => {
    setBackupBoostPct(0);
    setPumpDecouplePct(0);
    setCanopyClearPct(0);
  }, [zone?.slug]);

  useEffect(() => {
    if (!zone) {
      setBriefing(null);
      return;
    }
    let cancelled = false;
    setLoadingBriefing(true);
    const params = new URLSearchParams({ zone: zone.slug });
    if (run.mode === 'scenario' && run.scenarioSlug) {
      params.set('scenario', run.scenarioSlug);
    }
    fetch(`/api/briefing?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: BriefingResponse | null) => {
        if (!cancelled) setBriefing(data);
      })
      .catch(() => {
        if (!cancelled) setBriefing(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingBriefing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [zone, run.mode, run.scenarioSlug]);

  const microStats = useMemo(() => {
    if (!zone || !feature) return null;
    const sectors = buildMicroSectorsForFeature(feature, zone, activeUtility, horizonHours);
    if (sectors.length === 0) return null;
    const sorted = [...sectors].sort(
      (a, b) => b.properties.activeScore - a.properties.activeScore
    );
    const highest = sorted[0]!;
    const lowest = sorted[sorted.length - 1]!;
    return {
      count: sectors.length,
      highest,
      lowest,
      spread: highest.properties.activeScore - lowest.properties.activeScore,
    };
  }, [zone, feature, activeUtility, horizonHours]);

  const hasWhatIf = backupBoostPct > 0 || pumpDecouplePct > 0 || canopyClearPct > 0;

  const mitigatedZone = useMemo(() => {
    if (!zone || !zoneProfile || !hasWhatIf) return null;
    const adjustedProfile: ZoneProfile = {
      ...zoneProfile,
      backupMitigation: clamp(zoneProfile.backupMitigation + backupBoostPct / 100, 0, 1),
      pumpPowerDependency: clamp(zoneProfile.pumpPowerDependency - pumpDecouplePct / 100, 0, 1),
      canopyExposure: clamp(zoneProfile.canopyExposure - canopyClearPct / 100, 0, 1),
    };
    const zoneWeather = deriveZoneWeather(adjustedProfile, run.weatherSummary, run.scenarioSlug);
    return scoreZone(adjustedProfile, zoneWeather, zone.confidence);
  }, [zone, zoneProfile, hasWhatIf, backupBoostPct, pumpDecouplePct, canopyClearPct, run.weatherSummary, run.scenarioSlug]);

  if (!zone) return null;

  const compositeScore = scaleScoreForHorizon(zone.scores.composite, horizonHours);
  const compositeTier = getTierForScore(compositeScore);
  const compositeTheme = TIER_COLORS[compositeTier];
  const areaPrefix = zone.zoneKind === 'barangay' ? 'Brgy. ' : '';
  const locationLine = [
    zone.zoneKind === 'barangay' ? zone.municipality ?? 'Naga City' : null,
    zone.province ?? 'Bicol',
    zone.electricCoop,
    zone.waterDistrict,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <aside
      aria-label={`Zone inspector for ${zone.name}`}
      data-testid="inspector-drawer"
      className="glass-panel cockpit-transition fixed z-30 flex flex-col overflow-hidden rounded-t-2xl sm:rounded-xl
                 bottom-0 left-0 right-0 max-h-[72dvh]
                 sm:bottom-12 sm:left-auto sm:right-4 sm:top-24 sm:max-h-none sm:w-[390px]"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-white/[0.08] px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-[#F3F6FA]">
              {areaPrefix}
              {zone.name}
            </h2>
            <span
              className="font-mono-tabular shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider"
              style={{
                backgroundColor: compositeTheme.badgeBg,
                color: compositeTheme.text,
                border: `1px solid ${compositeTheme.border}`,
              }}
            >
              {compositeTheme.label} · {compositeScore}
            </span>
          </div>
          <p className="mt-1 flex items-center gap-1.5 truncate font-mono-tabular text-[11px] text-[#9AA7B8]">
            <MapPin className="h-3 w-3 shrink-0 text-[#637184]" />
            <span className="truncate">{locationLine}</span>
          </p>
          <p className="mt-0.5 font-mono-tabular text-[10px] text-[#637184]">
            Feeder {zone.feederGroup} · Confidence {zone.confidence.tier.toUpperCase()} (
            {Math.round(zone.confidence.score * 100)}%)
            {horizonHours > 0 ? ` · +${horizonHours}h` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-lg p-1.5 text-[#9AA7B8] transition-colors hover:bg-white/[0.06] hover:text-[#F3F6FA]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="cockpit-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {onZoomToDetail && (
          <button
            type="button"
            data-testid="zoom-to-detail-btn"
            onClick={() => onZoomToDetail(zone.slug)}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-500/20"
          >
            <ZoomIn className="h-3.5 w-3.5" />
            <span>Zoom In to Sub-Area Micro-Sectors &amp; Assets</span>
          </button>
        )}

        {/* 3-Utility Breakdown */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { key: 'power' as const, label: 'Power', Icon: Zap, accent: 'text-amber-400' },
            { key: 'water' as const, label: 'Water', Icon: Droplets, accent: 'text-sky-400' },
            { key: 'internet' as const, label: 'Internet', Icon: Wifi, accent: 'text-violet-400' },
          ].map(({ key, label, Icon, accent }) => {
            const score = scaleScoreForHorizon(zone.scores[key], horizonHours);
            const mitigatedScore = mitigatedZone
              ? scaleScoreForHorizon(mitigatedZone.scores[key], horizonHours)
              : null;
            const delta = mitigatedScore !== null ? mitigatedScore - score : 0;
            const displayScore = mitigatedScore ?? score;
            const tier = getTierForScore(displayScore);
            const t = TIER_COLORS[tier];
            const barColor = getUtilityScoreColor(key, displayScore);
            return (
              <div
                key={key}
                className="rounded-lg border border-white/[0.08] bg-white/[0.025] p-3"
              >
                <div className="flex items-center justify-between text-[11px] text-[#9AA7B8]">
                  <span>{label}</span>
                  <Icon className={`h-3.5 w-3.5 ${accent}`} />
                </div>
                <div className="mt-1.5 flex items-baseline justify-between">
                  <span className="font-mono-tabular text-xl font-semibold text-[#F3F6FA]">
                    {displayScore}
                    {delta !== 0 && (
                      <span
                        className={`ml-1 text-[10px] font-medium ${
                          delta < 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}
                  </span>
                  <span className="text-[10px] font-medium uppercase" style={{ color: t.text }}>
                    {t.label}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="bar-transition h-full rounded-full"
                    style={{ width: `${displayScore}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* What-If Mitigation Simulator */}
        {zoneProfile && (
          <div
            data-testid="what-if-mitigation"
            className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5"
          >
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setWhatIfOpen((prev) => !prev)}
                className="flex items-center gap-2 text-left text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8] hover:text-[#F3F6FA]"
              >
                <Sliders className="h-3.5 w-3.5 text-emerald-400" />
                <span>What-If Mitigation</span>
                {hasWhatIf && mitigatedZone && (
                  <span className="font-mono-tabular rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    Composite {scaleScoreForHorizon(mitigatedZone.scores.composite, horizonHours) - compositeScore} pts
                  </span>
                )}
              </button>
              <div className="flex items-center gap-2">
                {hasWhatIf && (
                  <button
                    type="button"
                    onClick={() => {
                      setBackupBoostPct(0);
                      setPumpDecouplePct(0);
                      setCanopyClearPct(0);
                    }}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#9AA7B8] hover:bg-white/[0.06] hover:text-[#F3F6FA]"
                    title="Reset mitigation parameters"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setWhatIfOpen((prev) => !prev)}
                  className="text-[10px] font-medium text-sky-300 hover:text-sky-200"
                >
                  {whatIfOpen ? 'Hide' : 'Simulate'}
                </button>
              </div>
            </div>

            {whatIfOpen && (
              <div className="mt-3 space-y-3 border-t border-white/[0.07] pt-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#CBD5E1]">Mobile Generator / Backup Boost</span>
                    <span className="font-mono-tabular text-emerald-300">+{backupBoostPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={5}
                    value={backupBoostPct}
                    onChange={(e) => setBackupBoostPct(Number(e.target.value))}
                    aria-label="Mobile Generator Backup Boost"
                    className="h-1.5 w-full cursor-pointer accent-emerald-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#CBD5E1]">Dedicated Pump Power Decoupling</span>
                    <span className="font-mono-tabular text-sky-300">-{pumpDecouplePct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={35}
                    step={5}
                    value={pumpDecouplePct}
                    onChange={(e) => setPumpDecouplePct(Number(e.target.value))}
                    aria-label="Dedicated Pump Power Decoupling"
                    className="h-1.5 w-full cursor-pointer accent-sky-400"
                  />
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="text-[#CBD5E1]">Pre-Storm Canopy Clearing</span>
                    <span className="font-mono-tabular text-amber-300">-{canopyClearPct}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    step={5}
                    value={canopyClearPct}
                    onChange={(e) => setCanopyClearPct(Number(e.target.value))}
                    aria-label="Pre-Storm Canopy Clearing"
                    className="h-1.5 w-full cursor-pointer accent-amber-400"
                  />
                </div>
                {mitigatedZone && (
                  <div className="flex items-center justify-between rounded bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
                    <span>Projected Composite Risk</span>
                    <span className="font-mono-tabular font-semibold">
                      {compositeScore} → {scaleScoreForHorizon(mitigatedZone.scores.composite, horizonHours)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Intra-Area Micro-Sector Variance */}
        {microStats && (
          <div
            data-testid="intra-area-variance"
            className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
                Intra-Area Variance ({microStats.count} sectors)
              </h3>
              <span
                className="font-mono-tabular text-[11px] font-semibold"
                style={{ color: UTILITY_PALETTES[activeUtility].accent }}
              >
                Δ {microStats.spread} pts spread
              </span>
            </div>
            <div className="mt-2.5 space-y-2 text-xs">
              <div className="flex items-center justify-between rounded bg-white/[0.03] px-2.5 py-1.5">
                <div className="min-w-0 pr-2">
                  <span className="block text-[10px] uppercase text-[#637184]">Hotspot Sector</span>
                  <span className="truncate text-[#F3F6FA]">
                    {microStats.highest.properties.sectorLabel}
                  </span>
                </div>
                <span
                  className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#F3F6FA]"
                  style={{ backgroundColor: microStats.highest.properties.fillColor }}
                >
                  {microStats.highest.properties.activeScore}/100
                </span>
              </div>
              <div className="flex items-center justify-between rounded bg-white/[0.03] px-2.5 py-1.5">
                <div className="min-w-0 pr-2">
                  <span className="block text-[10px] uppercase text-[#637184]">Lowest Exposure</span>
                  <span className="truncate text-[#CBD5E1]">
                    {microStats.lowest.properties.sectorLabel}
                  </span>
                </div>
                <span
                  className="font-mono-tabular shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#F3F6FA]"
                  style={{ backgroundColor: microStats.lowest.properties.fillColor }}
                >
                  {microStats.lowest.properties.activeScore}/100
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Cascading Dependency Breakdown */}
        <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
            Cascading Dependency Breakdown
          </h3>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#CBD5E1]">
            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-amber-300">
              Grid power loss
            </span>
            <ArrowRight className="h-3 w-3 text-[#637184]" />
            <span className="rounded bg-sky-500/10 px-1.5 py-0.5 text-sky-300">
              Electric water pump
            </span>
            <ArrowRight className="h-3 w-3 text-[#637184]" />
            <span className="rounded bg-violet-500/10 px-1.5 py-0.5 text-violet-300">
              Cell tower battery
            </span>
          </div>

          <div className="mt-3 space-y-2.5 text-xs">
            <div>
              <p className="mb-1 text-[11px] font-medium text-sky-300/90">
                Water Disruption Drivers
              </p>
              {zone.cascades.water.map((c, idx) => (
                <div key={idx} className="flex items-center justify-between py-0.5 text-[#CBD5E1]">
                  <span className="truncate pr-2">{c.label}</span>
                  <span className="font-mono-tabular text-[#F3F6FA]">+{c.points} pts</span>
                </div>
              ))}
            </div>
            <div className="border-t border-white/[0.07] pt-2.5">
              <p className="mb-1 text-[11px] font-medium text-violet-300/90">
                Connectivity Disruption Drivers
              </p>
              {zone.cascades.internet.map((c, idx) => (
                <div key={idx} className="flex items-center justify-between py-0.5 text-[#CBD5E1]">
                  <span className="truncate pr-2">{c.label}</span>
                  <span className="font-mono-tabular text-[#F3F6FA]">+{c.points} pts</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Primary Hazard Contributors */}
        <div>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
            Primary Hazard Contributors
          </h3>
          <div className="space-y-2.5">
            {zone.topDrivers.map((d) => (
              <div key={d.factor}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-[#CBD5E1]">{d.factor}</span>
                  <span className="font-mono-tabular text-[#9AA7B8]">{d.impact}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className="bar-transition h-full rounded-full bg-amber-500/80"
                    style={{ width: `${Math.min(100, d.impact)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Operational Briefing */}
        <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
              Operational Summary
            </span>
            {briefing && (
              <span className="font-mono-tabular text-[10px] text-[#637184]">
                {briefing.generator === 'llm' ? 'bounded-ai' : 'deterministic'}
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-[#E2E8F0]">
            {loadingBriefing
              ? 'Generating zone summary...'
              : briefing?.summaryText ?? 'Select a zone to inspect risk drivers.'}
          </p>
        </div>

        {/* Model Confidence & Disclaimer Footer */}
        <div
          data-testid="inspector-disclaimer"
          className="flex items-start gap-2 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] p-3 text-[11px] leading-snug text-amber-200/90"
        >
          {run.stale ? (
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          ) : (
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
          )}
          <span>{run.disclaimer}</span>
        </div>
      </div>
    </aside>
  );
}
