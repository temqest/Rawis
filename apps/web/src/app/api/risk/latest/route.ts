import { NextRequest, NextResponse } from 'next/server';
import { ScenarioSlugSchema } from '@usp/core';
import { getRunWithFallback } from '@/lib/serverStore';

export async function GET(request: NextRequest) {
  try {
    const scenarioParam = request.nextUrl.searchParams.get('scenario');
    if (scenarioParam) {
      const parsed = ScenarioSlugSchema.safeParse(scenarioParam);
      if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid scenario slug' }, { status: 400 });
      }
      const run = await getRunWithFallback('scenario', parsed.data);
      if (!run) {
        return NextResponse.json({ error: 'Scenario run not found' }, { status: 404 });
      }
      return NextResponse.json(run, {
        headers: { 'Cache-Control': 'public, max-age=60' },
      });
    }

    const liveRun = await getRunWithFallback('live', null);
    if (!liveRun) {
      return NextResponse.json({ error: 'No active live run available' }, { status: 404 });
    }
    return NextResponse.json(liveRun, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load risk scores' },
      { status: 500 }
    );
  }
}
