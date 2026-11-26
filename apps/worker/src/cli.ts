import { createRiskStore } from '@usp/core';
import { runLiveIngestion, seedAllScenarios } from './ingest.js';

async function main() {
  const args = new Set(process.argv.slice(2));
  const store = createRiskStore();

  if (args.has('--seed-scenarios')) {
    const result = await seedAllScenarios(store);
    console.log(JSON.stringify({ event: 'seed_scenarios', storeMode: store.mode, ...result }));
  }

  if (args.has('--mode=live') || args.size === 0) {
    const result = await runLiveIngestion(store);
    console.log(JSON.stringify({ event: 'live_ingest', storeMode: store.mode, ...result }));
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ event: 'worker_error', message: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
