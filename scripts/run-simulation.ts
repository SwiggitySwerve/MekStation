#!/usr/bin/env npx tsx
/**
 * MekStation Simulation Runner
 *
 * Preset mode:
 *   npx tsx scripts/run-simulation.ts [--count=N] [--seed=N] [--preset=P] [--output=DIR]
 *
 * Swarm mode:
 *   npx tsx scripts/run-simulation.ts --config=<path.json> [overrides...]
 *
 * Reproduce mode:
 *   npx tsx scripts/run-simulation.ts --reproduce=<swarm output> [--run=N]
 *
 * @spec openspec/changes/add-encounter-swarm-harness/specs/quick-session/spec.md
 */

import { loadSwarmConfig, parseSwarmArgs } from './run-simulation-cli';
import { runPresetMode } from './run-simulation-preset';
import { reproduce } from './run-simulation-reproduce';
import { runSwarmMode } from './run-simulation-swarm';

async function main(): Promise<void> {
  const { configPath, overrides, reproduce: saved } = parseSwarmArgs();

  if (saved !== undefined) {
    process.exitCode = await reproduce(saved.path, saved.run);
  } else if (configPath !== undefined) {
    const config = loadSwarmConfig(configPath, overrides);
    await runSwarmMode(config, configPath);
  } else {
    await runPresetMode();
  }
}

main().catch((error) => {
  console.error('Simulation failed:', error);
  process.exit(1);
});
