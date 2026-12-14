import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';

import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import { applyTerrainOverridesToGrid } from '@/utils/gameplay/terrainState';

/** Shared commit point for interactive and complete-game weapon phases. */
export function resolveWeaponPhaseAttacks(
  session: IGameSession,
  diceRoller: DiceRoller | undefined,
  weaponRosters: WeaponRostersByUnit | undefined,
  grid: IHexGrid | undefined,
): IGameSession {
  const resolved = resolveAllAttacks(session, diceRoller, weaponRosters, grid);
  const overrides = resolved.currentState.terrainOverrides;
  if (grid && overrides !== session.currentState.terrainOverrides) {
    applyTerrainOverridesToGrid(grid, overrides);
  }
  return resolved;
}
