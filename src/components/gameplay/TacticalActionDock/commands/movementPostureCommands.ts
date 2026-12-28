import { getHeatMovementPenalty } from '@/constants/heat';
import { runtimeStateUnavailableReason } from '@/lib/battle-session/planning/runtimeMovementStateAvailability';
import {
  GamePhase,
  MovementType,
  type ITacticalCommand,
} from '@/types/gameplay';
import {
  getHullDownEntryCost,
  getMaxMP,
  getStandingCost,
  hullDownSupportDestroyedReason,
  isMekStyleHullDownExitCapability,
} from '@/utils/gameplay/movement';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';
import { carefulStandRefusal } from '@/utils/gameplay/movement/movingOnAfterFall';
import { proneTurnRefusal } from '@/utils/gameplay/movement/proneTurn';
import { destroyedGyroBlockedReason } from '@/utils/gameplay/movement/runtimeCapability';

import { commitStaticAction } from './commandDescriptorHelpers';

const MovementStandCommand: ITacticalCommand = {
  id: 'movement.stand',
  category: 'movement',
  label: 'Stand Up',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: false,
  undoable: true,
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    if (unavailable) return { available: false, reason: unavailable };
    if (ctx.activeUnitProne !== true && ctx.activeUnitHullDown !== true) {
      return { available: false, reason: 'Unit is not prone or hull-down.' };
    }
    if (!ctx.movementCapability) {
      return { available: false, reason: 'No movement capability.' };
    }
    if (
      ctx.activeUnitProne !== true &&
      !isMekStyleHullDownExitCapability(ctx.movementCapability)
    ) {
      return {
        available: false,
        reason:
          'Hull-down stand action is only available for Mek-style movement.',
      };
    }
    if (ctx.activeUnitProne === true && ctx.activeUnitStandUpImpossibleReason) {
      return {
        available: false,
        reason: ctx.activeUnitStandUpImpossibleReason,
      };
    }
    if (ctx.movementCapability.walkMP <= 0) {
      return { available: false, reason: 'Unit cannot stand.' };
    }
    const standingCost = getStandingCost(ctx.movementCapability);
    const heatPenalty = getHeatMovementPenalty(ctx.activeUnitHeat ?? 0);
    const effectiveWalkMP = getMaxMP(
      ctx.movementCapability,
      MovementType.Walk,
      heatPenalty,
    );
    const effectiveRunMP = getMaxMP(
      ctx.movementCapability,
      MovementType.Run,
      heatPenalty,
    );
    // A unit moving on after a fall has only the MP it has not used.
    const spent = ctx.activeUnitMpSpentBeforeFall ?? 0;
    if (Math.max(effectiveWalkMP, effectiveRunMP) - spent < standingCost) {
      return {
        available: false,
        reason:
          spent > 0
            ? `Needs ${standingCost} MP to stand; not enough MP is left after the fall.`
            : heatPenalty > 0
              ? `Needs ${standingCost} MP to stand after heat penalty.`
              : `Needs ${standingCost} MP to stand.`,
      };
    }
    return { available: true };
  },
  commit: commitStaticAction('stand'),
};

const MovementCarefulStandCommand: ITacticalCommand = {
  id: 'movement.carefulStand',
  category: 'movement',
  label: 'Careful Stand',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: false,
  undoable: true,
  availability(ctx) {
    const base = MovementStandCommand.availability(ctx);
    if (!base.available) return base;
    if (ctx.activeUnitHullDown === true && ctx.activeUnitProne !== true) {
      return {
        available: false,
        reason: 'Careful Stand is only available when prone.',
      };
    }
    if (!ctx.movementCapability) {
      return { available: false, reason: 'No movement capability.' };
    }
    const tooMuchUsed = carefulStandRefusal(
      ctx.activeUnitMpSpentBeforeFall ?? 0,
    );
    if (tooMuchUsed) return { available: false, reason: `${tooMuchUsed}.` };
    const heatPenalty = getHeatMovementPenalty(ctx.activeUnitHeat ?? 0);
    const effectiveWalkMP = getMaxMP(
      ctx.movementCapability,
      MovementType.Walk,
      heatPenalty,
    );
    if (effectiveWalkMP <= 2) {
      return {
        available: false,
        reason:
          heatPenalty > 0
            ? 'Careful Stand needs more than 2 walk MP after heat penalty.'
            : 'Careful Stand needs more than 2 walk MP.',
      };
    }
    return { available: true };
  },
  commit: commitStaticAction('stand-careful', { mode: 'careful' }),
};

