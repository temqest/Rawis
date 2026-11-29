import { redirect } from 'next/navigation';
import { getServerSession } from '@/lib/auth';
import { getRunWithFallback, loadProvincesGeoJson, loadSeedGeoJson, loadSeedZones } from '@/lib/serverStore';
import { CommandDashboard } from '@/components/CommandDashboard';
import type { GeoFeatureCollection } from '@/lib/microGrid';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const session = await getServerSession();
  if (!session) {
    redirect('/login');
  }

  const [liveRun, geojson, provincesGeoJson, zoneProfiles] = await Promise.all([
    getRunWithFallback('live', null),
    loadSeedGeoJson(),
    loadProvincesGeoJson(),
    loadSeedZones(),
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
      zoneProfiles={zoneProfiles}
    />
  );
}
