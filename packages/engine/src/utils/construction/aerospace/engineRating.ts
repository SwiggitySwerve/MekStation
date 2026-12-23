/**
 * Single pure domain owner for aerospace engine rating, safe-thrust inverse,
 * rating normalization, and coupled editor engine identity.
 *
 * Pinned authority (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `BLKAeroSpaceFighterFile.java:110-145` (ASF `clan_engine`, `(SafeThrust - 2) * (int) weight`,
 *     primitive `Math.round(rating * 1.2f)` ceil-5, `> 400 LARGE_ENGINE`)
 *   - `BLKConvFighterFile.java:101-122` (ConvFighter `clan_engine`, `SafeThrust * (int) weight`, `> 400 LARGE_ENGINE`)
 *   - `BLKFixedWingSupportFile.java:96-106` (FWS `SUPPORT_VEE_ENGINE`, `setOriginalWalkMP`)
 *   - `BLKSmallCraftFile.java:147-152` (SmallCraft: no fighter engine, `setOriginalWalkMP`)
 *   - `Aero.java:1861-1874,2513-2515` (ASF `calculateWalk`, `isPrimitive = (cockpitType == COCKPIT_PRIMITIVE)`)
 *   - `ConvFighter.java:152-165` (ConvFighter `calculateWalk`)
 *   - `FixedWingSupport.java:296-298` (FWS `calculateWalk`)
 *   - `SmallCraft.java:128-130,925-927` (SmallCraft placeholder engine & thrust independence)
 *   - `Engine.java:601-604` (Support `getRating(Entity) = min(500, walkMP * weight)`)
 *   - `TestAero.java:369-388` (`calculateEngineRating`)
 * - MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ASStructureTab.java:253-268` (`recalculateEngineRating` -> `TestAero.calculateEngineRating`)
 */

import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  computeCruiseMPFromRating,
  computeStoredVehicleEngineRating,
} from '@/utils/construction/vehicle/engine';

export type AerospaceEngineRatingFamily =
  | 'aerospaceFighter'
  | 'conventionalFighter'
  | 'fixedWingSupport'
  | 'smallCraft';

export type AerospaceEngineRatingInput =
  | {
      readonly family: 'aerospaceFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
      readonly primitiveCockpit?: boolean;
    }
  | {
      readonly family: 'conventionalFighter';
      readonly tonnage: number;
      readonly safeThrust: number;
    }
  | {
      readonly family: 'fixedWingSupport';
      readonly tonnage: number;
      readonly safeThrust: number;
    }
  | {
      readonly family: 'smallCraft';
    };

export type AerospaceSafeThrustFromRatingInput =
  | {
      readonly family: 'aerospaceFighter';
      readonly tonnage: number;
      readonly engineRating: number;
      readonly primitiveCockpit?: boolean;
    }
  | {
      readonly family: 'conventionalFighter';
      readonly tonnage: number;
      readonly engineRating: number;
    }
  | {
      readonly family: 'fixedWingSupport';
      readonly tonnage: number;
      readonly engineRating: number;
    }
  | {
      readonly family: 'smallCraft';
      readonly safeThrust: number;
    };

export interface AerospaceDesignRatingInput {
  readonly aerospaceSubType: AerospaceSubType;
  readonly isFixedWingSupport?: boolean;
  readonly tonnage: number;
  readonly safeThrust: number;
  readonly cockpitType: AerospaceCockpitType;
}

export interface AerospaceEngineIdentityContext {
  readonly techBase: TechBase;
  readonly techBaseMode?: TechBaseMode;
  readonly chassisTechBase?: TechBase;
  readonly engineType?: EngineType;
}

const roundUpToFive = (value: number): number =>
  value % 5 !== 0 ? value - (value % 5) + 5 : value;

const fwsStoredRating = (tonnage: number, thrust: number): number =>
  computeStoredVehicleEngineRating(
    tonnage,
    thrust,
    GroundMotionType.TRACKED,
    true,
  );

/**
 * Resolve the rating family for an editor/design aerospace state.
 */
export function resolveAerospaceEngineRatingFamily(
  design: Pick<
    AerospaceDesignRatingInput,
    'aerospaceSubType' | 'isFixedWingSupport'
  >,
): AerospaceEngineRatingFamily {
  if (design.aerospaceSubType === AerospaceSubType.SMALL_CRAFT) {
    return 'smallCraft';
  }
  if (design.isFixedWingSupport) {
    return 'fixedWingSupport';
  }
  if (design.aerospaceSubType === AerospaceSubType.CONVENTIONAL_FIGHTER) {
    return 'conventionalFighter';
  }
  return 'aerospaceFighter';
}

/**
 * Compute raw pinned-Java engine rating for an aerospace family.
 *
 * Returns `undefined` for `smallCraft` (no fighter engine) or non-finite/negative
 * hull/thrust inputs. For `aerospaceFighter` with `safeThrust < 2`, preserves the
 * raw negative Java rating so callers can distinguish invalid thrust (`< 0`) from
 * zero rating (`safeThrust === 2`).
 */
