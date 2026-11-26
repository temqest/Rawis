'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Droplets,
  Info,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { BriefingResponse, LatestRiskResponse, ZoneRiskSnapshot } from '@usp/core';
import {
  getTierForScore,
  scaleScoreForHorizon,
  TIER_COLORS,
  type ForecastHorizonHours,
} from '@/lib/theme';

interface InspectorDrawerProps {
  run: LatestRiskResponse;
  zone: ZoneRiskSnapshot | null;
  horizonHours?: ForecastHorizonHours;
  onClose: () => void;
}

export function InspectorDrawer({
  run,
  zone,
  horizonHours = 0,
  onClose,
}: InspectorDrawerProps) {
  const [briefing, setBriefing] = useState<BriefingResponse | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);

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

  if (!zone) return null;

  const compositeScore = scaleScoreForHorizon(zone.scores.composite, horizonHours);
  const compositeTier = getTierForScore(compositeScore);
  const compositeTheme = TIER_COLORS[compositeTier];

  return (
    <aside
      aria-label={`Zone inspector for ${zone.name}`}
      data-testid="inspector-drawer"
      className="glass-panel cockpit-transition fixed z-30 flex flex-col overflow-hidden rounded-t-2xl sm:rounded-xl
                 bottom-0 left-0 right-0 max-h-[78dvh]
                 sm:bottom-16 sm:left-auto sm:right-4 sm:top-16 sm:max-h-none sm:w-[390px]"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-white/[0.08] px-5 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="truncate text-[15px] font-semibold tracking-tight text-[#F3F6FA]">
              Brgy. {zone.name}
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
          <p className="mt-1 font-mono-tabular text-[11px] text-[#9AA7B8]">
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
        {/* 3-Utility Breakdown */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { key: 'power' as const, label: 'Power', Icon: Zap, accent: 'text-amber-400' },
            { key: 'water' as const, label: 'Water', Icon: Droplets, accent: 'text-sky-400' },
            { key: 'internet' as const, label: 'Internet', Icon: Wifi, accent: 'text-indigo-400' },
          ].map(({ key, label, Icon, accent }) => {
            const score = scaleScoreForHorizon(zone.scores[key], horizonHours);
            const tier = getTierForScore(score);
            const t = TIER_COLORS[tier];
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
                    {score}
                  </span>
                  <span className="text-[10px] font-medium uppercase" style={{ color: t.text }}>
                    {t.label}
                  </span>
                </div>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="bar-transition h-full rounded-full"
                    style={{ width: `${score}%`, backgroundColor: t.fill }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* Cascading Dependency Chain */}
        <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3.5">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA7B8]">
            Cascading Dependency Chain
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
            <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-indigo-300">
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
              <p className="mb-1 text-[11px] font-medium text-indigo-300/90">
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
