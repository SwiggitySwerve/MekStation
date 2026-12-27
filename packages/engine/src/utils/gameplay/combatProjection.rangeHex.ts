import type {
  ICombatRangeHex,
  IHexCoordinate,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { classifyLOS } from '@/utils/overlays/losClassifier';

import type { ICombatProjectionInput } from './combatProjection.types';

import { placeOf, unitsPassing } from './aerospace/flightAttack';
import { canWeaponFireIndirectly } from './attackLegality';
import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import { shelterAbsorption } from './buildingShelter';
import { expectedDamageForProjection } from './combatProjection.expectedDamage';
import {
  lineOfSightBlockerForLOS,
  resolveCombatLineOfSightContext,
  type ICombatLineOfSightContext,
} from './combatProjection.los';
import { withPerWeaponToHitProjections } from './combatProjection.perWeaponToHit';
import {
  deriveRangeArcState,
  deriveUsableRangeBracket,
} from './combatProjection.rangeArc';
import {
  attackerShotState,
  availableWeaponStateFor,
  createWeaponRuleBlocker,
  deriveAvailableWeaponState,
  deriveMinimumRangeState,
  deriveProjectedTargetState,
  deriveShotState,
  deriveTargetCoverState,
  deriveWeaponEnvironmentInvalidState,
  targetTerrainHex,
} from './combatProjection.rangeHexState';
import {
  blockedReasonForHex,
  deriveAttackInvalidState,
  deriveWeaponReadinessInvalidState,
  isOperationalWeaponStatus,
  lineOfSightBlockedDetails,
  summarizeTargetVisibility,
  targetIdsAtHex,
  visibilityBlockedReasonForHex,
} from './combatProjection.targeting';
import {
  deriveIndirectFireProjection,
  deriveToHitProjection,
} from './combatProjection.toHit';
import { deriveCombatWeaponRangeOptions } from './combatProjection.weaponOptions';
import {
  isGroundToGroundGameAttack,
  isGroundToGroundTokenAttack,
} from './groundToGround';
import { isRepresentedVehicleAttacker } from './hullDownRestrictions';
import { losOptionsForEndpoints } from './lineOfSight.occupied';
import { loadedStatus } from './mmlRounds';
import { hasGunneryAptitude } from './naturalAptitude';
import { terrainFeaturesFromString } from './terrainEncoding';
import { calculateTargetTerrainModifierFromHex } from './toHit';
import {
  weaponAttackGeometry,
  zeroRangeAttackDetails,
} from './weaponAttackDistance';
import { createSensorRangeCheck } from './weaponAttackRange';
import { attackerArcContextFromToken } from './weaponMountFiringArc';

interface IPreparedProjectionInput extends ICombatProjectionInput {
  readonly attacker: NonNullable<ICombatProjectionInput['attacker']>;
  readonly shooter: ReturnType<typeof attackerShotState>;
  readonly operationalWeapons: readonly IWeaponStatus[];
  readonly weaponReadinessInvalidState?: ReturnType<
    typeof deriveWeaponReadinessInvalidState
  >;
  readonly losContext: ICombatLineOfSightContext;
}

function buildCombatRangeHex(
  input: IPreparedProjectionInput,
  hex: IHexCoordinate,
): ICombatRangeHex {
  const {
    attacker,
    targetUnitId,
    grid,
    tokens,
    combatState,
    optionalRules,
    environmentalConditions,
  } = input;
  const targetContacts = targetIdsAtHex(hex, attacker, tokens);
  const targetState = deriveProjectedTargetState({
    targetUnitId,
    targetContacts,
    tokens,
    combatState,
  });
  const los = classifyLOS(attacker.position, hex, input.losContext.grid, {
    losOptions: losOptionsForEndpoints(
      input.losContext,
      attacker.unitId,
      targetState.projectedTargetUnitId,
      combatState?.units,
    ),
  });
  const attackerUnit = combatState?.units[attacker.unitId];
  const sensorCheck = createSensorRangeCheck({
    attacker: attackerUnit,
    combatState,
    grid,
    optionalRules,
    losContext: input.losContext,
    targetId: targetState.projectedTargetUnitId,
    targetPosition: hex,
    directLos: los.engineResult.hasLOS,
  });
  const geometry = weaponAttackGeometry(
    attackerUnit ?? attacker,
    targetState.projectedTargetUnit ??
      targetState.visibleTargetToken ?? { position: hex },
    hex,
    attacker.position,
  );
  const rangeArc = deriveRangeArcState({
    attacker,
    ...geometry,
    hex,
    operationalWeapons: input.operationalWeapons,
    sensorCheck,
  });
  const attackerIsRepresentedVehicle = isRepresentedVehicleAttacker({
    tokenUnitType: attacker.unitType,
    combatStateKind: attackerUnit?.combatState?.kind,
  });
  // Empty hexes and fog contacts describe range and arc only. A trajectory
  // can be refused for having direct sight only against a visible target.
  const targetHasDirectLos =
    targetState.projectedTargetUnitId === undefined
      ? undefined
      : los.engineResult.hasLOS;
  const proneFire = {
    optionalRules,
    declaredWeaponIds: input.declaredWeaponIds,
    roster: input.weapons,
  };
  const weaponRules = {
    proneFire,
    attackerUnit,
    projectedTargetUnit: targetState.projectedTargetUnit,
    directLos: targetHasDirectLos,
    attackerIsRepresentedVehicle,
    shot: deriveShotState(
      attackerUnit,
      targetState.projectedTargetUnit,
      input.firedTargetIds,
      input.shooter,
    ),
  };
  const ruleBlocker = createWeaponRuleBlocker(weaponRules);
  const shelter =
    combatState && targetState.projectedTargetUnit
      ? shelterAbsorption(
          {
            events: [],
            turn: combatState.turn,
            phase: combatState.phase,
            board: grid,
          },
          { ...targetState.projectedTargetUnit, position: hex },
          attackerUnit && { ...attackerUnit, position: attacker.position },
        )
      : 0;
  const mountState = deriveAvailableWeaponState({
    shelter,
    distance: rangeArc.distance,
    attackerUnit,
    target: targetState.projectedTargetUnit,
    grid,
    attackerPosition: attacker.position,
    targetPosition: hex,
    weapons: rangeArc.rangeAndArcWeapons,
    weaponRuleBlockedReason: ruleBlocker,
  });
  const indirectCandidates =
    los.state === 'blocked'
      ? mountState.availableWeapons.filter((weapon) =>
          canWeaponFireIndirectly(weapon.id, weapon.mode, weapon.name),
        )
      : [];
  const indirectFire = deriveIndirectFireProjection({
    attacker,
    attackingUnitIds: input.attackingUnitIds,
    combatState,
    targetHex: hex,
    targetUnitId: targetState.projectedTargetUnitId,
    indirectWeapons: indirectCandidates,
    directLosBlocked: los.state === 'blocked',
    grid,
    optionalRules,
    losContext: input.losContext,
  });
  // A blocked map hex still reports the mounts in range and arc. Once a
  // spotter supplies a shot, only indirect-capable mounts can use that line.
  const spottedShot =
    indirectFire?.available === true &&
    targetState.projectedTargetUnitId !== undefined;
  const lobbing = indirectCandidates.filter((weapon) =>
    canWeaponFireIndirectly(
      weapon.id,
      weapon.mode,
      weapon.name,
      indirectFire?.basis,
    ),
  );
  const availableWeaponState =
    spottedShot && lobbing.length !== mountState.availableWeapons.length
      ? availableWeaponStateFor(
          lobbing,
          rangeArc.distance,
          targetState.projectedTargetUnit,
          shelter,
        )
      : mountState;
  const weaponRuleBlockedReason = (weapon: IWeaponStatus) =>
    ruleBlocker(weapon) ??
    (spottedShot &&
    !canWeaponFireIndirectly(
      weapon.id,
      weapon.mode,
      weapon.name,
      indirectFire.basis,
    )
      ? lineOfSightBlockedDetails(los)
      : undefined);
  const minimumRangeApplies =
    attackerUnit && targetState.projectedTargetUnit
      ? isGroundToGroundGameAttack(
          attackerUnit,
          targetState.projectedTargetUnit,
        )
      : !targetState.visibleTargetToken ||
        isGroundToGroundTokenAttack(attacker, targetState.visibleTargetToken);
  const targetCoverState = deriveTargetCoverState({
    rules: combatState?.rangedRules,
    directLosResult: los.engineResult,
    grid,
    attackerPosition: attacker.position,
    targetPosition: hex,
    visibleTargetToken: targetState.visibleTargetToken,
    projectedTargetUnit: targetState.projectedTargetUnit,
  });
  const minimumRange = deriveMinimumRangeState({
    weapons: availableWeaponState.availableWeapons,
    distance: rangeArc.distance,
    minimumRangeApplies,
  });
  const baseWeaponRangeOptions = deriveCombatWeaponRangeOptions({
    shelter,
    weapons: input.weapons,
    target: targetState.projectedTargetUnit,
    shooter: attackerUnit,
    placed: { attacker: attackerUnit, target: targetState.projectedTargetUnit },
    sensorCheck,
    ...geometry,
    attacker: attackerArcContextFromToken(attacker),
    grid,
    attackerPosition: attacker.position,
    targetPosition: hex,
    minimumRangeApplies,
    weaponRuleBlockedReason,
  });
  const targetVisibilityState = targetState.shouldProjectSelectedTarget
    ? targetState.selectedTargetContact!.visibility
    : summarizeTargetVisibility(targetContacts);
  const visibilityBlockedReason = visibilityBlockedReasonForHex(
    targetVisibilityState,
    targetState.visibleTargetUnitIds.length,
  );
  const hasTarget =
    targetState.shouldProjectSelectedTarget ||
    targetState.targetUnitIds.length > 0;
  const attackInvalidState = deriveAttackInvalidState({
    hasTarget,
    distance: rangeArc.distance,
    inRange: rangeArc.inRange,
    rangeBlockedReason: rangeArc.rangeBlockedReason,
    zeroRangeDetails:
      rangeArc.distance === 0
        ? zeroRangeAttackDetails(attacker.position, hex)
        : undefined,
    inArc: rangeArc.inArc,
    hasAvailableWeapon: availableWeaponState.weaponIdsAvailable.length > 0,
    firingArc: rangeArc.firingArc,
    los,
    operationalWeaponCount: input.operationalWeapons.length,
    weaponReadinessInvalidState: input.weaponReadinessInvalidState,
    visibilityBlockedReason,
    weaponEnvironmentInvalidState: hasTarget
      ? deriveWeaponEnvironmentInvalidState({
          ...weaponRules,
          grid,
          attackerPosition: attacker.position,
          targetPosition: hex,
          targetContacts,
          weapons: rangeArc.rangeAndArcWeapons,
        })
      : undefined,
    indirectFirePermitted: indirectFire?.available === true,
    attackerId: attacker.unitId,
    attackerIsEvading: attackerUnit?.isEvading === true,
    attackerSprintedThisTurn: attackerUnit?.sprintedThisTurn === true,
    attackerMadeMovementAttack:
      attackerUnit?.madeMovementAttackThisTurn === true,
  });
  const attackable =
    targetState.projectedTargetUnitId !== undefined &&
    availableWeaponState.weaponIdsAvailable.length > 0 &&
    (los.state !== 'blocked' || indirectFire?.available === true) &&
    !attackInvalidState.reason;
  const toHitInterveningTerrainEffects =
    indirectFire?.available === true
      ? indirectFire.interveningTerrainEffects
      : los.engineResult.interveningTerrainEffects;
  const terrainHex = targetTerrainHex(grid, hex);
  const targetTerrainModifier = calculateTargetTerrainModifierFromHex(
    terrainHex,
    targetState.projectedTargetUnit,
  );
  const targetAirborneTerrainFeatures = terrainFeaturesFromString(
    terrainHex?.terrain ?? '',
  );
  const usableRangeBracket = deriveUsableRangeBracket({
    availableWeapons: availableWeaponState.availableWeapons,
    distance: rangeArc.distance,
    fallbackRangeBracket: rangeArc.rangeBracket,
  });
  const toHitProjection = attackable
    ? deriveToHitProjection({
        attacker,
        firedTargetIds: input.firedTargetIds,
        firingFacts: input.firingFactsByUnit?.[attacker.unitId],
        targetUnitId: targetState.projectedTargetUnitId,
        combatState,
        rangeBracket: usableRangeBracket,
        distance: rangeArc.distance,
        weapons: availableWeaponState.availableWeapons,
        targetPartialCover: targetCoverState.targetCover.partialCover,
        targetAirborneTerrainFeatures,
        targetTerrainModifier,
        interveningTerrainEffects: toHitInterveningTerrainEffects,
        indirectFire,
        grid,
        optionalRules,
        losContext: input.losContext,
        environmentalConditions,
      })
    : undefined;
  const effectiveRangeBracket =
    toHitProjection?.rangeBracket ?? usableRangeBracket;
  const weaponRangeOptions = withPerWeaponToHitProjections({
    enabled: attackable && toHitProjection !== undefined,
    options: baseWeaponRangeOptions,
    firedTargetIds: input.firedTargetIds,
    firingFacts: input.firingFactsByUnit?.[attacker.unitId],
    attacker,
    targetUnitId: targetState.projectedTargetUnitId,
    combatState,
    distance: rangeArc.distance,
    weapons: availableWeaponState.availableWeapons,
    targetPartialCover: targetCoverState.targetCover.partialCover,
    targetAirborneTerrainFeatures,
    targetTerrainModifier,
    interveningTerrainEffects: toHitInterveningTerrainEffects,
    indirectFire,
    grid,
    optionalRules,
    losContext: input.losContext,
    environmentalConditions,
  });
  const expectedDamage = attackable
    ? expectedDamageForProjection(
        availableWeaponState.availableWeaponImpacts,
        weaponRangeOptions,
        toHitProjection?.toHitNumber,
        hasGunneryAptitude(combatState?.units[attacker.unitId]?.abilities),
      )
    : undefined;
  const lineOfSightBlocker = lineOfSightBlockerForLOS(los);

  return {
    hex,
    distance: rangeArc.distance,
    rangeBracket: effectiveRangeBracket,
    inRange: rangeArc.inRange,
    inArc: rangeArc.inArc,
    losState: los.state,
    lineOfSightBlockerReason:
      los.state === 'blocked' ? lineOfSightBlocker?.reason : undefined,
    lineOfSightBlocker,
    targetCoverLevel: targetCoverState.targetCover.coverLevel,
    targetPartialCover: targetCoverState.targetCover.partialCover,
    targetCoverModifier: targetCoverState.targetCover.modifier,
    targetCoverReason: targetCoverState.targetCover.reason,
    ...(targetCoverState.targetCover.partialCover &&
    targetCoverState.targetCover.providerHex !== undefined
      ? { targetCoverHex: targetCoverState.targetCover.providerHex }
      : {}),
    targetHullDown: targetCoverState.targetHullDown,
    targetHullDownModifier: targetCoverState.targetHullDownModifier?.value,
    targetHullDownReason: targetCoverState.targetHullDownReason,
    minimumRangePenalty:
      minimumRange.minimumRangePenalty > 0
        ? minimumRange.minimumRangePenalty
        : undefined,
    minimumRangeWeaponIds:
      minimumRange.minimumRangePenalty > 0
        ? minimumRange.minimumRangeWeaponIds
        : undefined,
    minimumRangeReason: minimumRange.minimumRangeReason,
    toHitNumber: toHitProjection?.toHitNumber,
    toHitModifiers: toHitProjection?.toHitModifiers,
    toHitReason: toHitProjection?.toHitReason,
    c3BenefitApplied: toHitProjection?.c3BenefitApplied,
    c3SpotterId: toHitProjection?.c3SpotterId,
    c3SpotterRange: toHitProjection?.c3SpotterRange,
    ...(toHitProjection?.c3UnderEcm && { c3UnderEcm: true }),
    firingArc: rangeArc.firingArc,
    hasTarget,
    targetVisibilityState,
    visibleTargetUnitIds: targetState.visibleTargetUnitIds,
    obscuredTargetUnitIds: targetState.obscuredTargetUnitIds,
    visibilityBlockedReason,
    attackable,
    weaponIdsInRange: rangeArc.weaponIdsInRange,
    weaponIdsInArc: rangeArc.weaponIdsInArc,
    weaponIdsAvailable: availableWeaponState.weaponIdsAvailable,
    weaponRangeOptions,
    availableWeaponImpacts: availableWeaponState.availableWeaponImpacts,
    availableWeaponHeat: availableWeaponState.availableWeaponHeat,
    availableWeaponDamage: availableWeaponState.availableWeaponDamage,
    expectedDamage,
    targetUnitIds: targetState.targetUnitIds,
    validTargetUnitIds: attackable ? targetState.visibleTargetUnitIds : [],
    attackInvalidReason: attackInvalidState.reason,
    attackInvalidDetails: attackInvalidState.details,
    blockedReason: blockedReasonForHex(
      attackInvalidState,
      rangeArc.firingArc,
      los,
    ),
    indirectFireAvailable: indirectFire?.available,
    indirectFireSpotterId: indirectFire?.spotterId,
    indirectFireBasis: indirectFire?.basis,
    indirectFireToHitPenalty: indirectFire?.toHitPenalty,
    indirectFireSpotterAttacked: indirectFire?.spotterAttackedThisTurn,
    indirectFireForwardObserver: indirectFire?.forwardObserverApplied,
    indirectFirePenaltyCancelled: indirectFire?.penaltyCancelled,
    indirectFireReason: indirectFire?.reason,
  };
}

/**
 * The projection of a hex. For a shot from or at an aircraft in flight the two
 * units are shown where they pass each other, as the engine resolves it.
 */
function rangeHexThroughFlight(
  input: IPreparedProjectionInput,
  hex: IHexCoordinate,
): ICombatRangeHex {
  const { attacker, combatState, targetUnitId, tokens } = input;
  if (!combatState) return buildCombatRangeHex(input, hex);
  const contacts = targetIdsAtHex(hex, attacker, tokens).filter(
    ({ attackable }) => attackable,
  );
  const target =
    contacts.find(({ unitId }) => unitId === targetUnitId) ?? contacts[0];
  const units = target
    ? unitsPassing(combatState.units, attacker.unitId, target.unitId)
    : combatState.units;
  const shown = target && units[target.unitId];
  if (!shown || units === combatState.units)
    return buildCombatRangeHex(input, hex);
  const place = (token: IUnitToken): IUnitToken => {
    const unit = units[token.unitId];
    return unit && unit !== combatState.units[token.unitId]
      ? { ...token, ...placeOf(unit) }
      : token;
  };
  return {
    ...buildCombatRangeHex(
      {
        ...input,
        attacker: place(attacker),
        combatState: { ...combatState, units },
        tokens: tokens
          .filter(
            ({ unitId, side }) =>
              side === attacker.side || unitId === target.unitId,
          )
          .map(place),
      },
      shown.position,
    ),
    hex,
  };
}

export function deriveCombatRangeHexes({
  attacker,
  ...input
}: ICombatProjectionInput): readonly ICombatRangeHex[] {
  if (!attacker || input.hexes.length === 0) return [];

  const attackerUnit = input.combatState?.units[attacker.unitId];
  const ammoState = usableAmmo(attackerUnit);
  const operationalWeapons = input.weapons
    .filter(isOperationalWeaponStatus)
    .map((weapon) => loadedStatus(weapon, ammoState));
  const attackingUnitIds =
    input.attackingUnitIds ??
    (input.combatState
      ? attackingUnitIdsForState(input.combatState)
      : undefined);
  const weaponReadinessInvalidState =
    operationalWeapons.length === 0
      ? deriveWeaponReadinessInvalidState(input.weapons)
      : undefined;
  const losContext = resolveCombatLineOfSightContext({
    grid: input.grid,
    combatState: input.combatState,
    optionalRules: input.optionalRules,
  });

  const prepared: IPreparedProjectionInput = {
    ...input,
    attacker,
    shooter: attackerShotState(attackerUnit),
    attackingUnitIds,
    operationalWeapons,
    weaponReadinessInvalidState,
    losContext,
  };
  return input.hexes.map((hex) => rangeHexThroughFlight(prepared, hex));
}
