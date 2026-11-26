-- Utility Storm Predictor & Map (Naga City)
-- Supabase PostgreSQL + PostGIS Schema & RLS Policies

CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- 1. Static Spatial Zones (Naga City 27 Barangays)
CREATE TABLE IF NOT EXISTS public.zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  psgc_code TEXT,
  geom extensions.geometry(MultiPolygon, 4326) NOT NULL,
  centroid extensions.geometry(Point, 4326) NOT NULL,
  elevation_mean_m NUMERIC(6, 2) NOT NULL DEFAULT 5.0,
  flood_susceptibility SMALLINT NOT NULL CHECK (flood_susceptibility BETWEEN 1 AND 5),
  canopy_exposure NUMERIC(4, 3) NOT NULL CHECK (canopy_exposure BETWEEN 0 AND 1),
  pump_power_dependency NUMERIC(4, 3) NOT NULL CHECK (pump_power_dependency BETWEEN 0 AND 1),
  backup_mitigation NUMERIC(4, 3) NOT NULL CHECK (backup_mitigation BETWEEN 0 AND 1),
  fiber_flood_exposure NUMERIC(4, 3) NOT NULL CHECK (fiber_flood_exposure BETWEEN 0 AND 1),
  feeder_group TEXT NOT NULL,
  vulnerability_basis TEXT NOT NULL DEFAULT 'curated_baseline_v1',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS zones_geom_gist ON public.zones USING GIST (geom);

-- 2. Raw Weather Snapshots (Restricted to service_role)
CREATE TABLE IF NOT EXISTS public.weather_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL CHECK (source IN ('open_meteo', 'pagasa_advisory', 'scenario_sim')),
  source_timestamp TIMESTAMPTZ NOT NULL,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload_hash TEXT NOT NULL UNIQUE,
  raw_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ok', 'partial', 'fallback'))
);

-- 3. Deterministic Risk Runs (Atomic Activation Pointer)
CREATE TABLE IF NOT EXISTS public.risk_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_key TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('live', 'scenario')),
  scenario_slug TEXT,
  weather_snapshot_id UUID NOT NULL REFERENCES public.weather_snapshots(id) ON DELETE RESTRICT,
  model_version TEXT NOT NULL DEFAULT 'cascade-v1',
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  upstream_timestamp TIMESTAMPTZ NOT NULL,
  overall_confidence NUMERIC(4, 3) NOT NULL CHECK (overall_confidence BETWEEN 0 AND 1),
  is_active BOOLEAN NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS one_active_run_per_mode
  ON public.risk_runs (mode, COALESCE(scenario_slug, ''))
  WHERE is_active = true;

-- 4. Per-Zone Computed Risk Scores & Cascade Attribution
CREATE TABLE IF NOT EXISTS public.zone_risk_scores (
  run_id UUID NOT NULL REFERENCES public.risk_runs(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL REFERENCES public.zones(id) ON DELETE CASCADE,
  composite_score SMALLINT NOT NULL CHECK (composite_score BETWEEN 0 AND 100),
  power_score SMALLINT NOT NULL CHECK (power_score BETWEEN 0 AND 100),
  water_score SMALLINT NOT NULL CHECK (water_score BETWEEN 0 AND 100),
  internet_score SMALLINT NOT NULL CHECK (internet_score BETWEEN 0 AND 100),
  power_tier TEXT NOT NULL CHECK (power_tier IN ('low', 'moderate', 'high', 'critical')),
  water_tier TEXT NOT NULL CHECK (water_tier IN ('low', 'moderate', 'high', 'critical')),
  internet_tier TEXT NOT NULL CHECK (internet_tier IN ('low', 'moderate', 'high', 'critical')),
  composite_tier TEXT NOT NULL CHECK (composite_tier IN ('low', 'moderate', 'high', 'critical')),
  confidence_score NUMERIC(4, 3) NOT NULL CHECK (confidence_score BETWEEN 0 AND 1),
  confidence_tier TEXT NOT NULL CHECK (confidence_tier IN ('low', 'medium', 'high')),
  cascades_json JSONB NOT NULL,
  top_drivers_json JSONB NOT NULL,
  PRIMARY KEY (run_id, zone_id)
);

-- 5. Cached Plain-Language Briefings (Deterministic Template or Bounded AI)
CREATE TABLE IF NOT EXISTS public.briefings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES public.risk_runs(id) ON DELETE CASCADE,
  zone_id UUID REFERENCES public.zones(id) ON DELETE CASCADE,
  summary_text TEXT NOT NULL,
  generator TEXT NOT NULL CHECK (generator IN ('template', 'llm')),
  model_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (run_id, zone_id)
);

-- Row Level Security (RLS)
ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risk_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.zone_risk_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.briefings ENABLE ROW LEVEL SECURITY;

-- Public read access for read-models only
CREATE POLICY "Public read zones" ON public.zones
  FOR SELECT TO anon, authenticated USING (true);

CREATE POLICY "Public read active risk_runs" ON public.risk_runs
  FOR SELECT TO anon, authenticated USING (is_active = true);

CREATE POLICY "Public read zone_risk_scores" ON public.zone_risk_scores
  FOR SELECT TO anon, authenticated USING (
    EXISTS (
      SELECT 1 FROM public.risk_runs r
      WHERE r.id = zone_risk_scores.run_id AND r.is_active = true
    )
  );

CREATE POLICY "Public read briefings" ON public.briefings
  FOR SELECT TO anon, authenticated USING (true);

-- Atomic Activation RPC (called by worker with service_role)
CREATE OR REPLACE FUNCTION public.activate_risk_run(
  p_run_id UUID,
  p_mode TEXT,
  p_scenario_slug TEXT
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE public.risk_runs
  SET is_active = false
  WHERE mode = p_mode
    AND COALESCE(scenario_slug, '') = COALESCE(p_scenario_slug, '')
    AND is_active = true
    AND id <> p_run_id;

  UPDATE public.risk_runs
  SET is_active = true
  WHERE id = p_run_id;
END;
$$;

-- Simplified GeoJSON RPC for fast map initialization
CREATE OR REPLACE FUNCTION public.get_zones_geojson()
RETURNS JSONB
LANGUAGE sql
STABLE
AS $$
  SELECT jsonb_build_object(
    'type', 'FeatureCollection',
    'features', COALESCE(jsonb_agg(
      jsonb_build_object(
        'type', 'Feature',
        'id', z.slug,
        'properties', jsonb_build_object(
          'zoneId', z.id,
          'slug', z.slug,
          'name', z.name,
          'feederGroup', z.feeder_group,
          'elevationMeanM', z.elevation_mean_m,
          'floodSusceptibility', z.flood_susceptibility,
          'vulnerabilityBasis', z.vulnerability_basis
        ),
        'geometry', extensions.ST_AsGeoJSON(
          extensions.ST_SimplifyPreserveTopology(z.geom, 0.0001)
        )::jsonb
      )
    ), '[]'::jsonb)
  )
  FROM public.zones z;
$$;
