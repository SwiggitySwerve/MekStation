import type { IForce } from '@/types/force/ForceInterfaces';

/** Per-side unit counts in the shape `ISimulationConfig.unitCount` expects. */
interface ISwarmUnitCounts {
  /** Side A (runner-internal `player-*` units) — actual fielded count. */
  readonly player: number;
  /** Side B (runner-internal `opponent-*` units) — actual fielded count. */
  readonly opponent: number;
}

/**
 * Derive the per-run unit counts from the ACTUAL generated forces.
 *
 * The returned counts MUST drive pilot generation, `simConfig.unitCount`,
 * and (transitively) the runner's `player-${1..N}` / `opponent-${1..N}`
 * unit creation, so they stay 1:1 with `participants[]` and the
 * hydration map built from the same assignments.
 */
export function deriveSwarmUnitCounts(
  forceA: IForce,
  forceB: IForce,
): ISwarmUnitCounts {
  return {
    player: forceA.assignments.length,
    opponent: forceB.assignments.length,
  };
}
