import { NextResponse } from 'next/server';
import { loadSeedGeoJson } from '@/lib/serverStore';

export async function GET() {
  try {
    const geojson = await loadSeedGeoJson();
    return NextResponse.json(geojson, {
      headers: {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load Naga geometry' },
      { status: 500 }
    );
  }
}
