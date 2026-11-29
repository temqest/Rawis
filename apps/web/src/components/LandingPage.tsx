import Link from 'next/link';
import type { ZoneProfile } from '@usp/core';
import type { GeoFeatureCollection } from '@/lib/microGrid';
import { BicolHeroStage } from '@/components/BicolHeroStage';

interface LandingPageProps {
  provincesGeoJson: GeoFeatureCollection;
  zoneProfiles: ZoneProfile[];
  isAuthenticated: boolean;
}

interface ProvinceSummary {
  province: string;
  zoneCount: number;
  coops: string;
}

function buildProvinceSummaries(zones: ZoneProfile[]): ProvinceSummary[] {
  const byProvince = new Map<string, { count: number; coops: Set<string> }>();

  for (const z of zones) {
    const prov = z.province?.trim() || 'Camarines Sur';
    let entry = byProvince.get(prov);
    if (!entry) {
      entry = { count: 0, coops: new Set() };
      byProvince.set(prov, entry);
    }
    entry.count += 1;
    if (z.electricCoop) entry.coops.add(z.electricCoop);
  }

  return Array.from(byProvince.entries())
    .map(([province, data]) => ({
      province,
      zoneCount: data.count,
      coops: Array.from(data.coops).slice(0, 3).join(', ') || 'Regional Coop Baseline',
    }))
    .sort((a, b) => b.zoneCount - a.zoneCount);
}

