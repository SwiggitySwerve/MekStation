import type { IGameSession, IHexGrid } from '@/types/gameplay';
import type { D6Roller, DiceRoller } from '@/utils/gameplay/diceTypes';
import type { WeaponRostersByUnit } from '@/utils/gameplay/gameSessionAttackResolution';
import type { IPhysicalAttackContext } from '@/utils/gameplay/gameSessionPhysicalHelpers';

import { resolveSwarmDamage } from '@/utils/gameplay/battlearmor/swarmSession';
import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { d6RollerFromDice, diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { resolveAllAttacks } from '@/utils/gameplay/gameSession';
import { resolveAntiMekOrders } from '@/utils/gameplay/gameSessionPhysical';
import { lightStrayFires } from '@/utils/gameplay/hexFire';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import {
  appendImplantReactions,
  resolveDetonations,
} from '@/utils/gameplay/suicideImplants';

/**
 * Shared commit point for interactive and complete-game weapon phases:
 * detonated implants, leg attacks, the volleys, the damage of squads already
 * attached, the squads that attach or let go, then what the phase's dead set
 * off. A squad that attaches now does its damage from the next turn on.
 */
export function resolveWeaponPhaseAttacks(
  session: IGameSession,
  options: {
    readonly diceRoller: DiceRoller | undefined;
    readonly d6Roller: D6Roller;
    readonly weaponRosters: WeaponRostersByUnit | undefined;
    readonly physicalContexts: () => Map<string, IPhysicalAttackContext>;
    readonly grid: IHexGrid | undefined;
  },
): IGameSession {
  const { d6Roller, diceRoller, grid, physicalContexts, weaponRosters } =
    options;
  const antiMek = (current: IGameSession, orders: 'legs' | 'swarms') =>
    resolveAntiMekOrders(
      current,
      orders,
      physicalContexts(),
      diceRoller ?? diceRollerFromD6(d6Roller),
      grid,
    );
  const dice = { d6Roller, grid };
  const detonated = resolveDetonations(session, dice);
  const struck = antiMek(detonated, 'legs');
  const fired = resolveAllAttacks(struck, diceRoller, weaponRosters, grid);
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
  const swarmed = antiMek(
    resolveSwarmDamage(resolved, d6Roller, grid),
    'swarms',
  );
  return appendImplantReactions(
    swarmed,
    swarmed.events.slice(session.events.length),
    dice,
  );
}
