import type { IGameEvent, IGameState, IUnitGameState } from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  deriveTurnWeaponUsage,
  resolveEventsForState,
} from './attackResolutionLifecycle';
import {
  firedWeaponIdsFromMountedArm,
  firedWeaponIdsFromMountedLeg,
} from './gameSessionPhysicalHelpers';
import {
  isZweihanderPhysicalAttackType,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  type PhysicalOrderLimb,
  type PhysicalAttackType,
} from './physicalAttacks';
import { isTorsoLimb } from './physicalAttacks/carriedWeapons';
import { weaponLocationByIdFromWeapons } from './weaponLocationById';

export interface IWeaponLocationSource {
  readonly id: string;
  readonly location?: string;
}

export interface IRuntimePhysicalWeaponUsageInput {
  readonly unit?: Pick<
    IUnitGameState,
    'weaponsFiredThisTurn' | 'weaponLocationById' | 'criticalSlotManifest'
  > | null;
  readonly unitId?: string;
  readonly gameState?: IGameState | null;
  readonly events?: readonly IGameEvent[];
  readonly turn?: number;
  readonly weapons?: readonly IWeaponLocationSource[];
  readonly weaponLocationById?: Readonly<Record<string, string>>;
}

export interface IRuntimePhysicalWeaponUsage {
  readonly weaponsFiredThisTurn: readonly string[];
  readonly attackerFiredThisTurn: boolean;
  readonly weaponLocationById: Readonly<Record<string, string>> | undefined;
  readonly weaponsFiredFromLeftArm: readonly string[];
  readonly weaponsFiredFromRightArm: readonly string[];
  readonly weaponsFiredFromEitherArm: readonly string[];
  readonly leftLegWeaponFiredThisTurn: boolean;
  readonly rightLegWeaponFiredThisTurn: boolean;
}

export interface IResolveWeaponsFiredForPhysicalAttackOptions {
  readonly attackType: PhysicalAttackType;
  readonly arm?: 'left' | 'right';
  readonly limb?: PhysicalOrderLimb | null;
  readonly twoHandedZweihander?: boolean;
  readonly explicitWeaponsFiredFromArm?: readonly string[];
}

export interface IPhysicalEligibilityWeaponUsage {
  readonly weaponsFiredFromLeftArm: readonly string[];
  readonly weaponsFiredFromRightArm: readonly string[];
  readonly weaponsFiredThisTurn: readonly string[];
  readonly attackerFiredThisTurn: boolean;
  readonly leftLegWeaponFiredThisTurn: boolean;
  readonly rightLegWeaponFiredThisTurn: boolean;
}

export function armSideForPhysicalLimb(
  limb: PhysicalOrderLimb | null | undefined,
): 'left' | 'right' | undefined {
  if (limb === 'leftArm') return 'left';
  if (limb === 'rightArm') return 'right';
  return undefined;
}

/**
 * Derive a `weaponId -> location` map from a hydrated `CriticalSlotManifest`.
 * Returns `undefined` when no weapon slot carries a `weaponId`, preserving the
 * conservative legacy fallback in `firedWeaponIdsFromMountedArm` / `Leg`.
 */
