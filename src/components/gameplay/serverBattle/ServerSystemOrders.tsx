/**
 * The jam orders, Stealth Armor, MASC, Supercharger, a change of mode,
 * Climb, Descend and spotting beside the unit in a server battle, whose dock leaves
 * out the other commands. Dumping ammunition stands among the unit actions, or
 * behind one button at the unit while it chooses its shots. Each shows only
 * while the unit may do it;
 * spotting also shows, with the reason, when only the chosen enemy rules it out.
 */
import React from 'react';

import type {
  CommandAvailability,
  IGameSession,
  ITacticalCommand,
  ITacticalCommandContext,
  TacticalActionHandler,
} from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { availableUnitOrders } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

import { BattleOutlet, useBattleSurface } from '../compactBattle/BattleSurface';
import { commandMenuItems, MapMenuOrders } from '../compactBattle/MapMenu';
import { AmmoDumpShelf } from '../TacticalActionDock/AmmoDumpShelf';
import { ChargeList } from '../TacticalActionDock/ChargeList';
import {
  buildUnitSystemCommands,
  isAmmoDumpCommand,
  isChargeCommand,
} from '../TacticalActionDock/commands/facingCommands';
import { buildBoosterCommands } from '../TacticalActionDock/commands/movementCommands';
import { buildMovementStateOrderCommands } from '../TacticalActionDock/commands/movementStateOrderCommands';
import { buildRuntimeAltitudeCommands } from '../TacticalActionDock/commands/runtimeAltitudeCommands';
import {
  isSpotTargetRefused,
  UtilityRequestSpotCommand,
} from '../TacticalActionDock/commands/utilityCommands';
import {
  CommandButton,
  resolveAvailability,
} from '../TacticalActionDock/TacticalActionDock.commandButton';
import { useTacticalCommandDispatch } from '../TacticalActionDock/useTacticalCommandDispatch';
import {
  boosterOrdersFor,
  chargeOrdersFor,
  detonationAmountFor,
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
  const spotRefused = isSpotTargetRefused(ctx);
  const shooting = !!useBattleSurface()?.shooting;
  const commands = [
    ...buildUnitSystemCommands({
      activeUnitCanClearTurretJam: mayOrderTurretJamCleared(session, unitId),
      activeUnitWeaponJams: weaponJamOrdersFor(session, unitId),
      activeUnitStealthArmorOrder: stealthArmorOrderFor(session, unitId),
      activeUnitEquipmentOrders: equipmentOrders(session, unitId),
      activeUnitOrders: availableUnitOrders(session, unitId),
      activeUnitCharges: chargeOrdersFor(session, unitId),
      activeUnitDetonation: detonationAmountFor(session, unitId),
      activeUnitAttacksWhileClearing:
        session.currentState.units[unitId ?? '']?.coreJamClearing,
    }),
    ...buildBoosterCommands(boosterOrdersFor(session, unitId)),
    ...(ctx.phase === GamePhase.Movement
      ? buildMovementStateOrderCommands(ctx, true).filter(
          (command) => command.availability(ctx).available,
        )
      : []),
    ...buildRuntimeAltitudeCommands(ctx).filter(
      (command) => command.availability(ctx).available,
    ),
    ...(spotRefused || UtilityRequestSpotCommand.availability(ctx).available
      ? [UtilityRequestSpotCommand]
      : []),
  ];
  const button = (command: ITacticalCommand) => (
    <CommandButton
      key={command.id}
      command={command}
      availability={resolveAvailability(command, ctx, commandGate)}
      showReason={spotRefused && command === UtilityRequestSpotCommand}
      onActivate={(trigger) => dispatchCommand(command, trigger)}
    />
  );
  const dumps = commands.filter(isAmmoDumpCommand);
  const charges = commands.filter(isChargeCommand);
  return (
    <>
      <BattleOutlet into="systems">
        <ChargeList>{charges.map(button)}</ChargeList>
        {commands
          .filter(
            (command) => !dumps.includes(command) && !charges.includes(command),
          )
          .map(button)}
        {shooting && dumps.length > 0 && (
          <AmmoDumpShelf>{dumps.map(button)}</AmmoDumpShelf>
        )}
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
      {!shooting && dumps.length > 0 && (
        <BattleOutlet into="actions">
          {/* One button per bin, with a long name: it wraps in the panel. */}
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 [&_button]:py-1 [&_button]:text-left [&_button]:whitespace-normal [&>*]:max-w-full">
            {dumps.map(button)}
          </div>
        </BattleOutlet>
      )}
      {confirmationDialog}
    </>
  );
}