export function computeAerospaceEngineRating(
  input: AerospaceEngineRatingInput,
): number | undefined {
  if (input.family === 'smallCraft') return undefined;
  const { tonnage, safeThrust } = input;
  if (
    !Number.isFinite(tonnage) ||
    tonnage < 0 ||
    !Number.isFinite(safeThrust) ||
    safeThrust < 0
  ) {
    return undefined;
  }
  if (input.family === 'fixedWingSupport') {
    return fwsStoredRating(tonnage, safeThrust);
  }
  const wholeTonnage = Math.trunc(tonnage);
  if (input.family === 'conventionalFighter') {
    return safeThrust * wholeTonnage;
  }
  const base = (safeThrust - 2) * wholeTonnage;
  if (base <= 0 || !input.primitiveCockpit) {
    return base;
  }
  return roundUpToFive(Math.round(base * 1.2));
}

/**
 * Normalize an edited engine rating for storage on an aerospace design.
 * - SmallCraft: always `0` (`BLKSmallCraftFile.java:147-152`)
 * - FixedWingSupport: clamped to support vehicle max (`500`, `Engine.java:601-604`)
 * - Fighters: non-negative rating (`>= 0`, no artificial 400 cap)
 */
export function normalizeAerospaceEngineRating(
  family: AerospaceEngineRatingFamily,
  rating: number,
): number {
  if (family === 'smallCraft') return 0;
  const nonNegative = Number.isFinite(rating) ? Math.max(0, rating) : 0;
  if (family === 'fixedWingSupport') {
    return fwsStoredRating(1, nonNegative);
  }
  return nonNegative;
}

/**
 * Derive safe thrust from an engine rating per pinned MegaMek `48fcb2f64`:
 * - SmallCraft: `SmallCraft.java:925-927` (independent of fighter engine rating)
 * - FixedWingSupport: `Engine.java:601-604`, `FixedWingSupport.java:296-298`
 * - ConvFighter: `ConvFighter.java:152-165`
 * - AeroSpaceFighter: `Aero.java:1861-1874`
 */
export function computeAerospaceSafeThrustFromRating(
  input: AerospaceSafeThrustFromRatingInput,
): number {
  if (input.family === 'smallCraft') return input.safeThrust;
  if (input.family === 'fixedWingSupport') {
    if (!Number.isFinite(input.tonnage) || input.tonnage <= 0) return 0;
    return computeCruiseMPFromRating(
      input.tonnage,
      normalizeAerospaceEngineRating('fixedWingSupport', input.engineRating),
      GroundMotionType.TRACKED,
      true,
    );
  }
  const wholeTonnage = Math.trunc(input.tonnage);
  if (!Number.isFinite(wholeTonnage) || wholeTonnage <= 0) return 0;
  const rating = normalizeAerospaceEngineRating(
    input.family,
    input.engineRating,
  );
  const effectiveRating =
    input.family === 'aerospaceFighter' && input.primitiveCockpit
      ? roundUpToFive(rating / 1.2)
      : rating;
  const baseThrust = Math.floor(effectiveRating / wholeTonnage);
  return input.family === 'conventionalFighter' ? baseThrust : baseThrust + 2;
}

/**
 * Design-state convenience facade for `AerospaceState` (clamps negative/absent
 * ratings to `0` so editor state always carries a non-negative rating).
 */
export function aerospaceEngineRatingForDesign(
  design: AerospaceDesignRatingInput,
): number {
  const family = resolveAerospaceEngineRatingFamily(design);
  if (family === 'smallCraft') return 0;
  const tonnage = Math.max(0, design.tonnage);
  const safeThrust = Math.max(0, design.safeThrust);
  const raw =
    family === 'aerospaceFighter'
      ? computeAerospaceEngineRating({
          family,
          tonnage,
          safeThrust,
          primitiveCockpit:
            design.cockpitType === AerospaceCockpitType.PRIMITIVE,
        })
      : computeAerospaceEngineRating({
          family,
          tonnage,
          safeThrust,
        });
  return raw === undefined ? 0 : Math.max(0, raw);
}

/**
 * Design-state convenience facade deriving safe thrust from an edited engine rating.
 */
export function aerospaceSafeThrustForRating(
  design: AerospaceDesignRatingInput & { readonly engineRating: number },
): number {
  const family = resolveAerospaceEngineRatingFamily(design);
  if (family === 'smallCraft') {
    return computeAerospaceSafeThrustFromRating({
      family,
      safeThrust: design.safeThrust,
    });
  }
  if (family === 'fixedWingSupport') {
    return computeAerospaceSafeThrustFromRating({
      family,
      tonnage: design.tonnage,
      engineRating: design.engineRating,
    });
  }
  if (family === 'conventionalFighter') {
    return computeAerospaceSafeThrustFromRating({
      family,
      tonnage: design.tonnage,
      engineRating: design.engineRating,
    });
  }
  return computeAerospaceSafeThrustFromRating({
    family,
    tonnage: design.tonnage,
    engineRating: design.engineRating,
    primitiveCockpit: design.cockpitType === AerospaceCockpitType.PRIMITIVE,
  });
}

