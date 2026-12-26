import type { IWeaponAttack } from '@/types/gameplay/CombatInterfaces';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IHexCoordinate } from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import { spheroidGunBlockedReason } from '@/utils/gameplay/aerospace/spheroidGuns';
import { isStrafing } from '@/utils/gameplay/aerospace/strafing';
import {
  canWeaponFireIndirectly,
  evaluateIndirectLosWeaponGate,
  declaredWeaponIdsForTurn,
  evaluateInitialAttackLiveLegality,
  filterLiveLegalWeaponAttacks,
  indirectTrajectoryBlockedReason,
} from '@/utils/gameplay/attackLegality';
import { sessionAttackLineOfSight } from '@/utils/gameplay/combatProjection.los';
import {
  type determineArc,
  firingArcProjectionLabel,
} from '@/utils/gameplay/firingArcs';
import { appendAttackInvalid } from '@/utils/gameplay/gameSessionAttackResolutionValidation';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
} from '@/utils/gameplay/hullDownRestrictions';
import { formatLOSBlockedDetails } from '@/utils/gameplay/lineOfSight';
import {
  representedWaterAttackInvalidState,
  weaponPassesRepresentedWaterAttackRules,
} from '@/utils/gameplay/underwaterAttacks';
import {
  buildSessionVisibilityState,
  canPlayerSeeUnit,
} from '@/utils/gameplay/visibility';
import { volleyFireBlockedReason } from '@/utils/gameplay/volleyFire';
import { weaponsAtAttackRange } from '@/utils/gameplay/weaponAttackRange';
import {
  filterWeaponsInMountArc,
  type IAttackerArcContext,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { IApplyAttackInput } from './InteractiveSession.actions.attackTypes';

/** The attacker's side must see the target now, wherever an aircraft passed. */
function attackVisibilityBlockedReason(
  input: IApplyAttackInput,
  real: IGameSession,
  attackerUnit: IGameSession['currentState']['units'][string],
  targetUnit: IGameSession['currentState']['units'][string],
): string | undefined {
  if (input.session.config.fogOfWar !== true) return undefined;
  // A strafing run hits whoever stands in its hexes, seen or not.
  if (targetUnit.side === attackerUnit.side || isStrafing(attackerUnit))
    return undefined;
  if (!input.grid) {
    return 'Target visibility cannot be verified without the battle map grid';
  }

  const attackerPlayerId =
    input.session.sideOwners?.[attackerUnit.side] ?? attackerUnit.side;
  const visibilityState = buildSessionVisibilityState(
    real.currentState.flightSight ? real : input.session,
    input.grid,
  );

  if (canPlayerSeeUnit(attackerPlayerId, input.targetId, visibilityState)) {
    return undefined;
  }

  return `Target ${input.targetId} is not currently visible to ${attackerUnit.side}`;
}

export function initialAttackInvalidSession({
  input,
  real = input.session,
  weaponAttacks,
  attackerUnit,
  targetUnit,
}: {
  readonly input: IApplyAttackInput;
  /** The battle with no aircraft shown where the two units pass. */
  readonly real?: IGameSession;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly attackerUnit?: IGameSession['currentState']['units'][string];
  readonly targetUnit?: IGameSession['currentState']['units'][string];
}): IGameSession | undefined {
  if (!attackerUnit) return input.session;

  const liveLegalityFailure = evaluateInitialAttackLiveLegality({
    session: input.session,
    volleyTargetIds: input.volleyTargetIds,
    attackerId: input.attackerId,
    targetId: input.targetId,
    weaponIds: input.weaponIds,
    unitWeapons: input.weaponsByUnit.get(input.attackerId) ?? [],
    weaponAttacks,
    attackerUnit,
    targetUnit,
  });
  if (liveLegalityFailure) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      liveLegalityFailure.reason,
      liveLegalityFailure.details,
      liveLegalityFailure.weaponId,
    );
  }

  const visibilityBlockedReason = attackVisibilityBlockedReason(
    input,
    real,
    attackerUnit,
    targetUnit!,
  );
  if (!visibilityBlockedReason) return undefined;

  return appendAttackInvalid(
    input.session,
    input.attackerId,
    input.targetId,
    'TargetNotVisible',
    visibilityBlockedReason,
    input.weaponIds[0],
  );
}

