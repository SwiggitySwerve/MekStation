import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';

import { d6RollerFromDice, roll2d6 } from '@/utils/gameplay/diceTypes';
import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import {
  appendImplantReactions,
  resolveDetonations,
} from '@/utils/gameplay/suicideImplants';

/** Shared commit point for interactive and complete-game weapon phases. */
export function resolveWeaponPhaseAttacks(
  session: IGameSession,
  diceRoller: DiceRoller | undefined,
  weaponRosters: WeaponRostersByUnit | undefined,
  grid: IHexGrid | undefined,
): IGameSession {
  const dice = {
    d6Roller: d6RollerFromDice(diceRoller ?? (() => roll2d6())),
    grid,
  };
  // Detonations go off first, then the volleys, then what their dead set off.
  const detonated = resolveDetonations(session, dice);
  const resolved = resolveAllAttacks(
    detonated,
    diceRoller,
    weaponRosters,
    grid,
  );
  const reacted = appendImplantReactions(
    resolved,
    resolved.events.slice(session.events.length),
    dice,
  );
  applyChangedSessionTerrain(grid, session, reacted);
  return reacted;
}
