'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Droplets,
  ShieldAlert,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import type { ZoneRiskSnapshot } from '@usp/core';
import { groupZonesByCoopAndFeeder } from '@/lib/dispatchGrouping';
import { TIER_COLORS, type ForecastHorizonHours } from '@/lib/theme';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';

interface DispatchViewProps {
  zones: ZoneRiskSnapshot[];
  horizonHours: ForecastHorizonHours;
  selectedSlug: string | null;
  onSelectZone: (slug: string) => void;
}

export function DispatchView({
  zones,
  horizonHours,
  selectedSlug,
  onSelectZone,
}: DispatchViewProps) {
  const coops = useMemo(
    () => groupZonesByCoopAndFeeder(zones, horizonHours),
    [zones, horizonHours]
  );

  const [collapsedCoops, setCollapsedCoops] = useState<Record<string, boolean>>({});

  const toggleCoop = (coopName: string) => {
    setCollapsedCoops((prev) => ({ ...prev, [coopName]: !prev[coopName] }));
  };

  const totalFeeders = coops.reduce((s, c) => s + c.feeders.length, 0);
  const immediateFeeders = coops.reduce(
    (s, c) =>
      s +
      c.feeders.filter((f) => f.checklist.some((a) => a.priority === 'immediate')).length,
    0
  );

  return (
    <ScrollArea className="flex-1" data-testid="dispatch-view">
      <div className="mx-auto max-w-6xl space-y-5 p-4 md:p-6">
        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Card className="border-white/[0.08] bg-[#11161D]/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#9AA7B8]">
                  Electric Coops
                </p>
                <p className="font-mono-tabular mt-1 text-2xl font-semibold text-[#F3F6FA]">
                  {coops.length}
                </p>
              </div>
              <Zap className="h-5 w-5 text-amber-400" />
            </CardContent>
          </Card>
          <Card className="border-white/[0.08] bg-[#11161D]/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#9AA7B8]">
                  Monitored Feeders
                </p>
                <p className="font-mono-tabular mt-1 text-2xl font-semibold text-[#F3F6FA]">
                  {totalFeeders}
                </p>
              </div>
              <Wrench className="h-5 w-5 text-sky-400" />
            </CardContent>
          </Card>
          <Card className="border-white/[0.08] bg-[#11161D]/90">
            <CardContent className="flex items-center justify-between p-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-[#9AA7B8]">
                  Immediate Dispatch Feeders
                </p>
                <p className="font-mono-tabular mt-1 text-2xl font-semibold text-rose-400">
                  {immediateFeeders}
                </p>
              </div>
              <ShieldAlert className="h-5 w-5 text-rose-400" />
            </CardContent>
          </Card>
        </div>

        {coops.length === 0 ? (
          <Card className="border-white/[0.08] bg-[#11161D]/90">
            <CardContent className="py-12 text-center text-sm text-[#9AA7B8]">
              No zones match the current filters.
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {coops.map((coop) => {
              const isCollapsed = !!collapsedCoops[coop.coopName];
              const coopTheme = TIER_COLORS[coop.peakTier];
              return (
                <Card
                  key={coop.coopName}
                  className="overflow-hidden border-white/[0.08] bg-[#11161D]/90"
                >
                  <CardHeader
                    onClick={() => toggleCoop(coop.coopName)}
                    className="cursor-pointer border-b border-white/[0.06] bg-white/[0.02] px-4 py-3 transition-colors hover:bg-white/[0.04]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        {isCollapsed ? (
                          <ChevronRight className="h-4 w-4 text-[#9AA7B8]" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-[#9AA7B8]" />
                        )}
                        <CardTitle className="text-sm font-semibold text-[#F3F6FA]">
                          {coop.coopName}
                        </CardTitle>
                        <span className="text-xs text-[#9AA7B8]">
                          {coop.provinces.join(' · ')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono-tabular text-[#9AA7B8]">
                          {coop.feeders.length} feeders · {coop.totalZones} zones
                        </span>
                        {coop.highCritCount > 0 && (
                          <Badge
                            variant="outline"
                            className="border-rose-500/30 bg-rose-500/10 text-[10px] text-rose-300"
                          >
                            {coop.highCritCount} High/Crit
                          </Badge>
                        )}
                        <span
                          className="font-mono-tabular rounded px-2 py-0.5 text-[11px] font-semibold uppercase"
                          style={{
                            backgroundColor: coopTheme.badgeBg,
                            color: coopTheme.text,
                            border: `1px solid ${coopTheme.border}`,
                          }}
                        >
                          Peak {coop.peakComposite}
                        </span>
                      </div>
                    </div>
                  </CardHeader>

                  {!isCollapsed && (
                    <CardContent className="divide-y divide-white/[0.06] p-0">
                      {coop.feeders.map((feeder) => {
                        const feederTheme = TIER_COLORS[feeder.peakTier];
                        return (
                          <div key={feeder.feederGroup} className="p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-tabular text-xs font-semibold text-[#F3F6FA]">
                                  Feeder {feeder.feederGroup}
                                </span>
                                <span
                                  className="font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                                  style={{
                                    backgroundColor: feederTheme.badgeBg,
                                    color: feederTheme.text,
                                  }}
                                >
                                  Peak {feeder.peakComposite} · Avg {feeder.avgComposite}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 font-mono-tabular text-[11px] text-[#9AA7B8]">
                                <span className="inline-flex items-center gap-1">
                                  <Zap className="h-3 w-3 text-amber-400" />
                                  {feeder.peakPower}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Droplets className="h-3 w-3 text-sky-400" />
                                  {feeder.peakWater}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Wifi className="h-3 w-3 text-violet-400" />
                                  {feeder.peakInternet}
                                </span>
                              </div>
                            </div>

                            {/* Pre-Positioning Checklist */}
                            <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                              {feeder.checklist.map((action) => (
                                <div
                                  key={action.id}
                                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                                    action.priority === 'immediate'
                                      ? 'border-rose-500/25 bg-rose-500/[0.06]'
                                      : 'border-white/[0.07] bg-white/[0.02]'
                                  }`}
                                >
                                  <CheckCircle2
                                    className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                                      action.priority === 'immediate'
                                        ? 'text-rose-400'
                                        : 'text-emerald-400'
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium text-[#F3F6FA]">
                                        {action.title}
                                      </span>
                                      {action.priority === 'immediate' && (
                                        <span className="rounded bg-rose-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-rose-300">
                                          Immediate
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 text-[11px] leading-snug text-[#9AA7B8]">
                                      {action.detail}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* Affected Zones */}
                            <div className="mt-3 flex flex-wrap gap-1.5">
                              {feeder.zones.map((item) => {
                                const t = TIER_COLORS[item.tier];
                                const isSelected = selectedSlug === item.zone.slug;
                                return (
                                  <button
                                    key={item.zone.slug}
                                    type="button"
                                    onClick={() => onSelectZone(item.zone.slug)}
                                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] transition-colors ${
                                      isSelected
                                        ? 'border-amber-400/60 bg-amber-500/20 text-[#F3F6FA]'
                                        : 'border-white/[0.08] bg-white/[0.025] text-[#CBD5E1] hover:bg-white/[0.06]'
                                    }`}
                                  >
                                    <span className="truncate">{item.zone.name}</span>
                                    <span
                                      className="font-mono-tabular font-semibold"
                                      style={{ color: t.text }}
                                    >
                                      {item.composite}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </CardContent>
                  )}
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </ScrollArea>
  );
}
