/**
 * Single shared pure owner for Fixed-Wing Support (FWS) editor armor figures
 * and pinned MegaMekLab automatic arc distribution.
 *
 * Delegates every cap, material, side, rating, density, and native charge rule
 * to the existing single owners (`fixedWingSupportValidation.ts`,
 * `fwsArmorIdentity.ts`, `editorMassMappings.ts`, `engineRating.ts`,
 * `SupportArmorCodes.ts`, `vehicle/armor.ts`, `vehicle/engine.ts`,
 * `vehicle/supportArmorBudget.ts`, `vehicle/supportPatchworkArmor.ts`,
 * `vehicle/supportWeight.ts`).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestSupportVehicle.java:585-639,773-774` (`maxArmorFactor`, `armorWeightPerPoint`, `getWeightArmor`)
 *   - `TestEntity.java:1127-1168,1196-1197` (`getRawArmorPoints`, `getArmorPoints`, `getMaximumArmorPoints`)
 *   - `Entity.java:13133-13164` (`getArmorWeight`)
 *   - `FixedWingSupport.java:57-114,131-133` (`isSupportVehicle`, `hasBARArmor`)
 *   - `BLKFile.java:484-532` (`loadSVArmor`)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `UnitUtil.java:779-780,844-851` (`getMaximumArmorPoints`, `getMaximumArmorTonnage`)
 *   - `ArmorAllocationView.java:243-294` (`raw`, `available`, `wasted`, `kgPerPoint`)
 *   - `SVArmorTab.java:286-355` (`autoAllocateArmor` 30/25/25/20 + Nose remainder)
 */

import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import {
  barArmorTypeCode,
  resolveBarMaterialRating,
} from '@/types/construction/SupportArmorCodes';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import {
  getTotalAerospaceArmor,
  type AerospaceState,
  type IAerospaceArmorAllocation,
} from '@/unit-editor/aerospaceState';
import { isValidWeight } from '@/utils/physical/weightUtils';

import {
  computeSupportVehicleBarArmorPointsFromTonnage,
  getSupportVehicleBarArmorWeight,
  resolveVehicleClanArmor,
} from '../vehicle/armor';
import { isSmallSupportVehicle } from '../vehicle/engine';
import {
  computeSupportNonBarAvailableArmorPoints,
  computeSupportNonBarMaxUsefulArmorTonnage,
  computeSupportNonBarRawArmorPoints,
  getSupportNonBarArmorWeightPerPoint,
} from '../vehicle/supportArmorBudget';
import { supportPatchworkPointsPerTon } from '../vehicle/supportPatchworkArmor';
import { computeSupportArmorWeight } from '../vehicle/supportWeight';
import { isValidTechRating } from './editorMassMappings';
import { isClanAerospaceChassis } from './engineRating';
import { getFixedWingSupportMaxArmorPoints } from './fixedWingSupportValidation';
import {
  isFwsStateUsingBarArmor,
  resolveFwsNonBarArmor,
} from './fwsArmorIdentity';

const TECH_RATING_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;

const FWS_ARMOR_LOCATIONS = [
  AerospaceLocation.NOSE,
  AerospaceLocation.LEFT_WING,
  AerospaceLocation.RIGHT_WING,
  AerospaceLocation.AFT,
] as const;

/** Structural Pick of AerospaceState accepted by FWS armor editor helpers. */
export type FwsArmorEditorState = Pick<
  AerospaceState,
  | 'tonnage'
  | 'armorType'
  | 'armorTonnage'
  | 'armorAllocation'
  | 'usesBarArmor'
  | 'barRating'
  | 'barMaterialRating'
  | 'armorTechRating'
  | 'armorTypeByArc'
> &
  Partial<
    Pick<AerospaceState, 'techBase' | 'techBaseMode' | 'chassisTechBase'>
  >;

export interface FwsArmorEditorFigures {
  readonly maximumPoints: number | undefined;
  readonly availablePoints: number | undefined;
  readonly rawPoints: number | undefined;
  readonly maximumTonnage: number | undefined;
  readonly kgPerPoint: number | undefined;
  /** Native charge for current allocated arcs, distinct from desired armorTonnage budget. */
  readonly installedTonnage: number | undefined;
  readonly reason?: string;
}

function unavailableFigures(
  maximumPoints: number | undefined,
  reason: string,
): FwsArmorEditorFigures {
  return {
    maximumPoints,
    availablePoints: undefined,
    rawPoints: undefined,
    maximumTonnage: undefined,
    kgPerPoint: undefined,
    installedTonnage: undefined,
    reason,
  };
}

function readAllocatedFwsArmorPoints(
  allocation: IAerospaceArmorAllocation | undefined,
): number | undefined {
  if (!allocation) return undefined;
  for (const loc of FWS_ARMOR_LOCATIONS) {
    const points = allocation[loc];
    if (points !== undefined && (!Number.isSafeInteger(points) || points < 0)) {
      return undefined;
    }
  }
  return getTotalAerospaceArmor(allocation);
}

