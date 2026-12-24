/**
 * The jam orders, Stealth Armor, MASC and Supercharger beside the unit in a
 * server battle, whose dock leaves out the other commands. Each shows only
 * while the unit may do it.
 */
import React from 'react';

import type {
  CommandAvailability,
  IGameSession,
  ITacticalCommandContext,
  TacticalActionHandler,
} from '@/types/gameplay';

import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

import { BattleOutlet } from '../compactBattle/BattleSurface';
import { commandMenuItems, MapMenuOrders } from '../compactBattle/MapMenu';
import { buildUnitSystemCommands } from '../TacticalActionDock/commands/facingCommands';
import { buildBoosterCommands } from '../TacticalActionDock/commands/movementCommands';
import {
  CommandButton,
  resolveAvailability,
} from '../TacticalActionDock/TacticalActionDock.commandButton';
import { useTacticalCommandDispatch } from '../TacticalActionDock/useTacticalCommandDispatch';
import {
  boosterOrdersFor,
  stealthArmorOrderFor,
  weaponJamOrdersFor,
} from '../unitSystemOrders';

export function ServerSystemOrders({
  session,
  unitId,
  ctx,
  commandGate,
  onAction,
}: {
  readonly session: IGameSession;
  /** The player's unit that acts now, or none. */
  readonly unitId: string | null;
  readonly ctx: ITacticalCommandContext;
  readonly commandGate?: CommandAvailability;
  readonly onAction: TacticalActionHandler;
}): React.ReactElement {
  const { dispatchCommand, confirmationDialog } = useTacticalCommandDispatch({
    ctx,
    commandGate,
    gmIntervention: undefined,
    onAction,
    onGmPreview: () => {},
  });
  const commands = [
    ...buildUnitSystemCommands({
      activeUnitCanClearTurretJam: mayOrderTurretJamCleared(session, unitId),
      activeUnitWeaponJams: weaponJamOrdersFor(session, unitId),
      activeUnitStealthArmorOrder: stealthArmorOrderFor(session, unitId),
      activeUnitEquipmentOrders: equipmentOrders(session, unitId),
      activeUnitOrders: availableUnitOrders(session, unitId),
    }),
    ...buildBoosterCommands(boosterOrdersFor(session, unitId)),
  ];
  return (
    <>
      <BattleOutlet into="systems">
        {commands.map((command) => (
          <CommandButton
            key={command.id}
            command={command}
            availability={resolveAvailability(command, ctx, commandGate)}
            onActivate={(trigger) => dispatchCommand(command, trigger)}
          />
        ))}
      </BattleOutlet>
      <MapMenuOrders
        items={commandMenuItems(
          commands.filter(
            (command) =>
              resolveAvailability(command, ctx, commandGate).available,
          ),
          dispatchCommand,
        )}
      />
      {confirmationDialog}
    </>
  );
}
