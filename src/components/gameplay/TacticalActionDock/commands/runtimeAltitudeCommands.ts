import {
  altitudeChange,
  climbUnavailableReason,
  descendUnavailableReason,
  hasVehicleAltitudeControl,
} from '@/lib/battle-session/planning/runtimeAltitudeRules';
import {
  GamePhase,
  type ITacticalCommand,
  type ITacticalCommandContext,
} from '@/types/gameplay';

export function buildRuntimeAltitudeCommands(
  ctx: ITacticalCommandContext | undefined,
): readonly ITacticalCommand[] {
  return hasVehicleAltitudeControl(ctx) ? RuntimeAltitudeControlCommands : [];
}

function altitudeCommand(
  id: string,
  label: string,
  step: 1 | -1,
  unavailableReason: (ctx: ITacticalCommandContext) => string | null,
): ITacticalCommand {
  return {
    id,
    category: 'movement',
    label,
    phaseConstraints: [GamePhase.Movement],
    requiresConfirmation: false,
    undoable: true,
    availability(ctx) {
      const reason = unavailableReason(ctx);
      return reason ? { available: false, reason } : { available: true };
    },
    commit: (ctx) => ({
      actionId: 'runtime-movement-state',
      payload: altitudeChange(ctx, step),
    }),
  };
}

const RuntimeAltitudeControlCommands: readonly ITacticalCommand[] = [
  altitudeCommand('movement.altitudeUp', 'Climb', 1, climbUnavailableReason),
  altitudeCommand(
    'movement.altitudeDown',
    'Descend',
    -1,
    descendUnavailableReason,
  ),
];
