/**
 * Movement traversal commands — Evade only.
 *
 * `tactical-movement-intent-composer` (Single Movement Authority) removes the
 * dock's movement-verb buttons (Walk / Run / Sprint / Jump): the Movement Intent
 * Composer is now the sole surface for movement composition and mode selection.
 * Evade REMAINS a dock command because the movement composer design models Evade as
 * a Posture Action (no destination) — it is a posture toggle, not a locomotion
 * mode. Its hotkey comes from the tactical shortcut owner (`V`: `E` rotates the
 * focused tabletop/isometric map) and it keeps its
 * `movement` category so the composer's Posture Palette can reuse this command's
 * legality predicate as the single source of truth for Evade legality.
 */

import { runtimeStateUnavailableReason } from '@/lib/battle-session/planning/runtimeMovementStateAvailability';
import {
  GamePhase,
  MovementType,
  type ITacticalCommand,
  type ITacticalCommandContext,
} from '@/types/gameplay';
import { getMaxMP } from '@/utils/gameplay/movement';
import { proneTurnRefusal } from '@/utils/gameplay/movement/proneTurn';

import { postureShortcutFor } from '../../help/tacticalShortcuts';

const MovementEvadeCommand: ITacticalCommand = {
  id: 'movement.evade',
  category: 'movement',
  label: 'Evade',
  hotkey: postureShortcutFor('EVADE').key,
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: false,
  undoable: true,
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    if (unavailable) return { available: false, reason: unavailable };

    const modeUnavailable = evadeCapabilityUnavailableReason(ctx);
    if (modeUnavailable) return { available: false, reason: modeUnavailable };

    if (ctx.activeUnitProne === true && ctx.movementCapability) {
      const refusal = proneTurnRefusal(
        {
          prone: true,
          unitType: undefined,
          componentDamage: ctx.activeUnitComponentDamage,
          gyroType: ctx.activeUnitGyroType,
        },
        ctx.movementCapability,
        ctx.optionalRules,
        0,
        true,
      );
      if (refusal) return { available: false, reason: `${refusal}.` };
    }

    return { available: true };
  },
  commit() {
    return { actionId: 'lock', payload: { mode: 'evade' } };
  },
};

function evadeCapabilityUnavailableReason(
  ctx: ITacticalCommandContext,
): string | null {
  if (!ctx.movementCapability) return null;
  const { evadeBarred } = ctx.movementCapability;
  if (evadeBarred) return evadeBarred;
  const rawMP = getMaxMP(ctx.movementCapability, MovementType.Evade);
  if (rawMP <= 0) return 'No evade capability.';
  return null;
}

export const MovementTraversalCommands: readonly ITacticalCommand[] = [
  MovementEvadeCommand,
];
