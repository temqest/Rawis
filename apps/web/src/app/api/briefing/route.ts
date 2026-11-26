import { NextRequest, NextResponse } from 'next/server';
import { generateBoundedBriefing, ScenarioSlugSchema } from '@usp/core';
import { getRunWithFallback } from '@/lib/serverStore';

export async function GET(request: NextRequest) {
  try {
    const scenarioParam = request.nextUrl.searchParams.get('scenario');
    const zoneSlug = request.nextUrl.searchParams.get('zone');

    let run = null;
    if (scenarioParam) {
      const parsed = ScenarioSlugSchema.safeParse(scenarioParam);
      if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid scenario' }, { status: 400 });
      }
      run = await getRunWithFallback('scenario', parsed.data);
    } else {
      run = await getRunWithFallback('live', null);
    }

    if (!run) {
      return NextResponse.json({ error: 'Run not found' }, { status: 404 });
    }

    const zone = zoneSlug ? run.zones.find((z) => z.slug === zoneSlug) ?? null : null;
    const briefing = await generateBoundedBriefing(run, zone, process.env.GEMINI_API_KEY);
    return NextResponse.json(briefing, {
      headers: { 'Cache-Control': 'public, max-age=120' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Briefing error' },
      { status: 500 }
    );
  }
}
