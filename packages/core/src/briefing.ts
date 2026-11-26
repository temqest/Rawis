import { z } from 'zod';
import type { BriefingResponse, LatestRiskResponse, ZoneRiskSnapshot } from './contracts.js';

const LlmBriefingSchema = z.object({
  summaryText: z.string().min(20).max(480),
});

export function buildDeterministicBriefing(
  run: LatestRiskResponse,
  zone: ZoneRiskSnapshot | null
): BriefingResponse {
  const now = new Date().toISOString();
  const modePrefix =
    run.mode === 'scenario'
      ? `[SIMULATION: ${run.scenarioSlug ?? 'preset'}] `
      : '';
  const stalePrefix = run.stale
    ? `[STALE DATA: ${Math.round(run.upstreamAgeMinutes)}m old] `
    : '';

  if (zone) {
    const areaTitle =
      zone.zoneKind === 'barangay'
        ? `Barangay ${zone.name} (${zone.municipality ?? 'Naga City'}, ${zone.province ?? 'Camarines Sur'})`
        : `${zone.name}${zone.province ? ` (${zone.province})` : ''}`;
    const topCascade =
      zone.cascades.water[0] && zone.cascades.internet[1]
        ? `Power cascade adds +${zone.cascades.water[0].points} pts to water and +${zone.cascades.internet[0]?.points ?? 0} pts to internet.`
        : '';
    const summaryText =
      `${modePrefix}${stalePrefix}${areaTitle} shows ${zone.tiers.composite.toUpperCase()} composite risk (${zone.scores.composite}/100): ` +
      `Power ${zone.scores.power}, Water ${zone.scores.water}, Internet ${zone.scores.internet}. ` +
      `${topCascade} Confidence is ${zone.confidence.tier}.`;

    return {
      runId: run.runId,
      zoneSlug: zone.slug,
      summaryText: summaryText.trim(),
      generator: 'template',
      modelId: null,
      createdAt: now,
    };
  }

  const sorted = [...run.zones].sort((a, b) => b.scores.composite - a.scores.composite);
  const highOrCrit = sorted.filter(
    (z) => z.tiers.composite === 'high' || z.tiers.composite === 'critical'
  );
  const top3 = sorted.slice(0, 3).map((z) => `${z.name} (${z.scores.composite})`).join(', ');

  const summaryText =
    `${modePrefix}${stalePrefix}Bicol Region overview: ${highOrCrit.length} of ${run.zones.length} monitored zones are at High/Critical composite risk ` +
    `with ${Math.round(run.weatherSummary.windGustKmh)} km/h gusts and ${Math.round(run.weatherSummary.rain24hMm)} mm 24h rain. ` +
    `Highest exposure: ${top3}. Confidence: ${run.overallConfidence.tier}.`;

  return {
    runId: run.runId,
    zoneSlug: null,
    summaryText: summaryText.trim(),
    generator: 'template',
    modelId: null,
    createdAt: now,
  };
}

/**
 * Bounded AI briefing generator with strict numeric guardrail:
 * if GEMINI_API_KEY is absent, fails, or cites any number absent from the payload,
 * falls back immediately to the deterministic template.
 */
export async function generateBoundedBriefing(
  run: LatestRiskResponse,
  zone: ZoneRiskSnapshot | null,
  geminiApiKey?: string
): Promise<BriefingResponse> {
  const fallback = buildDeterministicBriefing(run, zone);
  if (!geminiApiKey || geminiApiKey.trim().length < 10) {
    return fallback;
  }

  const allowedNumbers = new Set<string>();
  const collectNumbers = (obj: unknown) => {
    const matches = JSON.stringify(obj).match(/\d+/g) ?? [];
    for (const m of matches) allowedNumbers.add(m);
  };
  collectNumbers(zone ?? { count: run.zones.length, weather: run.weatherSummary, top: run.zones.slice(0, 5) });

  const promptPayload = zone
    ? {
        scope: 'barangay',
        mode: run.mode,
        stale: run.stale,
        zone: {
          name: zone.name,
          scores: zone.scores,
          tiers: zone.tiers,
          confidence: zone.confidence.tier,
          topDrivers: zone.topDrivers,
        },
      }
    : {
        scope: 'city',
        mode: run.mode,
        stale: run.stale,
        totalZones: run.zones.length,
        windGustKmh: Math.round(run.weatherSummary.windGustKmh),
        rain24hMm: Math.round(run.weatherSummary.rain24hMm),
        topZones: [...run.zones]
          .sort((a, b) => b.scores.composite - a.scores.composite)
          .slice(0, 3)
          .map((z) => ({ name: z.name, composite: z.scores.composite, tier: z.tiers.composite })),
      };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const modelId = 'gemini-2.5-flash';
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Summarize this utility risk JSON in 2 concise operational sentences. Only cite numbers present in the JSON. Return strict JSON {"summaryText": "..."}.\n${JSON.stringify(promptPayload)}`,
                },
              ],
            },
          ],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return fallback;

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return fallback;

    const parsed = LlmBriefingSchema.safeParse(JSON.parse(rawText));
    if (!parsed.success) return fallback;

    const citedNums = parsed.data.summaryText.match(/\d+/g) ?? [];
    const hasHallucinatedNumber = citedNums.some((n) => !allowedNumbers.has(n));
    if (hasHallucinatedNumber) return fallback;

    return {
      runId: run.runId,
      zoneSlug: zone?.slug ?? null,
      summaryText: parsed.data.summaryText,
      generator: 'llm',
      modelId,
      createdAt: new Date().toISOString(),
    };
  } catch {
    return fallback;
  }
}