export function weaponLocationByIdFromCriticalSlotManifest(
  manifest: CriticalSlotManifest | undefined,
): Readonly<Record<string, string>> | undefined {
  if (!manifest) return undefined;

  const out: Record<string, string> = Object.create(null);
  for (const [location, slots] of Object.entries(manifest)) {
    if (location.length === 0) continue;
    for (const slot of slots) {
      if (typeof slot.weaponId === 'string' && slot.weaponId.length > 0) {
        out[slot.weaponId] = location;
      }
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Single pure owner for runtime `weaponId -> location` resolution.
 *
 * Ascending precedence:
 * 1. `unit.criticalSlotManifest` (hydrated BattleMech slot fallback)
 * 2. `weaponLocationByIdFromWeapons(weapons)` (existing runtime weapon owner)
 * 3. `unit.weaponLocationById` (hydrated unit state map)
 * 4. `weaponLocationById` (explicit runtime context override)
 *
 * Returns `undefined` when all sources are absent/empty so callers retain the
 * documented conservative legacy behavior (missing mapping locks arms/legs).
 */
export function resolvePhysicalWeaponLocationById(input: {
  readonly unit?: Pick<
    IUnitGameState,
    'weaponLocationById' | 'criticalSlotManifest'
  > | null;
  readonly weapons?: readonly IWeaponLocationSource[];
  readonly weaponLocationById?: Readonly<Record<string, string>>;
}): Readonly<Record<string, string>> | undefined {
  const fromManifest = weaponLocationByIdFromCriticalSlotManifest(
    input.unit?.criticalSlotManifest,
  );
  const fromWeapons = input.weapons
    ? weaponLocationByIdFromWeapons(input.weapons)
    : undefined;
  const fromUnit = input.unit?.weaponLocationById;
  const fromOverride = input.weaponLocationById;

  const sources = [fromManifest, fromWeapons, fromUnit, fromOverride].filter(
    (source): source is Readonly<Record<string, string>> =>
      source !== undefined && Object.keys(source).length > 0,
  );

  if (sources.length === 0) return undefined;
  if (sources.length === 1) return sources[0];

  const merged: Record<string, string> = Object.create(null);
  for (const source of sources) {
    Object.assign(merged, source);
  }
  return merged;
}

/**
 * Single pure owner for effective fired weapon IDs in physical attack checks
 * (reuses `deriveTurnWeaponUsage` + `resolveEventsForState` from
 * `attackResolutionLifecycle.ts`, including reactive AMS and excluding
 * resolution rejections like `OutOfAmmo`). `attackerFiredThisTurn` leaves the
 * anti-missile fire out; with no log every listed weapon counts as a shot.
 */
function resolveEffectivePhysicalWeaponUsage(
  input: IRuntimePhysicalWeaponUsageInput,
): Pick<
  IRuntimePhysicalWeaponUsage,
  'weaponsFiredThisTurn' | 'attackerFiredThisTurn'
> {
  const resolvedTurn = input.turn ?? input.gameState?.turn;
  const resolvedEvents =
    input.events !== undefined
      ? input.events
      : input.gameState !== undefined && input.gameState !== null
        ? resolveEventsForState(input.gameState)
        : undefined;

  if (
    resolvedEvents !== undefined &&
    resolvedTurn !== undefined &&
    input.unitId !== undefined
  ) {
    const usage = deriveTurnWeaponUsage(
      resolvedEvents,
      resolvedTurn,
      input.unitId,
      input.unit ?? undefined,
    );
    return {
      weaponsFiredThisTurn: usage.effectiveWeaponsFiredThisTurn,
      attackerFiredThisTurn: usage.attackedThisTurn,
    };
  }

  const listed = input.unit?.weaponsFiredThisTurn ?? [];
  return {
    weaponsFiredThisTurn: listed,
    attackerFiredThisTurn: listed.length > 0,
  };
}

/** The effective fired weapon IDs alone, anti-missile systems included. */
export function resolveEffectivePhysicalWeaponsFiredThisTurn(
  input: IRuntimePhysicalWeaponUsageInput,
): readonly string[] {
  return resolveEffectivePhysicalWeaponUsage(input).weaponsFiredThisTurn;
}

/**
 * Single pure runtime weapon/limb-use owner for physical attack validation,
 * UI eligibility projection, forecast modal inputs, and store/engine commits.
 *
 * MegaMek 48fcb2f64:
 * - `Entity.java:5508-5522` (`weaponFiredFrom(loc)`)
 * - `PunchAttackAction.java:186`, `BrushOffAttackAction.java:186`,
 *   `ClubAttackAction.java:390-391,414`, `PushAttackAction.java:205`
 * - `KickAttackAction.java:231-236`, `JumpJetAttackAction.java:213-222`
 * - `ThrashAttackAction.java:164-169`, `GrappleAttackAction.java:329-335`
 */
export function resolveRuntimePhysicalWeaponUsage(
  input: IRuntimePhysicalWeaponUsageInput,
): IRuntimePhysicalWeaponUsage {
  const { weaponsFiredThisTurn, attackerFiredThisTurn } =
    resolveEffectivePhysicalWeaponUsage(input);
  const weaponLocationById = resolvePhysicalWeaponLocationById(input);
  const projectedUnit = {
    weaponsFiredThisTurn,
    weaponLocationById,
  };

  return {
    weaponsFiredThisTurn,
    attackerFiredThisTurn,
    weaponLocationById,
    weaponsFiredFromLeftArm: firedWeaponIdsFromMountedArm(
      projectedUnit,
      'left',
    ),
    weaponsFiredFromRightArm: firedWeaponIdsFromMountedArm(
      projectedUnit,
      'right',
    ),
    weaponsFiredFromEitherArm: firedWeaponIdsFromMountedArm(projectedUnit),
    leftLegWeaponFiredThisTurn:
      firedWeaponIdsFromMountedLeg(projectedUnit, 'left').length > 0,
    rightLegWeaponFiredThisTurn:
      firedWeaponIdsFromMountedLeg(projectedUnit, 'right').length > 0,
  };
}

/**
 * Map resolved runtime weapon usage to the `weaponsFiredFromArm` input consumed
 * by physical attack restriction validators across declaration, resolution,
 * forecast modals, and store commits.
 */
export function resolveWeaponsFiredForPhysicalAttack(
  usage: Pick<
    IRuntimePhysicalWeaponUsage,
    | 'weaponsFiredThisTurn'
    | 'weaponsFiredFromLeftArm'
    | 'weaponsFiredFromRightArm'
    | 'weaponsFiredFromEitherArm'
  >,
  options: IResolveWeaponsFiredForPhysicalAttackOptions,
): readonly string[] | undefined {
  const {
    attackType,
    arm,
    limb,
    twoHandedZweihander,
    explicitWeaponsFiredFromArm,
  } = options;

  if (
    twoHandedZweihander === true &&
    isZweihanderPhysicalAttackType(attackType)
  ) {
    return usage.weaponsFiredFromEitherArm;
  }
  if (explicitWeaponsFiredFromArm !== undefined) {
    return explicitWeaponsFiredFromArm;
  }
  if (
    attackType === 'thrash' ||
    attackType === 'grapple' ||
    attackType === 'leg-attack' ||
    attackType === 'swarm'
  ) {
    return usage.weaponsFiredThisTurn;
  }
  if (
    attackType === 'push' ||
    attackType === 'find-club' ||
    attackType === 'club'
  ) {
    return usage.weaponsFiredFromEitherArm;
  }
  if (
    attackType === 'brush-off' ||
    attackType === 'punch' ||
    (SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES as readonly string[]).includes(
      attackType,
    )
  ) {
    if (isTorsoLimb(limb)) return [];
    const resolvedArm = arm ?? armSideForPhysicalLimb(limb);
    if (resolvedArm === 'left') return usage.weaponsFiredFromLeftArm;
    if (resolvedArm === 'right') return usage.weaponsFiredFromRightArm;
    return usage.weaponsFiredFromEitherArm;
  }
  return undefined;
}

export function toPhysicalEligibilityWeaponUsage(
  usage: IRuntimePhysicalWeaponUsage,
): IPhysicalEligibilityWeaponUsage {
  return {
    weaponsFiredFromLeftArm: usage.weaponsFiredFromLeftArm,
    weaponsFiredFromRightArm: usage.weaponsFiredFromRightArm,
    weaponsFiredThisTurn: usage.weaponsFiredThisTurn,
    attackerFiredThisTurn: usage.attackerFiredThisTurn,
    leftLegWeaponFiredThisTurn: usage.leftLegWeaponFiredThisTurn,
    rightLegWeaponFiredThisTurn: usage.rightLegWeaponFiredThisTurn,
  };
}
