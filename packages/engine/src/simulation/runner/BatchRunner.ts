import type { ISimulationConfig } from '../core/types';
import type { InvariantRunner } from '../invariants/InvariantRunner';
import type { ISimulationRunResult, ProgressCallback } from './types';

import { SimulationRunner } from './SimulationRunner';

export class BatchRunner {
  /**
   * Without `invariantRunner` nothing is checked. A supplied one is shared by
   * every run; `runAll` keeps no state between calls.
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
