/**
 * Infantry's demolition charges (TO:AUE p. 152, MegaMek 48fcb2f64a1b,
 * LayExplosivesAttackAction.java). Troopers in a building's hex work on a
 * charge for up to six turns and do nothing else meanwhile. Once it is set,
 * their side can set it off at the end of any later turn.
 */
import type {
  IDemolitionCharge,
  IGameSession,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType, GamePhase } from '@/types/gameplay';

import type { IOrderLog } from './orderLog';

import { swarmHostId } from './battlearmor/swarm';
import { airborneTerrainFeaturesFromSession } from './combatAirborneTerrain';
import { computeBuildingDamageTerrainChange } from './damageableCover';
import {
  carriesCharges,
  chargeDamage,
  DEMOLITION_CHARGE_ID,
  DEMOLITION_TURNS,
  type DemolitionOrder,
} from './demolitionState';
import { createEventBase } from './gameEvents/base';
import { createTerrainChangedEvent } from './gameEvents/status';
import { appendEvent } from './gameSessionEvents';
import { hexEquals } from './hexMath';
import { isTargetableBuilding } from './hexTarget';
import { effectiveSessionGrid } from './sessionTerrain';

/** Whether a building that can be damaged stands in the hex. */
export function buildingStands(
  log: Pick<IGameSession, 'events' | 'currentState'>,
  hex: IDemolitionCharge['hex'],
): boolean {
  return airborneTerrainFeaturesFromSession(log, hex).some(
    isTargetableBuilding,
  );
}

/** Whether the unit may be given the order in its weapon phase turn. */
export function mayOrderDemolition(
  log: IOrderLog,
  unit: IUnitGameState,
  order: DemolitionOrder,
): boolean {
  if (log.currentState.phase !== GamePhase.WeaponAttack) return false;
  switch (order) {
    case 'lay-charges':
      return (
        !unit.layingCharges &&
        carriesCharges(unit) &&
        swarmHostId(unit) === undefined &&
        buildingStands(log, unit.position)
      );
    case 'set-charges':
      // Also when the building fell meanwhile, so the troopers are free again.
      return chargeDamage(unit) > 0;
    case 'detonate-charges':
      return (log.currentState.demolitionCharges ?? []).some(
        (charge) =>
          charge.side === unit.side &&
          !charge.setOffBy &&
          buildingStands(log, charge.hex),
      );
  }
}

/**
 * End of the turn (TWGameManager.java:16451-16595): a charge worked on for six
 * turns is set, then the ones the players set off explode.
 */
export function resolveDemolition(
  session: IGameSession,
  grid: IHexGrid | undefined,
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
    const board = effectiveSessionGrid(next, grid);
    const change =
      board &&
      computeBuildingDamageTerrainChange({
        grid: board,
        coord: charge.hex,
        damage: charge.damage,
        attackerId: charge.setOffBy,
      });
    if (!change) continue;
    next = appendEvent(next, {
      ...base(GameEventType.HexAttackResolved, charge.setOffBy),
      payload: {
        attackerId: charge.setOffBy,
        hex: charge.hex,
        targetKind: 'building',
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
    next = appendEvent(
      next,
      createTerrainChangedEvent(
        next.id,
        next.events.length,
        turn,
        GamePhase.End,
        change,
      ),
    );
  }
  return next;
}
