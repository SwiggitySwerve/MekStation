/**
 * Aerospace Armor Arc Calculations
 *
 * Per-arc topology, legal total delegation, and the editor location bridge.
 * Neither fighters nor small craft have independent per-arc armor maxima:
 * - Pinned MegaMek 48fcb2f64: TestAero.java:187-197,604-627; TestEntity.java:1206-1210
 * - Pinned MegaMekLab 62bf1936: UnitUtil.java:789-793,900-916
 * Total fighter limits are owned by `aerospaceFighterMaxArmorPoints` in `armor.ts`;
 * small-craft totals require SI, shape, and armor identity via `smallCraftArmor`.
 *
 * @spec openspec/changes/add-aerospace-construction/specs/aerospace-unit-system/spec.md
 * Requirement: Armor Allocation per Firing Arc
 */

import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';

import { AerospaceLocation } from '../../../types/construction/UnitLocation';
import {
  AerospaceArc,
  AerospaceSubType,
} from '../../../types/unit/AerospaceInterfaces';
import {
  aerospaceArmorPointsForTonnage,
  aerospaceArmorTonnageForPoints,
  aerospaceFighterMaxArmorPoints,
  fighterArmorMultiplier,
  type IAerospaceArmorProfile,
} from './armor';

// ============================================================================
// Arc Set per Sub-Type
// ============================================================================

/** Arcs used by ASF and conventional fighters */
export const ASF_CF_ARCS: readonly AerospaceArc[] = [
  AerospaceArc.NOSE,
  AerospaceArc.LEFT_WING,
  AerospaceArc.RIGHT_WING,
  AerospaceArc.AFT,
];

/** Arcs used by small craft (side arcs replace wing arcs) */
export const SMALL_CRAFT_ARCS: readonly AerospaceArc[] = [
  AerospaceArc.NOSE,
  AerospaceArc.LEFT_SIDE,
  AerospaceArc.RIGHT_SIDE,
  AerospaceArc.AFT,
];

/**
 * Return the ordered arc list for a sub-type.
 */
export function getArcsForSubType(
  subType: AerospaceSubType,
): readonly AerospaceArc[] {
  return subType === AerospaceSubType.SMALL_CRAFT
    ? SMALL_CRAFT_ARCS
    : ASF_CF_ARCS;
}

// ============================================================================
// Calculation Functions
// ============================================================================

/**
 * Per-arc armor cap: null for every valid armor arc (no independent per-arc
 * maximum in pinned MegaMek/MegaMekLab), or 0 for inapplicable arcs.
 */
export function maxArcArmorPoints(
  arc: AerospaceArc,
  _tonnage: number,
  subType: AerospaceSubType,
): number | null {
  // Pinned MML 62bf1936 UnitUtil.getMaxArmor:900-916 and MegaMek 48fcb2f64
  // TestAero.correctArmor:604-627: neither fighters nor small craft have an
  // independent per-location armor maximum.
  return getArcsForSubType(subType).includes(arc) ? null : 0;
}

/**
 * Total fighter armor point cap via single owner `aerospaceFighterMaxArmorPoints`.
 * Small-craft totals require SI, shape and armor identity via `armor.ts`.
 */
export function maxTotalArmorPoints(
  tonnage: number,
  subType: AerospaceSubType,
): number | null {
  // Small-craft totals require SI, shape and armor identity, not tonnage alone.
  if (subType === AerospaceSubType.SMALL_CRAFT) return null;
  // Pinned MegaMek 48fcb2f64 TestAero.maxArmorPoints:187-197,
  // TestEntity.getMaximumArmorPoints:1206-1210; MML 62bf1936 UnitUtil:789-793.
  return aerospaceFighterMaxArmorPoints(
    tonnage,
    subType === AerospaceSubType.CONVENTIONAL_FIGHTER,
  );
}

/**
 * Return a map of arc → max armor points for all arcs of a sub-type.
 */
export function arcMaxMap(
  tonnage: number,
  subType: AerospaceSubType,
): Partial<Record<AerospaceArc, number | null>> {
  const arcs = getArcsForSubType(subType);
  const result: Partial<Record<AerospaceArc, number | null>> = {};
  for (const arc of arcs) {
    result[arc] = maxArcArmorPoints(arc, tonnage, subType);
  }
  return result;
}

// ============================================================================
// Enum Bridge
// ============================================================================

/**
 * Bridge AerospaceLocation (used by the customizer UI) to AerospaceArc
 * (used by construction-spec calc functions). The two enums carry the
 * same semantic arcs but different string values; the UI's enum is the
 * subset that omits the small-craft-only LEFT_SIDE / RIGHT_SIDE arcs. The
 * subtype resolves those stored Wing keys to their Side identities.
 */
