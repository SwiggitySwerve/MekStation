import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';

import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { d6RollerFromDice, type DiceRoller } from '@/utils/gameplay/diceTypes';
import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import { lightStrayFires } from '@/utils/gameplay/hexFire';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';

/** Shared commit point for interactive and complete-game weapon phases. */
export function resolveWeaponPhaseAttacks(
  session: IGameSession,
  diceRoller: DiceRoller | undefined,
  weaponRosters: WeaponRostersByUnit | undefined,
  grid: IHexGrid | undefined,
): IGameSession {
  const fired = resolveAllAttacks(session, diceRoller, weaponRosters, grid);
  // Buildings the fire brought down fall once it is all resolved.
  const resolved = diceRoller
    ? collapseBuildings(
        lightStrayFires(fired, d6RollerFromDice(diceRoller), grid),
        session.events.length,
        d6RollerFromDice(diceRoller),
        grid,
      )
    : fired;
  applyChangedSessionTerrain(grid, session, resolved);
  return resolved;
}
