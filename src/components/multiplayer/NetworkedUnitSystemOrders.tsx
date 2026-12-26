import React from 'react';

import { C3NetworkOrder } from '@/components/gameplay/C3NetworkOrder';
import { ChargeList } from '@/components/gameplay/TacticalActionDock/ChargeList';
import {
  boosterOrdersFor,
  CHARGE_QUESTION,
  chargeOrdersFor,
  CLEAR_TURRET_JAM_ORDER,
  clearWeaponJamOrder,
  detonationAmountFor,
  stealthArmorOrder,
  unitOrderText,
  weaponJamOrdersFor,
} from '@/components/gameplay/unitSystemOrders';
import { Button } from '@/components/ui/Button';
import {
  activateMovementEnhancementIntent,
  chooseC3NetworkIntent,
  clearTurretJamIntent,
  clearWeaponJamIntent,
  switchStealthArmorIntent,
  switchEquipmentIntent,
  unitOrderIntent,
} from '@/lib/multiplayer/gameIntentMap';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import {
  mayOrderStealthArmorSwitch,
  orderedStealthArmorOn,
} from '@/utils/gameplay/stealthArmorSwitch';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';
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
  const side = units[id]?.side;
  return (
    <>
      {/* Only for the sender's own unit; it closes when the side has moved. */}
      {side && (session.sideOwners?.[side] ?? side) === authorPeerId && (
        <C3NetworkOrder
          session={session}
          unitId={id}
          playerSide={side}
          disabled={!enabled}
          onAction={(_, payload) => {
            const peerId = payload?.peerId;
            if (typeof peerId === 'string' || peerId === null)
              onSendIntent(
                chooseC3NetworkIntent(authorPeerId, { unitId: id, peerId }),
              );
          }}
        />
      )}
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
      {weaponJamOrdersFor(session, id).map(({ weaponId, name }) => {
        const { label, detail } = clearWeaponJamOrder(name);
        return (
          <ConfirmedOrder
            {...shared}
            key={weaponId}
            testId={`clear-weapon-jam-button-${weaponId}`}
            label={label}
            title={`${label}?`}
            body={detail}
            confirmLabel={label}
            onConfirm={() =>
              onSendIntent(
                clearWeaponJamIntent(authorPeerId, { unitId: id, weaponId }),
              )
            }
          />
        );
      })}
      {equipmentOrders(session, id).map(
        ({ weaponId, on, label, detail, question }) => (
          <ConfirmedOrder
            key={weaponId ?? 'blue-shield'}
            {...shared}
            testId={`switch-equipment-button-${weaponId ?? 'blue-shield'}`}
            label={label}
            title={question?.title ?? `${label}?`}
            body={detail}
            confirmLabel={question?.confirm ?? label}
            harmless={question?.harmless}
            onConfirm={() =>
              onSendIntent(
                switchEquipmentIntent(authorPeerId, {
                  unitId: id,
                  on,
                  weaponId,
                }),
              )
            }
          />
        ),
      )}
      <ChargeList>
        {chargeOrdersFor(session, id).map(({ charge, label, detail }) => (
          <ConfirmedOrder
            key={label}
            {...shared}
            testId={`explode-charge-button-${charge.hex.q},${charge.hex.r}-${charge.damage}`}
            label={label}
            title={CHARGE_QUESTION.title}
            body={detail}
            confirmLabel={CHARGE_QUESTION.confirm}
            onConfirm={() =>
              onSendIntent(
                unitOrderIntent(authorPeerId, {
                  unitId: id,
                  order: 'detonate-charges',
                  charge,
                }),
              )
            }
          />
        ))}
      </ChargeList>
      {availableUnitOrders(session, id).map((order) => {
        const { label, detail } = unitOrderText(
          order,
          session.currentState.units[id]?.coreJamClearing,
        );
        return (
          <ConfirmedOrder
            key={order}
            {...shared}
            testId={`unit-order-${order}-button`}
            label={label}
            title={`${label}?`}
            body={detail}
            confirmLabel={label}
            amount={
              order === 'detonate'
                ? detonationAmountFor(session, id)
                : undefined
            }
            onConfirm={(troopers) =>
              onSendIntent(
                unitOrderIntent(authorPeerId, { unitId: id, order, troopers }),
              )
            }
          />
        );
      })}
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
