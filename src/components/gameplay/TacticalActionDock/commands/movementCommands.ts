/**
 * Movement command family - walk, run, sprint, evade, jump, stand-up,
 * posture transitions, MASC/Supercharger activation, cancel.
 *
 * Command adapters bind to `activeUnitId` (whose turn it is)
 * from the tactical shell. Availability predicates are PURE - same input,
 * same output, no store reads. The dock and context menus call these
 * factories with the same context and surface the same commands.
 *
 * Engine integration is via the existing `onAction(actionId, payload?)`
 * channel - `commit()` returns the actionId string and mode payload the
 * dock forwards to the `GameplayLayout` plumbing.
 */

import type {
  ITacticalCommand,
  ITacticalCommandContext,
  MovementEnhancementActivationKind,
} from '@/types/gameplay';

import { runtimeStateUnavailableReason } from '@/lib/battle-session/planning/runtimeMovementStateAvailability';
import { GamePhase } from '@/types/gameplay';

import * as movementAvailability from './movementCommandAvailability';
import { MovementPostureCommands } from './movementPostureCommands';
import { MovementTraversalCommands } from './movementTraversalCommands';
import { buildRuntimeMovementStateCommands } from './runtimeMovementStateCommands';

/**
 * Build the movement-family command list for the current active unit.
 *
 * No owner check happens here: the list does not depend on whether the
 * viewer owns the active unit.
 */
export function buildMovementCommands(
  ctx?: ITacticalCommandContext,
): readonly ITacticalCommand[] {
  // While the Movement Intent Composer is active it is the SOLE home for
  // posture and traversal verbs (its PosturePalette imports the command arrays
  // directly, so legality stays single-sourced). The dock keeps only
  // equipment/state commands so the same verb never renders on two surfaces.
  const composerOwnsComposition = ctx?.movementComposerActive === true;
  // A unit that mounts no MASC / Supercharger must not surface the
  // activation button at all — the engine refuses the action anyway.
  // `undefined` (contexts without the flag) shows the button.
  const showMASC = ctx?.activeUnitHasMASC !== false;
  const showSupercharger = ctx?.activeUnitHasSupercharger !== false;
  return [
    ...(composerOwnsComposition ? [] : MovementTraversalCommands),
    ...(composerOwnsComposition ? [] : MovementPostureCommands),
    ...buildBoosterCommands([
      ...(showMASC ? (['MASC'] as const) : []),
      ...(showSupercharger ? (['Supercharger'] as const) : []),
    ]),
    ...buildRuntimeMovementStateCommands(ctx),
    MovementCancelCommand,
  ];
}

/** The buttons that arm these boosters. */
export function buildBoosterCommands(
  boosters: readonly MovementEnhancementActivationKind[],
): readonly ITacticalCommand[] {
  return boosters.map((booster) =>
    booster === 'MASC'
      ? MovementActivateMASCCommand
      : MovementActivateSuperchargerCommand,
  );
}

// MASC/Supercharger activation routes through the `activate-masc` /
// `activate-supercharger` action ids that `useGameplayStore` forwards to
// `InteractiveSession.activateMovementEnhancement`. The engine refuses
// activation for units without the equipment.
const MovementActivateMASCCommand: ITacticalCommand = {
  ...movementSupportCommandBase(true),
  id: 'movement.activate-masc',
  label: 'Activate MASC',
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    return unavailable
      ? { available: false, reason: unavailable }
      : { available: true };
  },
  commit() {
    return { actionId: 'activate-masc', payload: {} };
  },
};

const MovementActivateSuperchargerCommand: ITacticalCommand = {
  ...movementSupportCommandBase(true),
  id: 'movement.activate-supercharger',
  label: 'Activate Supercharger',
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    return unavailable
      ? { available: false, reason: unavailable }
      : { available: true };
  },
  commit() {
    return { actionId: 'activate-supercharger', payload: {} };
  },
};

export const MOVEMENT_CANCEL_COMMAND = 'movement.cancel';

const MovementCancelCommand: ITacticalCommand = {
  ...movementSupportCommandBase(false),
  id: MOVEMENT_CANCEL_COMMAND,
  label: 'Cancel',
  availability(ctx) {
    // Cancel is ALWAYS available during Movement - its job is to
    // clear a partial preview. No disabled-reason branch.
    const unavailable =
      movementAvailability.movementActiveUnitLockUnavailableReason(
        ctx,
        'Nothing to cancel.',
      );
    return unavailable
      ? { available: false, reason: unavailable }
      : { available: true };
  },
  commit() {
    return { actionId: 'cancel', payload: {} };
  },
};

function movementSupportCommandBase(
  undoable: boolean,
): Pick<
  ITacticalCommand,
  'category' | 'phaseConstraints' | 'requiresConfirmation' | 'undoable'
> {
  return {
    category: 'movement',
    phaseConstraints: [GamePhase.Movement],
    requiresConfirmation: false,
    undoable,
  };
}