function resolveChassisTechBase(state: FwsArmorEditorState): TechBase {
  if (state.techBase === undefined) return TechBase.INNER_SPHERE;
  return isClanAerospaceChassis({
    techBase: state.techBase,
    techBaseMode: state.techBaseMode,
    chassisTechBase: state.chassisTechBase,
  })
    ? TechBase.CLAN
    : TechBase.INNER_SPHERE;
}

function finalizeFigures(input: {
  readonly maximumPoints: number;
  readonly maximumTonnage: number | undefined;
  readonly kgPerPoint: number;
  readonly rawPoints: number | undefined;
  readonly availablePoints: number | undefined;
  readonly installedTonnage: number | undefined;
  readonly budgetValid: boolean;
  readonly allocatedValid: boolean;
}): FwsArmorEditorFigures {
  let reason: string | undefined;
  if (!input.budgetValid) {
    reason =
      'Fixed-Wing Support armor tonnage must be a non-negative finite number.';
  } else if (!input.allocatedValid) {
    reason =
      'Fixed-Wing Support armor allocation must use non-negative whole points.';
  } else if (
    input.maximumTonnage === undefined ||
    input.rawPoints === undefined ||
    input.availablePoints === undefined ||
    input.installedTonnage === undefined
  ) {
    reason = 'Fixed-Wing Support armor figures could not be computed.';
  }

  return {
    maximumPoints: input.maximumPoints,
    availablePoints: input.availablePoints,
    rawPoints: input.rawPoints,
    maximumTonnage: input.maximumTonnage,
    kgPerPoint: input.kgPerPoint,
    installedTonnage: input.installedTonnage,
    ...(reason !== undefined ? { reason } : {}),
  };
}

/**
 * Compute authoritative Fixed-Wing Support editor armor figures from real
 * support budget, material, side, rating, and native armor-charge owners.
 *
 * Preserves valid zeros and small (`< 5 t`) kilogram precision, retains
 * `maximumPoints` for any valid hull when density is unknown or patchwork, and
 * fails closed rather than fabricating `16 pts/t` or Tech F fallbacks.
 */
