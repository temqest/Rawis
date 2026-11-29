import { getServerSession } from '@/lib/auth';
import { loadProvincesGeoJson, loadSeedZones } from '@/lib/serverStore';
import type { GeoFeatureCollection } from '@/lib/microGrid';
import { LandingPage } from '@/components/LandingPage';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [session, provincesGeoJson, zoneProfiles] = await Promise.all([
    getServerSession(),
    loadProvincesGeoJson(),
    loadSeedZones(),
  ]);

  return (
    <LandingPage
      provincesGeoJson={provincesGeoJson as GeoFeatureCollection}
      zoneProfiles={zoneProfiles}
      isAuthenticated={Boolean(session)}
    />
  );
}