const MovementHullDownCommand: ITacticalCommand = {
  id: 'movement.hullDown',
  category: 'movement',
  label: 'Hull Down',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: false,
  undoable: true,
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    if (unavailable) return { available: false, reason: unavailable };
    if (ctx.activeUnitHullDown === true) {
      return { available: false, reason: 'Unit is already hull-down.' };
    }
    if (!ctx.movementCapability) {
      return { available: false, reason: 'No movement capability.' };
    }
    if (!isMekStyleHullDownExitCapability(ctx.movementCapability)) {
      return {
        available: false,
        reason: 'Hull-down entry is only available for Mek-style movement.',
      };
    }
    const entryUnit = {
      componentDamage: ctx.activeUnitComponentDamage,
      destroyedLocations: ctx.activeUnitDestroyedLocations ?? [],
      hullDown: ctx.activeUnitHullDown ?? false,
      prone: ctx.activeUnitProne ?? false,
    };
    const destroyedSupportReason = hullDownSupportDestroyedReason(
      entryUnit,
      ctx.movementCapability,
    );
    if (destroyedSupportReason) {
      return { available: false, reason: `${destroyedSupportReason}.` };
    }
    const hullDownEntryCost = getHullDownEntryCost(
      entryUnit,
      ctx.movementCapability,
    );
    const heatPenalty = getHeatMovementPenalty(ctx.activeUnitHeat ?? 0);
    const effectiveWalkMP = getMaxMP(
      ctx.movementCapability,
      MovementType.Walk,
      heatPenalty,
    );
    // An evading 'Mech is running (MoveStep.java:2256), so it has that MP.
    const evadeMP = ctx.movementCapability.evadeBarred
      ? 0
      : getMaxMP(ctx.movementCapability, MovementType.Evade, heatPenalty);
    if (Math.max(effectiveWalkMP, evadeMP) < hullDownEntryCost) {
      return {
        available: false,
        reason:
          heatPenalty > 0
            ? `Needs ${hullDownEntryCost} MP to enter hull-down after heat penalty.`
            : `Needs ${hullDownEntryCost} MP to enter hull-down.`,
      };
    }
    return { available: true };
  },
  commit: commitStaticAction('hull-down'),
};

const MovementGoProneCommand: ITacticalCommand = {
  id: 'movement.goProne',
  category: 'movement',
  label: 'Go Prone',
  phaseConstraints: [GamePhase.Movement],
  requiresConfirmation: false,
  undoable: true,
  availability(ctx) {
    const unavailable = runtimeStateUnavailableReason(ctx);
    if (unavailable) return { available: false, reason: unavailable };
    if (ctx.activeUnitProne === true) {
      return { available: false, reason: 'Unit is already prone.' };
    }
    if (!ctx.movementCapability) {
      return { available: false, reason: 'No movement capability.' };
    }
    if (!isMekStyleHullDownExitCapability(ctx.movementCapability)) {
      return {
        available: false,
        reason: 'Go Prone is only available for Mek-style movement.',
      };
    }
    // From hull down the drop costs no MP, so a destroyed gyro allows it.
    const gyroLost =
      ctx.activeUnitHullDown !== true &&
      destroyedGyroBlockedReason(
        {
          prone: false,
          componentDamage: ctx.activeUnitComponentDamage,
          gyroType: ctx.activeUnitGyroType,
        },
        movementModeForPath(MovementType.Walk, ctx.movementCapability),
        ctx.optionalRules,
      );
    if (gyroLost) return { available: false, reason: `${gyroLost}.` };
    return { available: true };
  },
  commit: commitStaticAction('go-prone'),
};

/**
 * Whether a prone 'Mech may turn where it lies. The order needs a facing, so
 * only the movement composer offers it; the dock has no button for it.
 */
export const turnWhileProneAvailability: ITacticalCommand['availability'] = (
  ctx,
) => {
  const unavailable = runtimeStateUnavailableReason(ctx);
  if (unavailable) return { available: false, reason: unavailable };
  if (ctx.activeUnitProne !== true) {
    return {
      available: false,
      reason: 'Turn While Prone is only available when prone.',
    };
  }
  if (!ctx.movementCapability) {
    return { available: false, reason: 'No movement capability.' };
  }
  const spent = ctx.activeUnitMpSpentBeforeFall ?? 0;
  const refusal = proneTurnRefusal(
    {
      prone: true,
      unitType: undefined,
      componentDamage: ctx.activeUnitComponentDamage,
      gyroType: ctx.activeUnitGyroType,
      movingOnAfterFall: { mpSpent: spent, hexesMoved: 0 },
    },
    ctx.movementCapability,
    ctx.optionalRules,
  );
  if (refusal) return { available: false, reason: `${refusal}.` };
  const runMP = getMaxMP(
    ctx.movementCapability,
    MovementType.Run,
    getHeatMovementPenalty(ctx.activeUnitHeat ?? 0),
  );
  return runMP > spent
    ? { available: true }
    : { available: false, reason: 'No MP is left to turn.' };
};

export const MovementPostureCommands: readonly ITacticalCommand[] = [
  MovementStandCommand,
  MovementCarefulStandCommand,
  MovementHullDownCommand,
  MovementGoProneCommand,
];
