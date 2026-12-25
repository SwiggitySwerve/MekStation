/**
 * Blood Stalker: once in a battle, before the unit fires, its pilot names one
 * enemy to hunt. Shots at it get -1 and at anyone else +2
 * (`calculateBloodStalkerModifier`) until it leaves the battle, and no other
 * can be named then. MegaMek 48fcb2f64 Entity.java:18899-18908,
 * TWGameManager.java:11282-11293, ServerHelper.java:513-520.
 */
import type {
  IEquipmentOrder,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';
import type { IEquipmentSwitchedPayload } from '@/types/gameplay/GameSessionStatusEvents';

import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';

import type { IOrderLog } from './orderLog';

import { enemiesKnownTo, orderNames } from './orderSight';
import { hasSPA } from './spaModifiers/canonicalize';
import { getUnitOperability } from './unitOperability';

/** The `weaponId` of the order: `stalk:<targetId>`. */
const ORDER_PREFIX = 'stalk:';

/** The unit a Blood Stalker order names; undefined for any other order. */
export function stalkedBy(weaponId: string | undefined): string | undefined {
  return weaponId?.startsWith(ORDER_PREFIX)
    ? weaponId.slice(ORDER_PREFIX.length)
    : undefined;
}

export function bloodStalkerOrders(
  log: IOrderLog,
  unit: IUnitGameState,
  declared: readonly string[],
): readonly IEquipmentOrder[] {
  if (
    declared.length > 0 ||
    unit.designatedTargetId !== undefined ||
    !hasSPA(unit.abilities ?? [], 'blood_stalker')
  )
    return [];
  const chosen = log.events.some(
    ({ type, payload }) =>
      type === GameEventType.EquipmentSwitched &&
      (payload as IEquipmentSwitchedPayload).unitId === unit.id &&
      stalkedBy((payload as IEquipmentSwitchedPayload).weaponId) !== undefined,
  );
  if (chosen) return [];
  const enemies = enemiesKnownTo(log, unit);
  const names = orderNames(log, enemies);
  return enemies.map(({ id }, index) => ({
    weaponId: `${ORDER_PREFIX}${id}`,
    on: true,
    label: `Hunt ${names[index]}`,
    detail:
      'Blood Stalker, once in a battle: -1 to hit this unit and +2 to hit any other until it is gone.',
  }));
}

/** The hunt is over for a unit whose quarry has left the battle. */
export function withoutLostQuarry(
  unit: IUnitGameState,
  units: IGameState['units'],
): IUnitGameState {
  const quarry = units[unit.designatedTargetId ?? ''];
  return quarry && !getUnitOperability(quarry).onField
    ? { ...unit, designatedTargetId: undefined }
    : unit;
}
