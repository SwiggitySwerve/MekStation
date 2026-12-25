import type {
  IAttackInvalidPayload,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IHex,
  IToHitModifierDetail,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { flightAttackBlockedReason } from './aerospace/flightAttack';
import { indirectTrajectoryBlockedReason } from './attackLegality';
import { isSecondaryTarget } from './attackTargets';
import { chainWhipTargetBlockedReason } from './chainWhipHold';
import {
  formatMinimumRangeReason,
  minimumRangePenaltyForWeapon,
  type targetIdsAtHex,
} from './combatProjection.targeting';
import { weaponImpactForStatus } from './combatProjection.weaponOptions';
import { primaryTargetLimit } from './crewSeats';
import { demolitionBlockedReason } from './demolitionState';
import { stealthSecondaryTargetBlockedReason } from './electronicWarfare/fromUnits';
import { coordToKey } from './hexMath';
import {
  hullDownLegWeaponBlockedReason,
  hullDownVehicleFrontWeaponBlockedReason,
} from './hullDownRestrictions';
import { nativeDamageTargetBlockedReason } from './nativeDamageTarget';
import { sensorsDestroyedReason } from './sensorDamage';
import { getTargetCoverInfo, resolveTargetCoverOptions } from './terrainCover';
import { applyTargetCoverDefenseToCoverInfo } from './toHit/targetCoverDefense';
import {
  representedWaterAttackInvalidState,
  weaponPassesRepresentedWaterAttackRules,
} from './underwaterAttacks';
import { type IVolleyFireContext, volleyFireBlockedReason } from './volleyFire';

type TargetContact = ReturnType<typeof targetIdsAtHex>[number];

interface IAttackInvalidState {
  readonly reason: IAttackInvalidPayload['reason'];
  readonly details: string;
}

interface ProjectedTargetState {
  readonly targetUnitIds: string[];
  readonly selectedTargetContact: TargetContact | undefined;
  readonly shouldProjectSelectedTarget: boolean;
  readonly projectedTargetUnitId: string | undefined;
  readonly visibleTargetUnitIds: readonly string[];
  readonly obscuredTargetUnitIds: readonly string[];
  readonly visibleTargetToken: IUnitToken | undefined;
  readonly projectedTargetUnit: IGameState['units'][string] | undefined;
}

interface AvailableWeaponState {
  readonly availableWeapons: readonly IWeaponStatus[];
  readonly weaponIdsAvailable: string[];
  readonly availableWeaponImpacts: ReturnType<typeof weaponImpactForStatus>[];
  readonly availableWeaponHeat: number;
  readonly availableWeaponDamage: number;
}

interface TargetCoverState {
  readonly targetCover: ReturnType<typeof getTargetCoverInfo>;
  readonly targetHullDown: boolean;
  readonly targetHullDownModifier: IToHitModifierDetail | null;
  readonly targetHullDownReason: string | undefined;
}

interface MinimumRangeState {
  readonly minimumRangePenalty: number;
  readonly minimumRangeWeaponIds: string[];
  readonly minimumRangeReason: ReturnType<typeof formatMinimumRangeReason>;
}

export function deriveProjectedTargetState({
  targetUnitId,
  targetContacts,
  tokens,
  combatState,
}: {
  readonly targetUnitId?: string | null;
  readonly targetContacts: readonly TargetContact[];
  readonly tokens: readonly IUnitToken[];
  readonly combatState?: IGameState | null;
}): ProjectedTargetState {
  const targetUnitIds = targetContacts.map((contact) => contact.unitId);
  const selectedTargetContact = targetUnitId
    ? targetContacts.find((contact) => contact.unitId === targetUnitId)
    : undefined;
  const shouldProjectSelectedTarget = selectedTargetContact !== undefined;
  const projectedTargetContact =
    (shouldProjectSelectedTarget ? selectedTargetContact : undefined) ??
    targetContacts.find((contact) => contact.attackable);
  const visibleTargetUnitIds = visibleTargetIds(
    targetContacts,
    selectedTargetContact,
    shouldProjectSelectedTarget,
  );
  const obscuredTargetUnitIds = obscuredTargetIds(
    targetContacts,
    selectedTargetContact,
    shouldProjectSelectedTarget,
  );
  const projectedTargetUnitId = projectedTargetContact?.attackable
    ? projectedTargetContact.unitId
    : undefined;
  const visibleTargetToken = projectedTargetUnitId
    ? tokens.find((token) => token.unitId === projectedTargetUnitId)
    : undefined;

  return {
    targetUnitIds,
    selectedTargetContact,
    shouldProjectSelectedTarget,
    projectedTargetUnitId,
    visibleTargetUnitIds,
    obscuredTargetUnitIds,
    visibleTargetToken,
    projectedTargetUnit: projectedTargetUnitId
      ? combatState?.units[projectedTargetUnitId]
      : undefined,
  };
}

function visibleTargetIds(
  contacts: readonly TargetContact[],
  selectedContact: TargetContact | undefined,
  selectedOnly: boolean,
): readonly string[] {
  if (selectedOnly) {
    return selectedContact?.attackable ? [selectedContact.unitId] : [];
  }
  return contacts
    .filter((contact) => contact.attackable)
    .map((contact) => contact.unitId);
}

function obscuredTargetIds(
  contacts: readonly TargetContact[],
  selectedContact: TargetContact | undefined,
  selectedOnly: boolean,
): readonly string[] {
  if (selectedOnly) {
    return selectedContact && !selectedContact.attackable
      ? [selectedContact.unitId]
      : [];
  }
  return contacts
    .filter((contact) => !contact.attackable)
    .map((contact) => contact.unitId);
}

/** What stops every weapon: the shooter is busy or blind, or the target takes no hit. */
function shotBlockedReason(
  attacker: IGameState['units'][string] | undefined,
  target: IGameState['units'][string] | undefined,
  firedTargetIds: readonly string[] | undefined,
): string | undefined {
  return (
    (attacker && demolitionBlockedReason(attacker)) ??
    (attacker && sensorsDestroyedReason(attacker)) ??
    (attacker && target && chainWhipTargetBlockedReason(attacker, target.id)) ??
    nativeDamageTargetBlockedReason(target) ??
    (attacker && target && flightAttackBlockedReason(attacker, target)) ??
    (target &&
      stealthSecondaryTargetBlockedReason(
        target,
        isSecondaryTarget(
          target.id,
          firedTargetIds,
          attacker && primaryTargetLimit(attacker),
        ),
      ))
  );
}

export function createWeaponRuleBlocker({
  attackerUnit,
  projectedTargetUnit,
  directLos,
  attackerIsRepresentedVehicle,
  firedTargetIds,
  proneFire,
}: {
  readonly attackerUnit?: IGameState['units'][string];
  readonly projectedTargetUnit?: IGameState['units'][string];
  readonly directLos?: boolean;
  readonly attackerIsRepresentedVehicle: boolean;
  readonly firedTargetIds?: readonly string[];
  readonly proneFire?: IVolleyFireContext;
}): (weapon: IWeaponStatus) => string | undefined {
  const unavailable = shotBlockedReason(
    attackerUnit,
    projectedTargetUnit,
    firedTargetIds,
  );
  return (weapon) =>
    unavailable ??
    volleyFireBlockedReason(attackerUnit, weapon, proneFire) ??
    hullDownLegWeaponBlockedReason(attackerUnit?.hullDown, weapon) ??
    hullDownVehicleFrontWeaponBlockedReason(
      attackerUnit?.hullDown,
      attackerIsRepresentedVehicle,
      weapon,
    ) ??
    indirectTrajectoryBlockedReason(
      attackerUnit,
      projectedTargetUnit,
      weapon,
      directLos,
    );
}

export function deriveWeaponEnvironmentInvalidState({
  grid,
  attackerPosition,
  targetPosition,
  targetContacts,
  weapons,
  attackerUnit,
  projectedTargetUnit,
  directLos,
  attackerIsRepresentedVehicle,
  firedTargetIds,
  proneFire,
}: {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly targetContacts: readonly TargetContact[];
  readonly weapons: readonly IWeaponStatus[];
  readonly attackerUnit?: IGameState['units'][string];
  readonly projectedTargetUnit?: IGameState['units'][string];
  readonly directLos?: boolean;
  readonly attackerIsRepresentedVehicle: boolean;
  readonly firedTargetIds?: readonly string[];
  readonly proneFire?: IVolleyFireContext;
}): IAttackInvalidState | undefined {
  const unavailable = shotBlockedReason(
    attackerUnit,
    projectedTargetUnit,
    firedTargetIds,
  );
  if (unavailable) return { reason: 'InvalidTarget', details: unavailable };
  return (
    waterAttackInvalidState({
      grid,
      attackerPosition,
      targetPosition,
      targetContacts,
      weapons,
    }) ??
    proneFireInvalidState(weapons, attackerUnit, proneFire) ??
    hullDownLegInvalidState(weapons, attackerUnit) ??
    hullDownVehicleFrontInvalidState(
      weapons,
      attackerUnit,
      attackerIsRepresentedVehicle,
    ) ??
    trajectoryInvalidState(
      weapons,
      attackerUnit,
      projectedTargetUnit,
      directLos,
    )
  );
}

function waterAttackInvalidState({
  grid,
  attackerPosition,
  targetPosition,
  targetContacts,
  weapons,
}: {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly targetContacts: readonly TargetContact[];
  readonly weapons: readonly IWeaponStatus[];
}): IAttackInvalidState | undefined {
  return targetContacts.length > 0
    ? representedWaterAttackInvalidState({
        grid,
        attackerPosition,
        targetPosition,
        weapons,
      })
    : undefined;
}

function proneFireInvalidState(
  weapons: readonly IWeaponStatus[],
  attackerUnit: IGameState['units'][string] | undefined,
  proneFire: IVolleyFireContext | undefined,
): IAttackInvalidState | undefined {
  const details = weapons
    .map((weapon) => volleyFireBlockedReason(attackerUnit, weapon, proneFire))
    .find(Boolean);
  return details ? { reason: 'InvalidTarget', details } : undefined;
}

function hullDownLegInvalidState(
  weapons: readonly IWeaponStatus[],
  attackerUnit?: IGameState['units'][string],
): IAttackInvalidState | undefined {
  const blockedReason = weapons
    .map((weapon) =>
      hullDownLegWeaponBlockedReason(attackerUnit?.hullDown, weapon),
    )
    .find(Boolean);
  if (!blockedReason) return undefined;
  return {
    reason: 'InvalidTarget',
    details: blockedReason,
  };
}

function hullDownVehicleFrontInvalidState(
  weapons: readonly IWeaponStatus[],
  attackerUnit: IGameState['units'][string] | undefined,
  attackerIsRepresentedVehicle: boolean,
): IAttackInvalidState | undefined {
  const blockedReason = weapons
    .map((weapon) =>
      hullDownVehicleFrontWeaponBlockedReason(
        attackerUnit?.hullDown,
        attackerIsRepresentedVehicle,
        weapon,
      ),
    )
    .find(Boolean);
  if (!blockedReason) return undefined;
  return {
    reason: 'InvalidTarget',
    details: blockedReason,
  };
}

function trajectoryInvalidState(
  weapons: readonly IWeaponStatus[],
  attackerUnit: IGameState['units'][string] | undefined,
  projectedTargetUnit: IGameState['units'][string] | undefined,
  directLos: boolean | undefined,
): IAttackInvalidState | undefined {
  for (const weapon of weapons) {
    const details = indirectTrajectoryBlockedReason(
      attackerUnit,
      projectedTargetUnit,
      weapon,
      directLos,
    );
    if (details) return { reason: 'InvalidTarget', details };
  }
  return undefined;
}

export function deriveAvailableWeaponState({
  distance,
  target,
  grid,
  attackerPosition,
  targetPosition,
  weapons,
  weaponRuleBlockedReason,
  shelter,
}: {
  readonly distance?: number;
  /** What the building around the target takes of each hit. */
  readonly shelter?: number;
  readonly target?: IUnitGameState;
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly weapons: readonly IWeaponStatus[];
  readonly weaponRuleBlockedReason: (
    weapon: IWeaponStatus,
  ) => string | undefined;
}): AvailableWeaponState {
  const availableWeapons = weapons.filter(
    (weapon) =>
      weaponPassesRepresentedWaterAttackRules({
        grid,
        attackerPosition,
        targetPosition,
        weapon,
      }) && !weaponRuleBlockedReason(weapon),
  );
  return availableWeaponStateFor(availableWeapons, distance, target, shelter);
}

export function availableWeaponStateFor(
  availableWeapons: readonly IWeaponStatus[],
  distance?: number,
  target?: IUnitGameState,
  shelter?: number,
): AvailableWeaponState {
  const availableWeaponImpacts = availableWeapons.map((weapon) =>
    weaponImpactForStatus(weapon, distance, target, undefined, shelter),
  );

  return {
    availableWeapons,
    weaponIdsAvailable: availableWeapons.map((weapon) => weapon.id),
    availableWeaponImpacts,
    availableWeaponHeat: availableWeaponImpacts.reduce(
      (sum, impact) => sum + impact.heat,
      0,
    ),
    availableWeaponDamage: availableWeaponImpacts.reduce(
      (sum, impact) => sum + impact.damage,
      0,
    ),
  };
}

export function deriveTargetCoverState({
  rules,
  directLosResult,
  grid,
  attackerPosition,
  targetPosition,
  visibleTargetToken,
  projectedTargetUnit,
}: {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly rules?: IGameState['rangedRules'];
  readonly directLosResult?: import('./lineOfSight').ILOSResult;
  readonly visibleTargetToken?: IUnitToken;
  readonly projectedTargetUnit?: IGameState['units'][string];
}): TargetCoverState {
  // MegaMek 48fcb2f64: PartialCover.java:62-64,83-93; LosEffects.java:717,1771-1780.
  const coverOptions = resolveTargetCoverOptions(
    projectedTargetUnit,
    visibleTargetToken,
  );
  const rawCover = getTargetCoverInfo(
    grid,
    attackerPosition,
    targetPosition,
    coverOptions,
    directLosResult,
  );
  const targetHullDown = projectedTargetUnit?.hullDown === true;
  const { targetCover, coverDefense } = applyTargetCoverDefenseToCoverInfo(
    rawCover,
    targetHullDown,
    {
      rules,
      targetUnitType: projectedTargetUnit?.unitType,
      targetProne: projectedTargetUnit?.prone ?? visibleTargetToken?.isProne,
      targetEligible: coverOptions.eligible,
    },
  );
  const fallbackHullDownReason = coverOptions.eligible
    ? 'Target is hull-down, but MegaMek applies the hull-down modifier only when LOS/terrain cover is present'
    : 'Target is hull-down, but BattleMech hull-down cover does not apply to this target';
  return {
    targetCover,
    targetHullDown,
    targetHullDownModifier: coverDefense.hullDownModifier,
    targetHullDownReason: targetHullDown
      ? (coverDefense.hullDownModifier?.description ?? fallbackHullDownReason)
      : undefined,
  };
}

export function deriveMinimumRangeState({
  weapons,
  distance,
  minimumRangeApplies,
}: {
  readonly weapons: readonly IWeaponStatus[];
  readonly distance: number;
  readonly minimumRangeApplies: boolean;
}): MinimumRangeState {
  const minimumRangePenalty = weapons.reduce(
    (strictestPenalty, weapon) =>
      Math.max(
        strictestPenalty,
        minimumRangePenaltyForWeapon(weapon, distance, minimumRangeApplies),
      ),
    0,
  );
  const minimumRangeWeaponIds = weapons
    .filter(
      (weapon) =>
        minimumRangePenaltyForWeapon(weapon, distance, minimumRangeApplies) ===
        minimumRangePenalty,
    )
    .map((weapon) => weapon.id);

  return {
    minimumRangePenalty,
    minimumRangeWeaponIds,
    minimumRangeReason: formatMinimumRangeReason(
      minimumRangePenalty,
      minimumRangeWeaponIds,
    ),
  };
}

export function targetTerrainHex(
  grid: IHexGrid,
  targetPosition: IHexCoordinate,
): IHex | undefined {
  return grid.hexes.get(coordToKey(targetPosition));
}
