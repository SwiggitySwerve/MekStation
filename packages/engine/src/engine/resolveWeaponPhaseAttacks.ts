/** @spec openspec/specs/game-engine-orchestration/spec.md */
import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';

import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';

/** Shared commit point for interactive and complete-game weapon phases. */
export function resolveWeaponPhaseAttacks(
  session: IGameSession,
  diceRoller: DiceRoller | undefined,
  weaponRosters: WeaponRostersByUnit | undefined,
  grid: IHexGrid | undefined,
): IGameSession {
  const resolved = resolveAllAttacks(session, diceRoller, weaponRosters, grid);
  applyChangedSessionTerrain(grid, session, resolved);
  return resolved;
}
