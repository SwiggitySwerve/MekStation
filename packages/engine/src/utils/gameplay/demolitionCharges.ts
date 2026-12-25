/**
 * Infantry's demolition charges (TO:AUE p. 152, MegaMek 48fcb2f64a1b,
 * LayExplosivesAttackAction.java). Troopers in the hex of a building or bridge
 * work on a charge for up to six turns and do nothing else meanwhile. Once it is set,
 * their side can set it off at the end of any later turn.
 */
import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { structureIn } from './demolitionOrders';
import { DEMOLITION_CHARGE_ID, DEMOLITION_TURNS } from './demolitionState';
import { damageStructure } from './fuelTankBlast';
import { createEventBase } from './gameEvents/base';
import { appendEvent } from './gameSessionEvents';
import { hexEquals } from './hexMath';

/**
 * End of the turn (TWGameManager.java:16451-16595): a charge worked on for six
 * turns is set, then the ones the players set off explode.
 */
export function resolveDemolition(
  session: IGameSession,
  dice: {
    readonly d6Roller: D6Roller;
    readonly grid: IHexGrid | undefined;
  },
): IGameSession {
  let next = session;
  const { turn } = session.currentState;
  const base = (type: GameEventType, unitId: string) =>
    createEventBase(
      next.id,
      next.events.length,
      type,
      turn,
      GamePhase.End,
      unitId,
    );
  for (const unit of Object.values(session.currentState.units)) {
    if (
      (unit.layingCharges?.turns ?? 0) >= DEMOLITION_TURNS &&
      !unit.destroyed &&
      hexEquals(unit.layingCharges!.hex, unit.position)
    )
      next = appendEvent(next, {
        ...base(GameEventType.UnitOrderGiven, unit.id),
        payload: { unitId: unit.id, order: 'set-charges' },
      });
  }
  for (const charge of next.currentState.demolitionCharges ?? []) {
    if (!charge.setOffBy) continue;
    const targetKind = structureIn(next, charge.hex);
    if (!dice.grid || !targetKind) continue;
    next = appendEvent(next, {
      ...base(GameEventType.HexAttackResolved, charge.setOffBy),
      payload: {
        attackerId: charge.setOffBy,
        hex: charge.hex,
        targetKind,
        weaponId: DEMOLITION_CHARGE_ID,
        weaponName: 'Demolition Charge',
        roll: 0,
        toHitNumber: 0,
        hit: true,
        damage: charge.damage,
        heat: 0,
        shotsFired: 0,
      },
    });
    next = damageStructure(
      next,
      {
        hex: charge.hex,
        damage: charge.damage,
        attackerId: charge.setOffBy,
      },
      dice,
    );
  }
  return next;
}
