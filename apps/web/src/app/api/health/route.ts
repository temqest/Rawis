import { NextResponse } from 'next/server';
import { ensureLocalSeeded, getStore } from '@/lib/serverStore';

export async function GET() {
  try {
    const store = getStore();
    await ensureLocalSeeded(store);
    const summary = await store.getHealthSummary();

    return NextResponse.json({
      status: summary.stale ? 'degraded' : 'ok',
      storeMode: store.mode,
      ...summary,
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: 'degraded',
        error: err instanceof Error ? err.message : 'Health check failed',
      },
      { status: 500 }
    );
  }
}
