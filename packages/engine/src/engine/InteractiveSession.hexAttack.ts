import {
  declareHexAttack,
  type IHexAttackOrder,
} from '@/utils/gameplay/hexAttack';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';

import { tryFinalizeAndPublishInteractiveSession } from './InteractiveSession.lifecycle';

/** Commit a unit's declared fire at a hex to the battle. */
export function applyInteractiveSessionHexAttackCommand(
  context: IInteractiveSessionRuntimeContext,
  order: IHexAttackOrder,
): void {
  context.setSession(
    declareHexAttack(
      context.getSession(),
      order,
      context.weaponsByUnit.get(order.attackerId) ?? [],
      context.grid,
      context.tonnageByUnit.get(order.attackerId),
    ),
  );
  tryFinalizeAndPublishInteractiveSession(context);
}
