import type { IWeapon } from '@/simulation/ai/types';
import type { IGameSession, IGameState, IHexGrid } from '@/types/gameplay';

import { chooseArtilleryOrder } from '@/simulation/ai/artilleryOrders';
import { declareHexAttack } from '@/utils/gameplay/hexAttack';

import { sparedBy } from './aiHonor';
import { canUnitBeTargeted } from './GameEngine.phaseGuards';

/**
 * The session with the computer unit's artillery order, given after its other
 * fire; the same session when no hex is worth a shell.
 */
export function withArtilleryOrder(input: {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly weapons: readonly IWeapon[];
  readonly weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>;
  readonly grid: IHexGrid;
  /** The units this side knows of. */
  readonly known: IGameState['units'];
}): IGameSession {
  const { session, unitId, weapons, grid } = input;
  const side = session.currentState.units[unitId]?.side;
  const spared = sparedBy(session, side);
  const known = Object.fromEntries(
    Object.entries(input.known).filter(
      ([id, unit]) =>
        unit.side === side || (canUnitBeTargeted(unit) && !spared.has(id)),
    ),
  );
  const order = chooseArtilleryOrder({
    log: session,
    grid,
    unitId,
    weapons,
    weaponsByUnit: input.weaponsByUnit,
    known,
  });
  return order ? declareHexAttack(session, order, weapons, grid) : session;
}