export function rangeAndArcInvalidSession({
  input,
  targetArc,
  waterAttackInvalidState,
  hullDownLegWeaponInvalidWeapon,
  hullDownVehicleFrontWeaponInvalidWeapon,
  invalidTrajectory,
  attackerUnit,
  attackerIsRepresentedVehicle,
}: {
  readonly input: IApplyAttackInput;
  readonly targetArc: ReturnType<typeof determineArc>['arc'];
  readonly waterAttackInvalidState:
    | ReturnType<typeof representedWaterAttackInvalidState>
    | undefined;
  readonly hullDownLegWeaponInvalidWeapon: IWeaponAttack | undefined;
  readonly hullDownVehicleFrontWeaponInvalidWeapon: IWeaponAttack | undefined;
  readonly invalidTrajectory?: {
    readonly weaponId: string;
    readonly details: string;
  };
  readonly attackerUnit: IGameSession['currentState']['units'][string];
  readonly attackerIsRepresentedVehicle: boolean;
}): IGameSession {
  if (waterAttackInvalidState) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      waterAttackInvalidState.reason,
      waterAttackInvalidState.details,
      input.weaponIds[0],
    );
  }
  if (hullDownLegWeaponInvalidWeapon) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'InvalidTarget',
      hullDownLegWeaponBlockedReason(
        attackerUnit.hullDown,
        hullDownLegWeaponInvalidWeapon,
      )!,
      hullDownLegWeaponInvalidWeapon.weaponId,
    );
  }
  if (hullDownVehicleFrontWeaponInvalidWeapon) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'InvalidTarget',
      hullDownVehicleFrontWeaponBlockedReason(
        attackerUnit.hullDown,
        attackerIsRepresentedVehicle,
        hullDownVehicleFrontWeaponInvalidWeapon,
      )!,
      hullDownVehicleFrontWeaponInvalidWeapon.weaponId,
    );
  }
  if (invalidTrajectory) {
    return appendAttackInvalid(
      input.session,
      input.attackerId,
      input.targetId,
      'InvalidTarget',
      invalidTrajectory.details,
      invalidTrajectory.weaponId,
    );
  }
  return appendAttackInvalid(
    input.session,
    input.attackerId,
    input.targetId,
    'OutOfArc',
    `No selected weapons can fire into the ${firingArcProjectionLabel(targetArc)} arc`,
    input.weaponIds[0],
  );
}

export function noLineOfSightInvalidSession({
  input,
  directLos,
  usableWeaponAttacks,
  indirectFireResolution,
}: {
  readonly input: IApplyAttackInput;
  readonly directLos?: ReturnType<typeof sessionAttackLineOfSight>;
  readonly usableWeaponAttacks: readonly IWeaponAttack[];
  readonly indirectFireResolution?: IIndirectFireResolution;
}): IGameSession | undefined {
  if (!directLos || directLos.hasLOS) return undefined;
  const losDetails = formatLOSBlockedDetails(directLos);
  const indirectGate = evaluateIndirectLosWeaponGate({
    indirectAllowed:
      indirectFireResolution?.permitted === true &&
      indirectFireResolution.isIndirect,
    basis: indirectFireResolution?.basis,
    usableWeaponAttacks,
    weaponModesByWeaponId: input.weaponModesByWeaponId,
    losDetails,
  });
  if (indirectGate.permitted) return undefined;
  return appendAttackInvalid(
    input.session,
    input.attackerId,
    input.targetId,
    'NoLineOfSight',
    indirectGate.details ?? losDetails,
    indirectGate.blockedWeaponId ?? input.weaponIds[0],
  );
}

