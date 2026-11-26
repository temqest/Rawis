import { getRunWithFallback, loadProvincesGeoJson, loadSeedGeoJson } from '@/lib/serverStore';
import { CommandDashboard } from '@/components/CommandDashboard';
import type { GeoFeatureCollection } from '@/lib/microGrid';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [liveRun, geojson, provincesGeoJson] = await Promise.all([
    getRunWithFallback('live', null),
    loadSeedGeoJson(),
    loadProvincesGeoJson(),
  ]);

  if (!liveRun) {
    return (
      <div className="flex h-dvh items-center justify-center bg-[#0B0F14] text-sm text-[#9AA7B8]">
        Initializing Bicol Region utility risk model...
      </div>
    );
  }

  return (
    <CommandDashboard
      initialRun={liveRun}
      initialGeoJson={geojson as GeoFeatureCollection}
      provincesGeoJson={provincesGeoJson as GeoFeatureCollection}
    />
  );
}
