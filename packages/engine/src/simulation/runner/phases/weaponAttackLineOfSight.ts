import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import {
  type IGameEvent,
  type IHexGrid,
  type WeaponFireMode,
} from '@/types/gameplay';
import {
  canWeaponFireIndirectly,
  indirectTrajectoryBlockedReason,
} from '@/utils/gameplay/attackLegality';
import { needsIndirectAskedFor } from '@/utils/gameplay/indirectFire';
import {
  calculateLOS,
  formatLOSBlockedDetails,
  type ILOSResult,
  type ILOSCalculationOptions,
} from '@/utils/gameplay/lineOfSight';
import { overheadArmsSight } from '@/utils/gameplay/overheadArms';
import {
  prepareWeaponSight,
  type IWeaponSightInput,
} from '@/utils/gameplay/weaponSight';

import { appendWeaponAttackInvalidEvent } from './weaponAttackContext';

interface IRunnerShotSightInput extends Omit<IWeaponSightInput, 'grid'> {
  readonly grid: IHexGrid | undefined;
  readonly weaponId: string;
  readonly weaponName?: string;
  readonly location?: string;
  readonly fireMode?: WeaponFireMode;
}

interface IRunnerShotSight {
  readonly permitted: boolean;
  readonly invalidTrajectory?: string;
  readonly indirectFireResolution: IIndirectFireResolution | null;
  readonly losResult?: ILOSResult;
  readonly directLosResult?: ILOSResult;
  readonly directLosOptions?: ILOSCalculationOptions;
}

/** A primary-target candidate must not emit an invalid event during planning. */
export function evaluateRunnerShotSight(
  options: IRunnerShotSightInput,
): IRunnerShotSight {
  const { grid, weaponId, weaponName } = options;
  if (!grid) {
    return { permitted: true, indirectFireResolution: null };
  }

  const prepared = prepareWeaponSight({ ...options, grid });
  const { directLosOptions, indirectForWeapon } = prepared;
  const directLosResult = overheadArmsSight(
    options.currentState.units[options.unitId],
    options.location,
    prepared.directLosResult,
    () =>
      calculateLOS(
        options.attackerPosition,
        options.targetPosition,
        grid,
        undefined,
        undefined,
        { ...directLosOptions, attackerHeightBonus: 1 },
      ),
  );
  if (directLosResult.hasLOS) {
    const invalidTrajectory = indirectTrajectoryBlockedReason(
      options.currentState.units[options.unitId],
      options.currentState.units[options.targetId],
      {
        weaponId,
        weaponName,
        mode: options.fireMode,
        location: options.location,
      },
      true,
    );
    return {
      permitted: !invalidTrajectory,
      invalidTrajectory,
      indirectFireResolution: null,
      losResult: directLosResult,
      directLosOptions,
      directLosResult,
    };
  }

  // Check a forced trajectory before electing a spotter. Unspecified modes
  // still receive the normal capability and eligibility diagnostics.
  // MegaMek 48fcb2f64, ComputeToHit.java:412-477, ComputeToHitIsImpossible.java:532-535.
  if (
    (options.fireMode !== undefined ||
      needsIndirectAskedFor(weaponId, weaponName)) &&
    !canWeaponFireIndirectly(weaponId, options.fireMode, weaponName)
  ) {
    return {
      permitted: false,
      indirectFireResolution: null,
      losResult: directLosResult,
      directLosResult,
    };
  }

  const indirectEvaluation = indirectForWeapon(weaponId, weaponName);
  const indirectFireResolution = indirectEvaluation.resolution;

  if (indirectFireResolution.permitted && indirectFireResolution.isIndirect) {
    return {
      permitted: true,
      indirectFireResolution,
      losResult: indirectEvaluation.spotterLosResult ?? directLosResult,
      directLosResult,
    };
  }

  return {
    permitted: false,
    indirectFireResolution,
    losResult: directLosResult,
    directLosResult,
  };
}

export function validateLineOfSightForAttack(
  options: IRunnerShotSightInput & {
    readonly events: IGameEvent[];
    readonly gameId: string;
  },
): IRunnerShotSight {
  const sight = evaluateRunnerShotSight(options);
  if (!sight.permitted) {
    const blockedBy = sight.directLosResult?.blockedBy;
    appendWeaponAttackInvalidEvent({
      events: options.events,
      gameId: options.gameId,
      turn: options.currentState.turn,
      attackerId: options.unitId,
      targetId: options.targetId,
      weaponId: options.weaponId,
      reason: sight.invalidTrajectory ? 'InvalidTarget' : 'NoLineOfSight',
      details:
        sight.invalidTrajectory ??
        (sight.directLosResult?.infantryProtected
          ? formatLOSBlockedDetails(sight.directLosResult)
          : undefined) ??
        sight.indirectFireResolution?.reason ??
        `Line of sight blocked at ${blockedBy?.q ?? '?'}:${blockedBy?.r ?? '?'}`,
    });
  }
  return sight;
}