export function classifyInteractiveAttackWeapons({
  input,
  weaponAttacks,
  attackRange,
  targetFootprint,
  arcContext,
  attackerUnit,
  targetUnit,
  attackerIsRepresentedVehicle,
  resolvedTargetHex,
}: {
  readonly input: IApplyAttackInput;
  readonly weaponAttacks: readonly IWeaponAttack[];
  readonly attackRange: number;
  readonly targetFootprint?: readonly IHexCoordinate[];
  readonly arcContext: IAttackerArcContext;
  readonly attackerUnit: IGameSession['currentState']['units'][string];
  readonly targetUnit: IGameSession['currentState']['units'][string];
  readonly attackerIsRepresentedVehicle: boolean;
  readonly resolvedTargetHex: IHexCoordinate;
}): {
  readonly directLos?: ReturnType<typeof sessionAttackLineOfSight>;
  readonly weaponsInRange: readonly IWeaponAttack[];
  readonly rangeBlockedReason?: string;
  readonly weaponsInArc: readonly IWeaponAttack[];
  readonly usableWeaponAttacks: readonly IWeaponAttack[];
  readonly waterAttackInvalidState:
    | ReturnType<typeof representedWaterAttackInvalidState>
    | undefined;
  readonly invalidTrajectory?: {
    readonly weaponId: string;
    readonly details: string;
  };
  readonly hullDownLegWeaponInvalidWeapon: IWeaponAttack | undefined;
  readonly hullDownVehicleFrontWeaponInvalidWeapon: IWeaponAttack | undefined;
} {
  const liveLegalWeaponAttacks = filterLiveLegalWeaponAttacks(
    weaponAttacks,
    attackerUnit,
    { roster: input.weaponsByUnit.get(input.attackerId) },
  );
  const directLos = input.grid
    ? sessionAttackLineOfSight(
        input.session,
        input.grid,
        input.attackerId,
        input.targetId,
        resolvedTargetHex,
      )
    : undefined;
  const { weaponsInRange, rangeBlockedReason } = weaponsAtAttackRange(
    input.session,
    attackerUnit,
    input.targetId,
    resolvedTargetHex,
    input.grid,
    attackRange,
    liveLegalWeaponAttacks,
  );
  const weaponsInArc = filterWeaponsInMountArc(
    arcContext,
    liveLegalWeaponAttacks,
    resolvedTargetHex,
    attackRange,
    targetFootprint,
  );
  const rangeAndArcWeaponAttacks = weaponsInRange.filter((weapon) =>
    weaponsInArc.includes(weapon),
  );
  const waterAttackInvalidState = input.grid
    ? representedWaterAttackInvalidState({
        grid: input.grid,
        attackerPosition: attackerUnit.position,
        targetPosition: resolvedTargetHex,
        attacker: attackerUnit,
        target: targetUnit,
        weapons: rangeAndArcWeaponAttacks,
      })
    : undefined;
  let invalidTrajectory: { weaponId: string; details: string } | undefined;
  const hullDownLegWeaponInvalidWeapon = rangeAndArcWeaponAttacks.find(
    (weapon) => hullDownLegWeaponBlockedReason(attackerUnit.hullDown, weapon),
  );
  const hullDownVehicleFrontWeaponInvalidWeapon = rangeAndArcWeaponAttacks.find(
    (weapon) =>
      hullDownVehicleFrontWeaponBlockedReason(
        attackerUnit.hullDown,
        attackerIsRepresentedVehicle,
        weapon,
      ),
  );
  const proneFire = {
    optionalRules: input.session.config.optionalRules,
    declaredWeaponIds: [
      ...declaredWeaponIdsForTurn(input.session, input.attackerId),
      ...rangeAndArcWeaponAttacks.map(({ weaponId }) => weaponId),
    ],
    roster: input.weaponsByUnit.get(input.attackerId),
  };
  const eligible = rangeAndArcWeaponAttacks.filter((weapon) => {
    const details =
      volleyFireBlockedReason(attackerUnit, weapon, proneFire) ??
      spheroidGunBlockedReason(attackerUnit, targetUnit, weapon) ??
      indirectTrajectoryBlockedReason(
        attackerUnit,
        targetUnit,
        weapon,
        directLos?.hasLOS,
      );
    if (details) {
      invalidTrajectory ??= { weaponId: weapon.weaponId, details };
      return false;
    }
    return (
      (input.grid
        ? weaponPassesRepresentedWaterAttackRules({
            grid: input.grid,
            attackerPosition: attackerUnit.position,
            targetPosition: resolvedTargetHex,
            attacker: attackerUnit,
            target: targetUnit,
            weapon,
          })
        : true) &&
      !hullDownLegWeaponBlockedReason(attackerUnit.hullDown, weapon) &&
      !hullDownVehicleFrontWeaponBlockedReason(
        attackerUnit.hullDown,
        attackerIsRepresentedVehicle,
        weapon,
      )
    );
  });

  // ComputeToHit.java:405-447 (48fcb2f64) checks sight per mount. Keep
  // the original group for the normal LOS refusal if none can use a spotter.
  const indirectCandidates =
    directLos?.hasLOS === false
      ? eligible.filter((weapon) =>
          canWeaponFireIndirectly(
            weapon.weaponId,
            input.weaponModesByWeaponId?.[weapon.weaponId],
            weapon.weaponName,
          ),
        )
      : undefined;
  return {
    directLos,
    weaponsInRange,
    rangeBlockedReason,
    weaponsInArc,
    usableWeaponAttacks: indirectCandidates?.length
      ? indirectCandidates
      : eligible,
    waterAttackInvalidState,
    invalidTrajectory,
    hullDownLegWeaponInvalidWeapon,
    hullDownVehicleFrontWeaponInvalidWeapon,
  };
}
