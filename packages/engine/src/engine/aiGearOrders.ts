import type { GearOrder } from '@/simulation/ai/AISwitchedGear';
import type { IGameSession } from '@/types/gameplay';

import { orderEquipmentSwitch } from '@/utils/gameplay/equipmentSwitch';
import { orderStealthArmor } from '@/utils/gameplay/stealthArmorSwitch';
import { giveUnitOrder } from '@/utils/gameplay/unitOrders';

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
