/**
 * Clear Turret Jam and Stealth Armor beside the unit in a server battle, whose
 * dock leaves out the other commands. Each shows only while the unit may do it.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import type {
  CommandAvailability,
  IGameSession,
  ITacticalCommandContext,
  TacticalActionHandler,
} from '@/types/gameplay';

import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';

import { BattleOutlet } from '../compactBattle/BattleSurface';
import { buildUnitSystemCommands } from '../TacticalActionDock/commands/facingCommands';
import {
  CommandButton,
  resolveAvailability,
} from '../TacticalActionDock/TacticalActionDock.commandButton';
import { useTacticalCommandDispatch } from '../TacticalActionDock/useTacticalCommandDispatch';
import { stealthArmorOrderFor } from '../unitSystemOrders';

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
  const commands = buildUnitSystemCommands({
    activeUnitCanClearTurretJam: mayOrderTurretJamCleared(session, unitId),
    activeUnitStealthArmorOrder: stealthArmorOrderFor(session, unitId),
  });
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
      {confirmationDialog}
    </>
  );
}
