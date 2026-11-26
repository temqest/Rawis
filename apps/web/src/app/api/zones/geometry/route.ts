import { NextRequest, NextResponse } from 'next/server';
import { loadProvincesGeoJson, loadSeedGeoJson } from '@/lib/serverStore';

export async function GET(request: NextRequest) {
  try {
    const layer = request.nextUrl.searchParams.get('layer');
    const geojson = layer === 'provinces' ? await loadProvincesGeoJson() : await loadSeedGeoJson();
    return NextResponse.json(geojson, {
      headers: {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to load Bicol geometry' },
      { status: 500 }
    );
  }
}
