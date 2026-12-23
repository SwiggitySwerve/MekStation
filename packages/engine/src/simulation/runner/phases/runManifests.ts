import type { IGameState } from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

interface IPhaseOptions {
  readonly state: IGameState;
  readonly manifestsByUnit?: ReadonlyMap<string, CriticalSlotManifest>;
}

/**
 * A phase records hits in the run's critical slot maps. Wraps the phase so each
 * unit that carries a manifest shows those slots, as the fold of the log does.
 */
export function withRunManifests<TOptions extends IPhaseOptions>(
  phase: (options: TOptions) => IGameState,
): (options: TOptions) => IGameState {
  return (options) => {
    const state = phase(options);
    const units = { ...state.units };
    for (const [id, unit] of Object.entries(units)) {
      const manifest = options.manifestsByUnit?.get(id);
      if (manifest && unit.criticalSlotManifest)
        units[id] = { ...unit, criticalSlotManifest: manifest };
    }
    return { ...state, units };
  };
}
