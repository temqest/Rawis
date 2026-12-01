import type { LatestRiskResponse, UtilityType, ZoneRiskSnapshot } from '@usp/core';
import { getTierForScore, scaleScoreForHorizon, type ForecastHorizonHours } from '@/lib/theme';

export interface SitrepExportParams {
  zones: ZoneRiskSnapshot[];
  title: string;
  subtitle: string;
  horizonHours?: ForecastHorizonHours;
  activeUtility?: UtilityType;
  weatherSummary?: LatestRiskResponse['weatherSummary'];
  disclaimer?: string;
}

function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSitrepCsv({
  zones,
  horizonHours = 0,
}: Pick<SitrepExportParams, 'zones' | 'horizonHours'>): string {
  const headers = [
    'Slug',
    'Zone Name',
    'Kind',
    'Province',
    'Municipality',
    'Electric Coop',
    'Water District',
    'Feeder Group',
    'Horizon',
    'Composite Score',
    'Composite Tier',
    'Power Score',
    'Water Score',
    'Internet Score',
    'Top Driver',
    'Confidence',
  ];

  const rows = zones.map((z) => {
    const composite = scaleScoreForHorizon(z.scores.composite, horizonHours);
    const power = scaleScoreForHorizon(z.scores.power, horizonHours);
    const water = scaleScoreForHorizon(z.scores.water, horizonHours);
    const internet = scaleScoreForHorizon(z.scores.internet, horizonHours);
    const topDriver = z.topDrivers[0] ? `${z.topDrivers[0].factor} (${z.topDrivers[0].impact}%)` : 'N/A';

    return [
      z.slug,
      z.name,
      z.zoneKind ?? 'zone',
      z.province ?? 'Bicol',
      z.municipality ?? '',
      z.electricCoop ?? '',
      z.waterDistrict ?? '',
      z.feederGroup,
      `+${horizonHours}h`,
      composite,
      getTierForScore(composite),
      power,
      water,
      internet,
      topDriver,
      `${z.confidence.tier} (${Math.round(z.confidence.score * 100)}%)`,
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\r\n');
}

export function buildSitrepMarkdown({
  zones,
  title,
  subtitle,
  horizonHours = 0,
  activeUtility = 'composite',
  weatherSummary,
  disclaimer,
}: SitrepExportParams): string {
  const nowIso = new Date().toISOString();
  const scored = zones
    .map((z) => {
      const composite = scaleScoreForHorizon(z.scores.composite, horizonHours);
      const power = scaleScoreForHorizon(z.scores.power, horizonHours);
      const water = scaleScoreForHorizon(z.scores.water, horizonHours);
      const internet = scaleScoreForHorizon(z.scores.internet, horizonHours);
      return {
        zone: z,
        composite,
        tier: getTierForScore(composite),
        power,
        water,
        internet,
      };
    })
    .sort((a, b) => b.composite - a.composite);

  const highCrit = scored.filter((item) => item.tier === 'high' || item.tier === 'critical');
  const criticalCount = scored.filter((item) => item.tier === 'critical').length;
  const highCount = scored.filter((item) => item.tier === 'high').length;

  const lines: string[] = [
    `# ${title}`,
    '',
    `- **Generated:** ${nowIso}`,
    `- **Context:** ${subtitle}`,
    `- **Focus Utility:** ${activeUtility.toUpperCase()} · **Horizon:** +${horizonHours}h`,
    `- **Monitored Zones:** ${scored.length} total (${criticalCount} Critical, ${highCount} High)`,
  ];

  if (weatherSummary) {
    lines.push(
      `- **Weather Summary:** Wind ${Math.round(weatherSummary.windSpeedKmh)} km/h (gusts ${Math.round(weatherSummary.windGustKmh)} km/h), Rain 3h ${weatherSummary.rain3hMm.toFixed(1)} mm / 24h ${weatherSummary.rain24hMm.toFixed(1)} mm`
    );
  }

  lines.push('', '## Priority Zones (Top 15 by Composite Risk)', '');
  lines.push('| Zone | Province | Coop / Feeder | Composite | Power | Water | Internet | Top Driver |');
  lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | --- |');

  for (const item of scored.slice(0, 15)) {
    const z = item.zone;
    const coopFeeder = [z.electricCoop, z.feederGroup].filter(Boolean).join(' · ');
    const topDriver = z.topDrivers[0] ? `${z.topDrivers[0].factor} (${z.topDrivers[0].impact}%)` : '—';
    lines.push(
      `| ${z.name} | ${z.province ?? 'Bicol'} | ${coopFeeder} | **${item.composite}** (${item.tier.toUpperCase()}) | ${item.power} | ${item.water} | ${item.internet} | ${topDriver} |`
    );
  }

  if (highCrit.length > 15) {
    lines.push('', `_…and ${highCrit.length - 15} additional High/Critical zones (see CSV export for full list)._`);
  }

  if (disclaimer) {
    lines.push('', '---', `> **Disclaimer:** ${disclaimer}`);
  }

  return lines.join('\n');
}

export function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
