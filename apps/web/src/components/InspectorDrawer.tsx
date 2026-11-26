'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Droplets,
  Info,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { BriefingResponse, LatestRiskResponse, ZoneRiskSnapshot } from '@usp/core';
import { TIER_COLORS } from '@/lib/theme';

interface InspectorDrawerProps {
  run: LatestRiskResponse;
  zone: ZoneRiskSnapshot | null;
  onClose: () => void;
}

export function InspectorDrawer({ run, zone, onClose }: InspectorDrawerProps) {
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

  const compositeTheme = TIER_COLORS[zone.tiers.composite];

  return (
    <aside
      aria-label={`Zone inspector for ${zone.name}`}
      data-testid="inspector-drawer"
      className="glass-panel drawer-transition fixed z-30 flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl shadow-2xl
                 bottom-0 left-0 right-0 max-h-[78dvh]
                 sm:bottom-4 sm:left-auto sm:right-4 sm:top-20 sm:max-h-none sm:w-[390px]"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-white/10 px-4 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#F3F6FA]">
              Brgy. {zone.name}
            </h2>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider"
              style={{
                backgroundColor: compositeTheme.badgeBg,
                color: compositeTheme.text,
                border: `1px solid ${compositeTheme.border}`,
              }}
            >
              {compositeTheme.label} · {zone.scores.composite}
            </span>
          </div>
          <p className="mt-0.5 font-mono-tabular text-[11px] text-[#9AA7B8]">
            Feeder: {zone.feederGroup} · Confidence: {zone.confidence.tier.toUpperCase()} (
            {Math.round(zone.confidence.score * 100)}%)
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-lg p-1.5 text-[#9AA7B8] transition-colors hover:bg-white/10 hover:text-[#F3F6FA]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
        {/* 3 Utility Tiles */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { key: 'power' as const, label: 'Power', Icon: Zap, accent: 'text-amber-400' },
            { key: 'water' as const, label: 'Water', Icon: Droplets, accent: 'text-sky-400' },
            { key: 'internet' as const, label: 'Internet', Icon: Wifi, accent: 'text-indigo-400' },
          ].map(({ key, label, Icon, accent }) => {
            const score = zone.scores[key];
            const tier = zone.tiers[key];
            const t = TIER_COLORS[tier];
            return (
              <div
                key={key}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-2.5"
              >
                <div className="flex items-center justify-between text-[11px] text-[#9AA7B8]">
                  <span>{label}</span>
                  <Icon className={`h-3.5 w-3.5 ${accent}`} />
                </div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="font-mono-tabular text-xl font-bold text-[#F3F6FA]">
                    {score}
                  </span>
                  <span className="text-[10px] font-medium uppercase" style={{ color: t.text }}>
                    {t.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Cascade Attribution */}
        <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9AA7B8]">
              Cascading Dependency Breakdown
            </h3>
          </div>
          <div className="space-y-2 text-xs">
            <div>
              <p className="mb-1 text-[11px] font-medium text-sky-300">Water Disruption Drivers</p>
              {zone.cascades.water.map((c, idx) => (
                <div key={idx} className="flex items-center justify-between py-0.5 text-[#CBD5E1]">
                  <span className="truncate pr-2">{c.label}</span>
                  <span className="font-mono-tabular text-[#F3F6FA]">+{c.points} pts</span>
                </div>
              ))}
            </div>
            <div className="border-t border-white/10 pt-2">
              <p className="mb-1 text-[11px] font-medium text-indigo-300">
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

        {/* Top Hazard Factors */}
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#9AA7B8]">
            Primary Hazard Contributors
          </h3>
          <div className="space-y-2">
            {zone.topDrivers.map((d) => (
              <div key={d.factor}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="text-[#CBD5E1]">{d.factor}</span>
                  <span className="font-mono-tabular text-[#9AA7B8]">{d.impact}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500"
                    style={{ width: `${Math.min(100, d.impact)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Operational Briefing */}
        <div className="rounded-xl border border-white/10 bg-white/[0.025] p-3">
          <div className="mb-1 flex items-center justify-between">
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

        {/* Honest Disclaimer */}
        <div
          data-testid="inspector-disclaimer"
          className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-2.5 text-[11px] leading-snug text-amber-200/90"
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