export function LandingPage({
  provincesGeoJson,
  zoneProfiles,
  isAuthenticated,
}: LandingPageProps) {
  const provinceSummaries = buildProvinceSummaries(zoneProfiles);
  const totalZones = zoneProfiles.length;
  const totalProvinces = provinceSummaries.length;

  return (
    <div className="min-h-dvh bg-[#0B0F14] text-[#F3F6FA]">
      {/* Top Masthead */}
      <header className="sticky top-0 z-30 border-b border-[#222A35] bg-[#0B0F14]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5 sm:px-8">
          <Link
            href="/"
            className="font-display text-lg font-bold tracking-tight text-[#F3F6FA]"
          >
            Rawi
          </Link>

          <div className="flex items-center gap-5">
            <div className="hidden items-center gap-3 font-mono-tabular text-[11px] uppercase tracking-[0.12em] text-[#9AA7B8] sm:flex">
              <span>Region V Only</span>
              <span className="text-[#334155]" aria-hidden="true">
                /
              </span>
              <span className="text-[#F59E0B]">In Development</span>
            </div>

            <Link
              href={isAuthenticated ? '/dashboard' : '/login'}
              data-testid="header-auth-link"
              className="inline-flex h-9 items-center border border-[#2A3442] bg-[#11161D] px-4 text-xs font-semibold text-[#F3F6FA] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B]"
            >
              {isAuthenticated ? 'Command Map' : 'Sign In'}
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Kinetic Cartographic Hero */}
        <BicolHeroStage
          provincesGeoJson={provincesGeoJson}
          provinceSummaries={provinceSummaries}
          totalZones={totalZones}
          totalProvinces={totalProvinces}
          isAuthenticated={isAuthenticated}
        />

        {/* Story & Cascade Architecture */}
        <section id="story" className="mx-auto max-w-6xl px-6 py-16 sm:px-8 lg:py-20">
          <div className="grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <p className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#F59E0B]">
                Why Rawi Exists
              </p>
              <h2 className="font-display mt-2 text-2xl font-semibold tracking-tight text-[#F3F6FA] sm:text-3xl">
                Weather forecasts show the wind. They don&apos;t show what breaks next.
              </h2>
            </div>
            <div className="space-y-4 text-sm leading-relaxed text-[#9AA7B8] sm:text-base lg:col-span-7">
              <p>
                In the Bicol Region, typhoons rarely cause isolated failures. A downed
                69kV line or flooded substation cuts power to electric water booster
                pumps within minutes. Hours into an extended outage, cell sites and fiber
                OLT cabinets exhaust their backup batteries—leaving entire municipalities
                dark and unreachable at the exact moment coordination matters most.
              </p>
              <p>
                Rawi connects open meteorological forecasts with local infrastructure
                exposure baselines to map that chain reaction before landfall, giving
                disaster planners a zone-by-zone view of where cascading failures are most
                likely to compound.
              </p>
            </div>
          </div>

          <div className="mt-12 grid gap-px bg-[#222A35] md:grid-cols-3">
            <div className="bg-[#0B0F14] p-6">
              <div className="font-mono-tabular text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
                01 · Power Grid
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#9AA7B8]">
                Evaluates sustained wind, gust peaks, canopy exposure, and coastal
                corridors across Bicol&apos;s electric cooperatives and 69kV/13.8kV feeders.
              </p>
            </div>
            <div className="bg-[#0B0F14] p-6">
              <div className="font-mono-tabular text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                02 · Water Pumping
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#9AA7B8]">
                Propagates upstream power loss into electric booster-pump dependency and
                local flood susceptibility across municipal water districts.
              </p>
            </div>
            <div className="bg-[#0B0F14] p-6">
              <div className="font-mono-tabular text-xs font-semibold uppercase tracking-wider text-[#C084FC]">
                03 · Telecom &amp; Fiber
              </div>
              <p className="mt-3 text-sm leading-relaxed text-[#9AA7B8]">
                Models time-lagged cell tower and OLT battery exhaustion when power
                restoration lags behind sustained storm conditions.
              </p>
            </div>
          </div>
        </section>

        {/* Bicol-Only Coverage & Development Status */}
        <section className="border-t border-[#222A35] bg-[#0E1319] py-16">
          <div className="mx-auto max-w-6xl px-6 sm:px-8">
            <div className="grid gap-10 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <p className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#9AA7B8]">
                  Geographic Scope &amp; Status
                </p>
                <h2 className="font-display mt-2 text-2xl font-semibold tracking-tight text-[#F3F6FA] sm:text-3xl">
                  Built exclusively for Bicol right now.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-[#9AA7B8]">
                  Other regions in the Philippines are not yet modeled. Every zone
                  profile in Rawi is calibrated around Bicol&apos;s electric cooperatives,
                  water districts, and barangay-level elevation baselines in Naga City.
                </p>

                <div className="mt-6 border border-[#222A35] bg-[#11161D] p-5">
                  <p className="font-mono-tabular text-[11px] uppercase tracking-[0.12em] text-[#F59E0B]">
                    In Development · Not Live Telemetry
                  </p>
                  <p className="mt-2 text-xs leading-relaxed text-[#9AA7B8]">
                    Rawi is an active prototype using Open-Meteo forecasts and{' '}
                    <span className="font-mono-tabular text-[#CBD5E1]">curated_baseline_v1</span>.
                    It does not read live SCADA feeds from CASURECO, ALECO, CANORECO,
                    FICELCO, MASELCO, SORECO, or Metro Naga Water District.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-7">
                <div className="overflow-x-auto border border-[#222A35] bg-[#0B0F14]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#222A35] bg-[#11161D] font-mono-tabular text-[11px] uppercase tracking-[0.08em] text-[#9AA7B8]">
                        <th className="px-4 py-3 font-medium">Province</th>
                        <th className="px-4 py-3 font-medium">Modeled Zones</th>
                        <th className="px-4 py-3 font-medium">Utility Context</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#222A35]">
                      {provinceSummaries.map((row) => (
                        <tr key={row.province} className="hover:bg-[#11161D]/60">
                          <td className="px-4 py-3 font-medium text-[#F3F6FA]">
                            {row.province}
                          </td>
                          <td className="font-mono-tabular px-4 py-3 text-[#CBD5E1]">
                            {row.zoneCount}
                          </td>
                          <td className="px-4 py-3 text-[#9AA7B8]">{row.coops}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#222A35] bg-[#0B0F14] py-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 text-xs text-[#6E7C8E] sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>Rawi — Region V Utility Storm Predictor (In Development)</span>
          <span className="font-mono-tabular">Bicol Region · Predictive Modeling Only</span>
        </div>
      </footer>
    </div>
  );
}
