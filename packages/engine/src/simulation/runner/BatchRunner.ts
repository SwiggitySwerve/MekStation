import type { ISimulationConfig } from '../core/types';
import type { InvariantRunner } from '../invariants/InvariantRunner';
import type { ISimulationRunResult, ProgressCallback } from './types';

import { SimulationRunner } from './SimulationRunner';

export class BatchRunner {
  /**
   * Run `count` sequential simulations, each with a unique deterministic seed
   * derived from baseConfig.seed + i.
   *
   * When `invariantRunner` is supplied (audit 2026-06-09 E-7), it is threaded
   * into every per-run SimulationRunner so registered state invariants
   * actually execute and surface in `result.violations`. Omitting it keeps
   * the legacy behavior (a default EMPTY InvariantRunner — no checks run),
   * which is what made the preset CLI's violation exit gate hollow before
   * the fix. The same instance is shared across runs — InvariantRunner holds
   * only the registration list and `runAll` is stateless per call.
   */
  runBatch(
    count: number,
    baseConfig: ISimulationConfig,
    onProgress?: ProgressCallback,
    invariantRunner?: InvariantRunner,
  ): ISimulationRunResult[] {
    const results: ISimulationRunResult[] = [];

    for (let i = 0; i < count; i++) {
      const config = { ...baseConfig, seed: baseConfig.seed + i };
      const runner = new SimulationRunner(config.seed, invariantRunner);
      results.push(runner.run(config));

      if (onProgress) {
        onProgress(i + 1, count);
      }
    }

    return results;
  }
}
