import React from 'react';

import {
  boosterOrdersFor,
  CLEAR_TURRET_JAM_ORDER,
  stealthArmorOrder,
} from '@/components/gameplay/unitSystemOrders';
import { Button } from '@/components/ui/Button';
import {
  activateMovementEnhancementIntent,
  clearTurretJamIntent,
  switchStealthArmorIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

import type { IActionControlContext } from './NetworkedGameSurface.actionContext';

import { ConfirmedOrder } from './NetworkedConfirmedOrder';

/** A unit's system orders, each only while the unit may do it. */
export function UnitSystemOrders({
  context,
  id,
}: {
  readonly context: IActionControlContext;
  readonly id: string;
}): React.ReactElement {
  const { session, authorPeerId, onSendIntent, enabled, describedBy } = context;
  const { turn, phase, units } = session.currentState;
  const shared = {
    enabled,
    describedBy,
    authorityKey: [session.id, turn, phase, id].join(':'),
  };
  const armorOn = orderedStealthArmorOn(units[id]);
  const armor = stealthArmorOrder(armorOn ? 'off' : 'on');
  return (
    <>
      {boosterOrdersFor(session, id).map((enhancement) => (
        <Button
          key={enhancement}
          type="button"
          size="sm"
          aria-describedby={describedBy}
          disabled={!enabled}
          onClick={() =>
            onSendIntent(
              activateMovementEnhancementIntent(authorPeerId, {
                unitId: id,
                enhancement,
              }),
            )
          }
        >
          Activate {enhancement}
        </Button>
      ))}
      {mayOrderTurretJamCleared(session, id) && (
        <ConfirmedOrder
          {...shared}
          testId="clear-turret-jam-button"
          label={CLEAR_TURRET_JAM_ORDER.label}
          title={`${CLEAR_TURRET_JAM_ORDER.label}?`}
          body={CLEAR_TURRET_JAM_ORDER.detail}
          confirmLabel={CLEAR_TURRET_JAM_ORDER.label}
          onConfirm={() =>
            onSendIntent(clearTurretJamIntent(authorPeerId, { unitId: id }))
          }
        />
      )}
      {mayOrderStealthArmorSwitch(session, id) && (
        <ConfirmedOrder
          {...shared}
          testId="stealth-armor-button"
          label={armor.label}
          title={`${armor.label}?`}
          body={armor.detail}
          confirmLabel={armor.label}
          onConfirm={() =>
            onSendIntent(
              switchStealthArmorIntent(authorPeerId, {
                unitId: id,
                on: !armorOn,
              }),
            )
          }
        />
      )}
    </>
  );
}