// =============================================================================
// Coupled Editor Engine Identity (`EngineType` <-> `AerospaceEngineType`)
// =============================================================================

/**
 * Exhaustive mapping from exact `EngineType` to construction `AerospaceEngineType`.
 * LIGHT, XXL and FISSION retain exact identity on `engineType` while sharing Fusion fuel burn.
 */
export const AEROSPACE_ENGINE_BY_ENGINE_TYPE: Readonly<
  Record<EngineType, AerospaceEngineType>
> = {
  [EngineType.STANDARD]: AerospaceEngineType.FUSION,
  [EngineType.LIGHT]: AerospaceEngineType.FUSION,
  [EngineType.XXL]: AerospaceEngineType.FUSION,
  [EngineType.XXL_CLAN]: AerospaceEngineType.FUSION,
  [EngineType.FISSION]: AerospaceEngineType.FUSION,
  [EngineType.XL_IS]: AerospaceEngineType.XL,
  [EngineType.XL_CLAN]: AerospaceEngineType.XL,
  [EngineType.COMPACT]: AerospaceEngineType.COMPACT_FUSION,
  [EngineType.ICE]: AerospaceEngineType.ICE,
  [EngineType.FUEL_CELL]: AerospaceEngineType.FUEL_CELL,
};

const STATIC_ENGINE_BY_AEROSPACE_ENGINE: Readonly<
  Partial<Record<AerospaceEngineType, EngineType>>
> = {
  [AerospaceEngineType.FUSION]: EngineType.STANDARD,
  [AerospaceEngineType.COMPACT_FUSION]: EngineType.COMPACT,
  [AerospaceEngineType.ICE]: EngineType.ICE,
  [AerospaceEngineType.FUEL_CELL]: EngineType.FUEL_CELL,
};

/**
 * Determine whether an aerospace design has a Clan chassis tech side
 * (honoring `chassisTechBase` under mixed tech).
 */
export function isClanAerospaceChassis(
  context: Pick<
    AerospaceEngineIdentityContext,
    'techBase' | 'techBaseMode' | 'chassisTechBase'
  >,
): boolean {
  return context.techBaseMode === TechBaseMode.MIXED
    ? context.chassisTechBase === TechBase.CLAN
    : context.techBase === TechBase.CLAN;
}

/**
 * Map a legacy/exact `EngineType` to its construction `AerospaceEngineType`.
 */
export const aerospaceEngineTypeForEngine = (
  engineType: EngineType,
): AerospaceEngineType => AEROSPACE_ENGINE_BY_ENGINE_TYPE[engineType];

/**
 * Synchronize `engineType` from an explicit construction `AerospaceEngineType`
 * selection, resolving XL Clan vs IS from the active chassis tech side while
 * preserving an already-selected XL side when re-selecting `AerospaceEngineType.XL`.
 */
export function engineTypeForAerospaceEngine(
  aerospaceEngineType: AerospaceEngineType,
  context: AerospaceEngineIdentityContext,
): EngineType {
  const mapped = STATIC_ENGINE_BY_AEROSPACE_ENGINE[aerospaceEngineType];
  if (mapped) return mapped;
  if (
    context.engineType === EngineType.XL_CLAN ||
    context.engineType === EngineType.XL_IS
  ) {
    return context.engineType;
  }
  return isClanAerospaceChassis(context)
    ? EngineType.XL_CLAN
    : EngineType.XL_IS;
}

/**
 * Resolve the effective `EngineType` for a live/draft aerospace state pair
 * `{ engineType, aerospaceEngineType }`.
 *
 * When both fields agree (`aerospaceEngineTypeForEngine(engineType) === aerospaceEngineType`),
 * exact `engineType` wins (preserving `LIGHT`, `XXL`, `FISSION`, and explicit `XL_CLAN`/`XL_IS`).
 * When legacy/diverged state disagrees, `aerospaceEngineType` is construction-canonical.
 */
export function resolveAerospaceActiveEngineType(
  state: {
    readonly engineType: EngineType;
    readonly aerospaceEngineType: AerospaceEngineType;
  },
  isClanChassis: boolean,
): EngineType {
  if (
    aerospaceEngineTypeForEngine(state.engineType) === state.aerospaceEngineType
  ) {
    return state.engineType;
  }
  return engineTypeForAerospaceEngine(state.aerospaceEngineType, {
    techBase: isClanChassis ? TechBase.CLAN : TechBase.INNER_SPHERE,
  });
}
