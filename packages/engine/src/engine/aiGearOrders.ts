import type { GearOrder } from '@/simulation/ai/AISwitchedGear';
import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { IOrderLog } from '@/utils/gameplay/orderLog';

import {
  equipmentSwitchedEvent,
  orderEquipmentSwitch,
} from '@/utils/gameplay/equipmentSwitch';
import {
  orderStealthArmor,
  stealthArmorSwitchedEvent,
} from '@/utils/gameplay/stealthArmorSwitch';
import { ecmOrderEvent, giveUnitOrder } from '@/utils/gameplay/unitOrders';

/** The session with the order given, or the same one when it is refused. */
export function giveGearOrder(
  session: IGameSession,
  unitId: string,
  order: GearOrder,
): IGameSession {
  switch (order.kind) {
    case 'SwitchEquipment':
      return orderEquipmentSwitch(session, unitId, order.on, order.weaponId);
    case 'SwitchStealthArmor':
      return orderStealthArmor(session, unitId, order.on);
    case 'UnitOrder':
      return giveUnitOrder(session, unitId, order.order);
  }
}

/**
 * The same order for a battle with no session, from a unit that has its
 * activation: the event to record, or undefined when it is refused.
 */
export function gearOrderEvent(
  log: IOrderLog,
  unitId: string,
  order: GearOrder,
): IGameEvent | undefined {
  switch (order.kind) {
    case 'SwitchEquipment':
      return equipmentSwitchedEvent(log, unitId, order.on, order.weaponId);
    case 'SwitchStealthArmor':
      return stealthArmorSwitchedEvent(log, unitId, order.on);
    case 'UnitOrder':
      return ecmOrderEvent(log, unitId, order.order);
  }
}