export function mapAerospaceLocationToArc(
  loc: AerospaceLocation,
  subType?: AerospaceSubType,
): AerospaceArc {
  switch (loc) {
    case AerospaceLocation.NOSE:
      return AerospaceArc.NOSE;
    case AerospaceLocation.LEFT_WING:
      return subType === AerospaceSubType.SMALL_CRAFT
        ? AerospaceArc.LEFT_SIDE
        : AerospaceArc.LEFT_WING;
    case AerospaceLocation.RIGHT_WING:
      return subType === AerospaceSubType.SMALL_CRAFT
        ? AerospaceArc.RIGHT_SIDE
        : AerospaceArc.RIGHT_WING;
    case AerospaceLocation.AFT:
      return AerospaceArc.AFT;
    case AerospaceLocation.FUSELAGE:
      return AerospaceArc.FUSELAGE;
  }
}

/**
 * Convenience: max armor for a UI AerospaceLocation, dispatched to the
 * construction-spec utility via the enum bridge.
 */
export function maxArcArmorPointsForLocation(
  loc: AerospaceLocation,
  tonnage: number,
  subType: AerospaceSubType,
): number | null {
  return maxArcArmorPoints(
    mapAerospaceLocationToArc(loc, subType),
    tonnage,
    subType,
  );
}

// ============================================================================
// Fighter Armor Limits (ASF & Conventional Fighter)
// ============================================================================

const BASE_FIGHTER_POINTS_PER_TON = 16;

const FIGHTER_ARMOR_ENUM_CODE: Partial<
  Record<ArmorTypeEnum, readonly [number, boolean]>
> = {
  [ArmorTypeEnum.STANDARD]: [0, false],
  [ArmorTypeEnum.FERRO_FIBROUS_IS]: [19, false],
  [ArmorTypeEnum.FERRO_FIBROUS_CLAN]: [19, true],
  [ArmorTypeEnum.FERRO_FIBROUS_PROTO]: [27, false],
  [ArmorTypeEnum.LIGHT_FERRO]: [21, false],
  [ArmorTypeEnum.HEAVY_FERRO]: [20, false],
  [ArmorTypeEnum.STEALTH]: [22, false],
  [ArmorTypeEnum.REACTIVE]: [2, false],
  [ArmorTypeEnum.REACTIVE_CLAN]: [2, true],
  [ArmorTypeEnum.REFLECTIVE]: [3, false],
  [ArmorTypeEnum.REFLECTIVE_CLAN]: [3, true],
  [ArmorTypeEnum.HARDENED]: [4, false],
  [ArmorTypeEnum.FERRO_LAMELLOR]: [16, true],
  [ArmorTypeEnum.BALLISTIC_REINFORCED]: [26, false],
  [ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION]: [23, false],
  [ArmorTypeEnum.PRIMITIVE]: [39, false],
};

function fighterPointsPerTon(armorType: ArmorTypeEnum): number {
  const mapped = FIGHTER_ARMOR_ENUM_CODE[armorType];
  if (mapped) {
    const mult = fighterArmorMultiplier(mapped[0], mapped[1]);
    if (mult !== undefined) return BASE_FIGHTER_POINTS_PER_TON * mult;
  }
  return (
    getArmorDefinition(armorType)?.pointsPerTon ?? BASE_FIGHTER_POINTS_PER_TON
  );
}

export interface IFighterArmorFacts {
  readonly tonnage: number;
  readonly conventional: boolean;
  readonly armorType: ArmorTypeEnum;
  readonly armorTonnage: number;
}

export interface IFighterArmorLimits {
  readonly pointsPerTon: number;
  readonly maximumPoints: number;
  readonly maximumTonnage: number;
  readonly rawPoints: number;
  readonly availablePoints: number;
  readonly wastedPoints: number;
}

/**
 * Fighter armor limits and capped available points via `armor.ts` primitives.
 * Pinned MegaMek 48fcb2f64: TestAero.java:187-197, TestEntity.java:1148-1154,1206-1210.
 * Pinned MegaMekLab 62bf1936: UnitUtil.java:789-793,861-865, ArmorAllocationView.java:243-263.
 */
export function fighterArmor(facts: IFighterArmorFacts): IFighterArmorLimits {
  const pointsPerTon = fighterPointsPerTon(facts.armorType);
  const maximumPoints = Number.isFinite(facts.tonnage)
    ? Math.max(
        0,
        aerospaceFighterMaxArmorPoints(facts.tonnage, facts.conventional),
      )
    : Number.NaN;
  const profile: IAerospaceArmorProfile = {
    pointsPerTon,
    bonusPoints: 0,
    primitiveFactor: 1,
    maximumTonnage: Number.NaN,
  };
  const maximumTonnage = aerospaceArmorTonnageForPoints(profile, maximumPoints);
  const rawPoints = Number.isFinite(facts.armorTonnage)
    ? Math.max(0, aerospaceArmorPointsForTonnage(profile, facts.armorTonnage))
    : Number.NaN;
  const availablePoints =
    Number.isFinite(rawPoints) && Number.isFinite(maximumPoints)
      ? Math.min(rawPoints, maximumPoints)
      : Number.NaN;
  const wastedPoints =
    Number.isFinite(rawPoints) && Number.isFinite(availablePoints)
      ? Math.max(0, rawPoints - availablePoints)
      : 0;
  return {
    pointsPerTon,
    maximumPoints,
    maximumTonnage,
    rawPoints,
    availablePoints,
    wastedPoints,
  };
}
