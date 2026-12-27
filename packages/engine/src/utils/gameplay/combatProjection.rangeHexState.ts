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
import { spheroidGunBlockedReason } from './aerospace/spheroidGuns';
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

interface IAttackerShotState {
  readonly attackerBlockedReason: string | undefined;
}

interface IShotState {
  readonly attacker: IUnitGameState | undefined;
  readonly target: IUnitGameState | undefined;
  readonly firedTargetIds: readonly string[] | undefined;
  readonly blockedReason: string | undefined;
}

/** Flight placement changes position and facing, never these two checks. */
export function attackerShotState(
  attacker: IUnitGameState | undefined,
): IAttackerShotState {
  return {
    attackerBlockedReason:
      attacker &&
      (demolitionBlockedReason(attacker) ?? sensorsDestroyedReason(attacker)),
  };
}

/** Resolve once at the positions where the units pass, before checking mounts. */
export function deriveShotState(
  attacker: IUnitGameState | undefined,
  target: IUnitGameState | undefined,
  firedTargetIds: readonly string[] | undefined,
  shooter = attackerShotState(attacker),
): IShotState {
  let blockedReason = shooter.attackerBlockedReason;
  if (blockedReason === undefined && target) {
    blockedReason =
      (attacker && chainWhipTargetBlockedReason(attacker, target.id)) ??
      nativeDamageTargetBlockedReason(target) ??
      (attacker && flightAttackBlockedReason(attacker, target)) ??
      stealthSecondaryTargetBlockedReason(
        target,
        isSecondaryTarget(
          target.id,
          firedTargetIds,
          attacker && primaryTargetLimit(attacker),
        ),
      );
  }
  return { attacker, target, firedTargetIds, blockedReason };
}

interface IWeaponRuleContext {
  readonly attackerUnit?: IUnitGameState;
  readonly projectedTargetUnit?: IUnitGameState;
  readonly directLos?: boolean;
  readonly attackerIsRepresentedVehicle: boolean;
  readonly firedTargetIds?: readonly string[];
  readonly proneFire?: IVolleyFireContext;
  readonly shot?: IShotState;
}

/** Share only the shot for this hex, including both units' flight positions. */
function shotFor({
  shot,
  attackerUnit,
  projectedTargetUnit,
  firedTargetIds,
}: IWeaponRuleContext): IShotState {
  return shot &&
    shot.attacker === attackerUnit &&
    shot.target === projectedTargetUnit &&
    shot.firedTargetIds === firedTargetIds
    ? shot
    : deriveShotState(attackerUnit, projectedTargetUnit, firedTargetIds);
}

export function createWeaponRuleBlocker(
  context: IWeaponRuleContext,
): (weapon: IWeaponStatus) => string | undefined {
  const {
    attackerUnit,
    projectedTargetUnit,
    directLos,
    attackerIsRepresentedVehicle,
    proneFire,
  } = context;
  const shot = shotFor(context);
  return (weapon) =>
    shot.blockedReason ??
    volleyFireBlockedReason(attackerUnit, weapon, proneFire) ??
    spheroidGunBlockedReason(attackerUnit, projectedTargetUnit, weapon) ??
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

export function deriveWeaponEnvironmentInvalidState(
  context: IWeaponRuleContext & {
    readonly grid: IHexGrid;
    readonly attackerPosition: IHexCoordinate;
    readonly targetPosition: IHexCoordinate;
    readonly targetContacts: readonly TargetContact[];
    readonly weapons: readonly IWeaponStatus[];
  },
): IAttackInvalidState | undefined {
  const shot = shotFor(context);
  if (shot.blockedReason)
    return { reason: 'InvalidTarget', details: shot.blockedReason };
  const {
    grid,
    attackerPosition,
    targetPosition,
    targetContacts,
    weapons,
    attackerUnit,
    projectedTargetUnit,
    directLos,
    attackerIsRepresentedVehicle,
    proneFire,
  } = context;
  return (
    waterAttackInvalidState({
      attackerUnit,
      grid,
      attackerPosition,
      targetPosition,
      targetContacts,
      target: projectedTargetUnit,
      weapons,
    }) ??
    firstBlocked(weapons, (weapon) =>
      volleyFireBlockedReason(attackerUnit, weapon, proneFire),
    ) ??
    firstBlocked(weapons, (weapon) =>
      spheroidGunBlockedReason(attackerUnit, projectedTargetUnit, weapon),
    ) ??
    firstBlocked(weapons, (weapon) =>
      hullDownLegWeaponBlockedReason(attackerUnit?.hullDown, weapon),
    ) ??
    firstBlocked(weapons, (weapon) =>
      hullDownVehicleFrontWeaponBlockedReason(
        attackerUnit?.hullDown,
        attackerIsRepresentedVehicle,
        weapon,
      ),
    ) ??
    firstBlocked(weapons, (weapon) =>
      indirectTrajectoryBlockedReason(
        attackerUnit,
        projectedTargetUnit,
        weapon,
        directLos,
      ),
    )
  );
}

function waterAttackInvalidState({
  grid,
  attackerPosition,
  targetPosition,
  targetContacts,
  attackerUnit,
  target,
  weapons,
}: {
  readonly grid: IHexGrid;
  readonly attackerPosition: IHexCoordinate;
  readonly targetPosition: IHexCoordinate;
  readonly targetContacts: readonly TargetContact[];
  readonly attackerUnit?: IUnitGameState;
  readonly target?: IUnitGameState;
  readonly weapons: readonly IWeaponStatus[];
}): IAttackInvalidState | undefined {
  return targetContacts.length > 0
    ? representedWaterAttackInvalidState({
        grid,
        attackerPosition,
        targetPosition,
        attacker: attackerUnit,
        target,
        weapons,
      })
    : undefined;
}

/** The first weapon's blocked reason, as an invalid target. */
function firstBlocked(
  weapons: readonly IWeaponStatus[],
  reasonFor: (weapon: IWeaponStatus) => string | undefined,
): IAttackInvalidState | undefined {
  for (const weapon of weapons) {
    const details = reasonFor(weapon);
    if (details) return { reason: 'InvalidTarget', details };
  }
  return undefined;
}

export function deriveAvailableWeaponState({
  distance,
  attackerUnit,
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
  readonly attackerUnit?: IUnitGameState;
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
        attacker: attackerUnit,
        target,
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
