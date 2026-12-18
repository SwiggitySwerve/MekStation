/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import type { IGameUnit } from '@/types/gameplay';

import type { IBattleSurface } from './BattleSurface';

import { useUnitCycle, type IUnitCycle } from './useUnitCycle';

/** Camera focus only. Cycling never selects another actor in the command store. */
export function useAllyCycle(
  allies: readonly IGameUnit[],
  current: string | null,
  surface: IBattleSurface | null,
): IUnitCycle | null {
  return useUnitCycle(allies, current, surface?.focusUnit);
}
