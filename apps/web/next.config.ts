import fs from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';

const rootDir = path.resolve(process.cwd(), '../..');
for (const filename of ['.env', '.env.local']) {
  const envPath = path.join(rootDir, filename);
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore malformed optional env files
    }
  }
}

const nextConfig: NextConfig = {
  transpilePackages: ['@usp/core'],
  outputFileTracingRoot: rootDir,
  outputFileTracingIncludes: {
    '/*': ['../../supabase/seed/**/*'],
  },
  env: {
    NEXT_PUBLIC_MAPBOX_TOKEN: process.env.NEXT_PUBLIC_MAPBOX_TOKEN ?? '',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
  },
};

export default nextConfig;