export function getFwsArmorEditorFigures(
  state: FwsArmorEditorState,
): FwsArmorEditorFigures {
  if (!Number.isFinite(state.tonnage) || state.tonnage <= 0) {
    return unavailableFigures(
      undefined,
      'Fixed-Wing Support tonnage must be a positive finite number.',
    );
  }

  const maximumPoints = getFixedWingSupportMaxArmorPoints(state.tonnage);

  if (
    state.armorType === ArmorTypeEnum.PATCHWORK ||
    state.armorTypeByArc !== undefined
  ) {
    return unavailableFigures(
      maximumPoints,
      'Patchwork armor is configured per arc and has no uniform Fixed-Wing Support armor budget.',
    );
  }

  const chassisTechBase = resolveChassisTechBase(state);
  const budgetValid = isValidWeight(state.armorTonnage);
  const allocatedPoints = readAllocatedFwsArmorPoints(state.armorAllocation);
  const allocatedValid = allocatedPoints !== undefined;

  if (isFwsStateUsingBarArmor(state)) {
    const materialBar = resolveBarMaterialRating(state);
    if (materialBar === undefined) {
      return unavailableFigures(
        maximumPoints,
        'Fixed-Wing Support BAR armor requires a valid BAR material rating (2-10).',
      );
    }

    const armorTechRating = state.armorTechRating;
    if (!isValidTechRating(armorTechRating)) {
      return unavailableFigures(
        maximumPoints,
        'Fixed-Wing Support BAR armor requires an Armor Tech Rating (A-F).',
      );
    }

    const perPointTons = getSupportVehicleBarArmorWeight(
      1,
      materialBar,
      armorTechRating,
      true,
    );
    if (!Number.isFinite(perPointTons) || perPointTons < 0.001) {
      return unavailableFigures(
        maximumPoints,
        `BAR ${materialBar} armor is not available at Armor Tech Rating ${TECH_RATING_LABELS[armorTechRating]}.`,
      );
    }

    const kgPerPoint = Math.round(perPointTons * 1000);
    const rawMaxTonnage = getSupportVehicleBarArmorWeight(
      maximumPoints,
      materialBar,
      armorTechRating,
      isSmallSupportVehicle(state.tonnage),
    );
    const maximumTonnage = Number.isFinite(rawMaxTonnage)
      ? rawMaxTonnage
      : undefined;

    const rawPoints = budgetValid
      ? computeSupportVehicleBarArmorPointsFromTonnage(
          state.armorTonnage,
          materialBar,
          armorTechRating,
          Number.MAX_SAFE_INTEGER,
        )
      : undefined;
    const availablePoints =
      rawPoints !== undefined && Number.isFinite(rawPoints)
        ? Math.min(rawPoints, maximumPoints)
        : undefined;

    let installedTonnage: number | undefined;
    if (allocatedPoints !== undefined) {
      const charge = computeSupportArmorWeight({
        armorType: barArmorTypeCode(materialBar),
        totalArmorPoints: allocatedPoints,
        tonnage: state.tonnage,
        techBase: chassisTechBase,
        armorTechRating,
      });
      if (charge.unresolved.length === 0 && Number.isFinite(charge.armor)) {
        installedTonnage = charge.armor;
      }
    }

    return finalizeFigures({
      maximumPoints,
      maximumTonnage,
      kgPerPoint,
      rawPoints:
        rawPoints !== undefined && Number.isFinite(rawPoints)
          ? rawPoints
          : undefined,
      availablePoints,
      installedTonnage,
      budgetValid,
      allocatedValid,
    });
  }

  if (state.barMaterialRating !== undefined) {
    return unavailableFigures(
      maximumPoints,
      'Fixed-Wing Support non-BAR armor cannot carry a separate BAR material rating.',
    );
  }

  if (getArmorDefinition(state.armorType) === undefined) {
    return unavailableFigures(
      maximumPoints,
      'Unsupported Fixed-Wing Support armor type.',
    );
  }

  const nonBarSpec = resolveFwsNonBarArmor(state.armorType);
  const clanArmor = resolveVehicleClanArmor(
    nonBarSpec.techLevel,
    chassisTechBase === TechBase.CLAN,
  );
  const pointsPerTon = supportPatchworkPointsPerTon(nonBarSpec.code, clanArmor);
  if (pointsPerTon === undefined) {
    return unavailableFigures(
      maximumPoints,
      'Unsupported Fixed-Wing Support armor type.',
    );
  }

  const perPointTons = getSupportNonBarArmorWeightPerPoint(pointsPerTon);
  if (perPointTons === undefined) {
    return unavailableFigures(
      maximumPoints,
      'Fixed-Wing Support armor density is unavailable.',
    );
  }

  const kgPerPoint = Math.round(perPointTons * 1000);
  const rawMaxTonnage = computeSupportNonBarMaxUsefulArmorTonnage(
    maximumPoints,
    pointsPerTon,
    state.tonnage,
  );
  const maximumTonnage = Number.isFinite(rawMaxTonnage)
    ? rawMaxTonnage
    : undefined;

  const computedRaw = budgetValid
    ? computeSupportNonBarRawArmorPoints(state.armorTonnage, pointsPerTon)
    : undefined;
  const rawPoints =
    computedRaw !== undefined && Number.isFinite(computedRaw)
      ? computedRaw
      : undefined;
  const availablePoints = budgetValid
    ? computeSupportNonBarAvailableArmorPoints(
        state.armorTonnage,
        pointsPerTon,
        maximumPoints,
      )
    : undefined;

  let installedTonnage: number | undefined;
  if (allocatedPoints !== undefined) {
    const charge = computeSupportArmorWeight({
      armorType: nonBarSpec.code,
      ...(nonBarSpec.techLevel !== undefined
        ? { armorTechLevel: nonBarSpec.techLevel }
        : {}),
      totalArmorPoints: allocatedPoints,
      tonnage: state.tonnage,
      techBase: chassisTechBase,
    });
    if (charge.unresolved.length === 0 && Number.isFinite(charge.armor)) {
      installedTonnage = charge.armor;
    }
  }

  return finalizeFigures({
    maximumPoints,
    maximumTonnage,
    kgPerPoint,
    rawPoints,
    availablePoints,
    installedTonnage,
    budgetValid,
    allocatedValid,
  });
}

/**
 * Auto-allocate Fixed-Wing Support armor across the four armored arcs per
 * pinned MegaMekLab `SVArmorTab.java:286-355` (`62bf19360382049e2e6a1e8f24e859e27bdc5878`):
 * - `Left Wing` / `Right Wing`: 25% each
 * - `Nose`: 30% + integer-truncation remainder
 * - `Aft`: 20%
 *
 * Returns `null` (caller no-op) whenever the uniform point budget is unavailable
 * (patchwork, missing/invalid BAR or Armor Tech Rating, invalid hull or tonnage).
 */
export function autoAllocateFwsArmor(
  state: FwsArmorEditorState,
): IAerospaceArmorAllocation | null {
  const { availablePoints } = getFwsArmorEditorFigures(state);
  if (availablePoints === undefined || !Number.isFinite(availablePoints)) {
    return null;
  }

  const totalPoints = Math.max(0, Math.floor(availablePoints));
  const leftWing = Math.floor(totalPoints * 0.25);
  const rightWing = Math.floor(totalPoints * 0.25);
  const aft = Math.floor(totalPoints * 0.2);
  const baseNose = Math.floor(totalPoints * 0.3);
  const nose =
    baseNose + (totalPoints - (baseNose + leftWing + rightWing + aft));

  return {
    [AerospaceLocation.NOSE]: nose,
    [AerospaceLocation.LEFT_WING]: leftWing,
    [AerospaceLocation.RIGHT_WING]: rightWing,
    [AerospaceLocation.AFT]: aft,
  };
}
