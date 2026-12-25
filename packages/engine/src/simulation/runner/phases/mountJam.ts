import type { IGameState } from '@/types/gameplay';

import {
  mountJamRoll,
  withMountJam,
} from '@/utils/gameplay/directionalTorsoMounts';

/** The jam roll of the first location a hit damages, and the state after it. */
export function rollMountJam(
  state: IGameState,
  unitId: string,
  hit: { readonly location: string; readonly damage: number } | undefined,
  d6Roller: () => number,
): {
  readonly state: IGameState;
  readonly jam: ReturnType<typeof mountJamRoll>;
} {
  const unit = state.units[unitId];
  const jam = hit ? mountJamRoll(unit, hit, d6Roller) : {};
  if (!unit || !hit || jam.mountJamRoll === undefined) return { state, jam };
  const jammed = withMountJam(unit, hit.location, jam.mountJamRoll);
  return {
    state: {
      ...state,
      units: { ...state.units, [unitId]: { ...unit, ...jammed } },
    },
    jam,
  };
}
