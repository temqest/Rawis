# Utility Storm Predictor & Map — Naga City

A TypeScript + PostGIS operational intelligence map that models localized storm vulnerability and **cascading utility outage risk** (Power $\rightarrow$ Water Pumping & Telecom Backup) across **Naga City's 27 barangays**.

> **Disclaimer:** This system provides predictive risk estimation and infrastructure vulnerability modeling based on open weather forecasts and curated zone exposure baselines (`curated_baseline_v1`). It is **not** live CASURECO II, Metro Naga Water District (MNWD), or telco SCADA telemetry.

## Architecture

```mermaid
flowchart LR
    OM["Open-Meteo API / Scenario Presets"] --> W["apps/worker (Idempotent Ingestion)"]
    W --> C["packages/core (Cascade DAG + Confidence)"]
    C --> DB["Supabase PostGIS / Local Store"]
    DB --> API["Next.js API (/api/risk/latest, /api/zones/geometry, /api/health)"]
    API --> UI["Mapbox GL JS + SVG Fallback UI"]
```

## Key Engineering Highlights
- **Cascading Dependency Model (`packages/core`):** Models direct wind/rain hazards on Power, then propagates Power loss into Water booster-pump dependency and time-lagged Telecom/OLT battery exhaustion.
- **Data Freshness & Confidence SLAs:** Upstream weather age is recalculated dynamically at read time; feeds older than 90 minutes automatically surface a `STALE` warning and downgrade confidence.
- **Idempotent Worker (`apps/worker`):** Deduplicates ingestion runs via canonical `SHA-256` payload hashes and `run_key`, preserving the previous active run on upstream `503`/timeout failures.
- **60fps Mapbox `feature-state` Sync:** Separates static 27-barangay GeoJSON geometry caching (`24h`) from dynamic risk score payloads (`~10 KB`), with an automatic SVG choropleth fallback if `NEXT_PUBLIC_MAPBOX_TOKEN` is not yet configured.
- **Bounded AI Guardrail:** Optional Gemini briefing generator validates output against a strict Zod schema and checks that all cited numbers exist in the deterministic payload, falling back instantly to a deterministic template if unconfigured or mismatched.

## Quick Start (Zero-Docker Local Mode)
```bash
npm install
npm run build
npm run test
npm run dev
```
Open `http://localhost:3000`.

## Deploying to Supabase (PostgreSQL + PostGIS)
1. Create a Supabase project and run [supabase/migrations/0001_initial_postgis.sql](supabase/migrations/0001_initial_postgis.sql) in the SQL Editor.
2. Seed `public.zones` from `supabase/seed/naga_barangays.geojson` and `supabase/seed/naga_vulnerability.json`.
3. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `NEXT_PUBLIC_MAPBOX_TOKEN` in `.env.local` / GitHub Secrets.
4. Run `npm run worker:seed-scenarios` and `npm run worker:ingest` (or enable `.github/workflows/ingest.yml`).
