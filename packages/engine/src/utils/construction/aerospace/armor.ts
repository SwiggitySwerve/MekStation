/**
 * Aerospace armor construction owner. Source adapters normalize transport facts.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - ArmorType.java:61,70-82,212-220,301-335,378-1371
 * - Entity.java:13133-13163; SmallCraft.java:153-155,783-796; Jumpship.java:1062-1079,1232-1234
 * - TestEntity.java:584-616,1148-1231; TestAero.java:187-197; TestSmallCraft.java:107-139; TestAdvancedAerospace.java:102-152
 * - RoundWeight.java:56,119-121
 * @spec openspec/changes/establish-all-unit-data-parity/specs/aerospace-unit-system/spec.md
 */

import { JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE } from '@/types/construction/ArmorIntroduction';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import {
  floorToHalfTon,
  ceilComponentTons,
  isValidWeight,
} from '@/utils/physical/weightUtils';

import {
  resolveSmallCraftArmor,
  resolveSmallCraftArmorTag,
} from './aerospaceArmorIdentity';

export type AdvancedAerospaceKind = 'warship' | 'spaceStation' | 'jumpShip';

/** Normalized construction facts; transport and source parsing stay with callers. */
export interface IAerospaceArmorInput {
  readonly armorCode: number;
  readonly clan: boolean;
  readonly structuralIntegrity: number;
  readonly spheroid: boolean;
  readonly large: boolean;
  readonly advanced: boolean;
  readonly tonnage: number;
  readonly allocated: number;
  /** Explicit primitive craft flag (SmallCraft: armor 40; Capital: kf_core 4). */
  readonly primitive?: boolean;
  /** Capital craft kind for TestAdvancedAerospace.maxArmorWeight (L140-152). */
  readonly advancedKind?: AdvancedAerospaceKind;
}

export const isPrimitiveAerospaceArmor = (code: number): boolean =>
  [JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE, 40].includes(code);

const BASE_FIGHTER_POINTS_PER_TON = 16;
const PRIMITIVE_LARGE_CRAFT_FACTOR = 0.66;

/** Fighter armor pptMultiplier [IS, Clan]; single-side armors mirror per ArmorType.of fallback (L75-81). */
const FIGHTER_ARMOR_MULTIPLIERS: Readonly<
  Record<number, readonly [number, number]>
> = {
  0: [1, 1], // T_ARMOR_STANDARD (:378)
  2: [1, 1], // T_ARMOR_REACTIVE (:817,:849)
  3: [1, 1], // T_ARMOR_REFLECTIVE (:882,:915)
  4: [0.5, 0.5], // T_ARMOR_HARDENED (:947-948)
  16: [0.875, 0.875], // T_ARMOR_FERRO_LAMELLOR (:1042-1043, Clan-only)
  19: [1.12, 1.2], // T_ARMOR_ALUM (:565-566,:589-590)
  20: [1.24, 1.24], // T_ARMOR_HEAVY_ALUM (:637-638, IS-only)
  21: [1.06, 1.06], // T_ARMOR_LIGHT_ALUM (:613-614, IS-only)
  22: [1, 1], // T_ARMOR_STEALTH_VEHICLE (:1012, IS-only)
  23: [0.75, 0.75], // T_ARMOR_ANTI_PENETRATIVE_ABLATION (:1130-1131, IS-only)
  26: [0.75, 0.75], // T_ARMOR_BALLISTIC_REINFORCED (:1162-1163, IS-only)
  27: [1.12, 1.12], // T_ARMOR_FERRO_ALUM_PROTO (:662-663, IS-only)
  [JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE]: [0.67, 0.67], // T_ARMOR_PRIMITIVE_FIGHTER (:783-784, IS-only)
};

const SMALL_CRAFT_SPHEROID_THRESHOLDS = [12500, 20000, 35000, 50000, 65000];
const SMALL_CRAFT_AERODYNE_THRESHOLDS = [6000, 9500, 12500, 17500, 25000];
const CAPITAL_SHIP_THRESHOLDS = [150000, 250000];

/** SmallCraft/DropShip pptDropship [IS, Clan] (ArmorType.java:567-664,1186,1207,1370). */
const SMALL_CRAFT_ARMOR_PPT: Readonly<
  Record<number, readonly [readonly number[], readonly number[]]>
> = {
  41: [
    [16, 14, 12, 10, 8, 6],
    [20, 17, 14, 12, 10, 7],
  ],
  40: [
    [16, 14, 12, 10, 8, 6],
    [16, 14, 12, 10, 8, 6],
  ],
  19: [
    [17.92, 15.68, 13.44, 11.2, 8.96, 6.72],
    [24, 20.4, 16.8, 14.4, 12, 8.4],
  ],
  20: [
    [19.84, 17.36, 14.88, 12.4, 9.92, 7.44],
    [19.84, 17.36, 14.88, 12.4, 9.92, 7.44],
  ],
  21: [
    [16.96, 14.84, 12.72, 10.6, 8.48, 6.36],
    [16.96, 14.84, 12.72, 10.6, 8.48, 6.36],
  ],
  27: [
    [17.92, 15.68, 13.44, 11.2, 8.96, 6.72],
    [17.92, 15.68, 13.44, 11.2, 8.96, 6.72],
  ],
};

/** Capital ship pptCapital [IS, Clan] (ArmorType.java:1187,1208,1235-1371). */
const CAPITAL_ARMOR_PPT: Readonly<
  Record<number, readonly [readonly number[], readonly number[]]>
> = {
  41: [
    [0.8, 0.6, 0.4],
    [1, 0.7, 0.5],
  ],
  40: [
    [0.8, 0.6, 0.4],
    [0.8, 0.6, 0.4],
  ],
  13: [
    [1, 0.8, 0.6],
    [1.2, 0.9, 0.7],
  ],
  11: [
    [1.2, 1, 0.8],
    [1.4, 1.1, 0.9],
  ],
  12: [
    [1.4, 1.2, 1],
    [1.6, 1.3, 1.1],
  ],
};

function thresholdBand(tonnage: number, thresholds: readonly number[]): number {
  let index = 0;
  for (const t of thresholds) {
    if (tonnage >= t) index++;
  }
  return index;
}

/** RoundWeight.NEXT_HALF_TON (RoundWeight.java:56,119-121). */
function roundArmorNextHalfTon(weight: number): number {
  return ceilComponentTons(weight, 'half-ton');
}

/** Fighter armor points-per-ton multiplier (`ArmorType.getArmorPointsMultiplier`). */
export function fighterArmorMultiplier(
  armorCode: number,
  clan: boolean,
): number | undefined {
  const pair = FIGHTER_ARMOR_MULTIPLIERS[armorCode];
  return pair ? pair[clan ? 1 : 0] : undefined;
}

/** TestAero.maxArmorPoints (L187-197) and TestEntity.getMaximumArmorPoints (L1206-1210). */
export function aerospaceFighterMaxArmorPoints(
  tonnage: number,
  conventional: boolean,
): number {
  return Math.floor(tonnage * (conventional ? 1 : 8));
}

/** TestAdvancedAerospace.maxArmorWeight (L140-152). */
export function advancedAerospaceMaxArmorTonnage(
  kind: AdvancedAerospaceKind,
  tonnage: number,
  structuralIntegrity: number,
): number {
  if (kind === 'warship') {
    return floorToHalfTon((structuralIntegrity * tonnage) / 50000);
  }
  if (kind === 'spaceStation') {
    return floorToHalfTon((structuralIntegrity * tonnage) / 300 + 60);
  }
  return floorToHalfTon((structuralIntegrity * tonnage) / 1800);
}

export interface IAerospaceArmorProfile {
  readonly pointsPerTon: number;
  readonly bonusPoints: number;
  readonly primitiveFactor: number;
  readonly maximumTonnage: number;
}

/** Density and limits owner. FWS BAR remains with vehicle/armor.ts. */
export function aerospaceArmorProfile(
  input: Omit<IAerospaceArmorInput, 'allocated'>,
): IAerospaceArmorProfile | undefined {
  const { armorCode: rawKey, clan, structuralIntegrity: si, spheroid } = input;
  if (input.large && input.advanced) return undefined;

  if (input.large) {
    const key = rawKey === 0 ? 41 : rawKey;
    const entry = SMALL_CRAFT_ARMOR_PPT[key];
    if (!entry) return undefined;
    const thresholds = spheroid
      ? SMALL_CRAFT_SPHEROID_THRESHOLDS
      : SMALL_CRAFT_AERODYNE_THRESHOLDS;
    const ppt = entry[clan ? 1 : 0][thresholdBand(input.tonnage, thresholds)];
    const primitive = input.primitive ?? isPrimitiveAerospaceArmor(key);
    return {
      pointsPerTon: ppt,
      bonusPoints: 4 * si,
      primitiveFactor: primitive ? PRIMITIVE_LARGE_CRAFT_FACTOR : 1,
      maximumTonnage: floorToHalfTon(si * (spheroid ? 3.6 : 4.5)),
    };
  }

  if (input.advanced) {
    const key = rawKey === 0 ? 41 : rawKey;
    const entry = CAPITAL_ARMOR_PPT[key];
    if (!entry) return undefined;
    const ppt =
      entry[clan ? 1 : 0][
        thresholdBand(input.tonnage, CAPITAL_SHIP_THRESHOLDS)
      ];
    // Capital primitiveness is drive core (Jumpship.java:1232-1234), not armor_type=40.
    const primitive = input.primitive ?? false;
    return {
      pointsPerTon: ppt,
      bonusPoints: 6 * Math.round(si / 10),
      primitiveFactor: primitive ? PRIMITIVE_LARGE_CRAFT_FACTOR : 1,
      maximumTonnage: input.advancedKind
        ? advancedAerospaceMaxArmorTonnage(
            input.advancedKind,
            input.tonnage,
            si,
          )
        : floorToHalfTon(si * (spheroid ? 3.6 : 4.5)),
    };
  }

  const mult = fighterArmorMultiplier(rawKey, clan);
  if (mult === undefined) return undefined;
  return {
    pointsPerTon: BASE_FIGHTER_POINTS_PER_TON * mult,
    bonusPoints: 0,
    primitiveFactor: 1,
    maximumTonnage: floorToHalfTon(si * (spheroid ? 3.6 : 4.5)),
  };
}

/** TestEntity.getArmorPoints (L1148-1154) uncapped by maximumPoints. */
export function aerospaceArmorPointsForTonnage(
  profile: IAerospaceArmorProfile,
  tons: number,
): number {
  return Math.trunc(
    Math.floor(tons * profile.pointsPerTon + profile.bonusPoints) *
      profile.primitiveFactor,
  );
}

/** Entity.getArmorWeight (L13160-13162), SmallCraft:783-796, Jumpship:1067-1079. */
export function aerospaceArmorTonnageForPoints(
  profile: IAerospaceArmorProfile,
  points: number,
): number {
  if (!isValidWeight(points)) return Number.NaN;
  const raw =
    profile.primitiveFactor === 1
      ? points
      : Math.ceil(points / profile.primitiveFactor);
  const net = Math.max(0, raw - profile.bonusPoints);
  return net === 0 ? 0 : roundArmorNextHalfTon(net / profile.pointsPerTon);
}

export interface IAerospacePatchworkLocation {
  readonly points: number;
  readonly armorCode: number;
  readonly clan: boolean;
}

/**
 * Entity.getArmorWeight (L13145-13152) and TestEntity.getWeightAllocatedArmor
 * (L605-615) for patchwork AeroSpaceFighter. Sums unrounded location tonnages
 * then applies RoundWeight.NEXT_HALF_TON (RoundWeight.java:56,119-121) so
 * sub-gram binary64 sum noise does not add a phantom +0.5 t.
 */
export function aerospacePatchworkArmorWeight(
  locations: readonly IAerospacePatchworkLocation[],
): number | undefined {
  let total = 0;
  for (const loc of locations) {
    if (!Number.isInteger(loc.points) || loc.points < 0) return undefined;
    const mult = fighterArmorMultiplier(loc.armorCode, loc.clan);
    if (mult === undefined) return undefined;
    total += loc.points / (BASE_FIGHTER_POINTS_PER_TON * mult);
  }
  if (!Number.isFinite(total)) return undefined;
  if (total === 0) return 0;
  const rounded = roundArmorNextHalfTon(total);
  return Number.isFinite(rounded) ? rounded : undefined;
}

export interface IAerospaceArmorResult {
  mass: number;
  maximum: number;
  available: number;
}

/** Stable sourceWeight API: retain its existing unsupported-mass boundaries. */
export function aerospaceArmor(
  input: IAerospaceArmorInput,
): IAerospaceArmorResult | undefined {
  if (
    ![0, 19, JAVA_PRIMITIVE_FIGHTER_ARMOR_CODE, 40, 41].includes(
      input.armorCode,
    )
  )
    return undefined;
  if (input.advanced && input.armorCode !== 41) return undefined;
  const profile = aerospaceArmorProfile(input);
  if (!profile) return undefined;
  const mass = aerospaceArmorTonnageForPoints(profile, input.allocated);
  const maximum = profile.maximumTonnage;
  return {
    mass,
    maximum,
    available: aerospaceArmorPointsForTonnage(
      profile,
      input.large ? Math.min(mass, maximum) : mass,
    ),
  };
}

export interface ISmallCraftArmorFacts {
  readonly tonnage: number;
  readonly structuralIntegrity: number;
  readonly motionType: AerospaceMotionType;
  readonly techBase: TechBase;
  readonly armorType: ArmorTypeEnum;
  readonly smallCraftArmorType?: string;
  readonly smallCraftArmorTechBase?: TechBase;
}

function smallCraftProfile(
  facts: ISmallCraftArmorFacts,
): IAerospaceArmorProfile {
  const native = facts.smallCraftArmorType;
  // A named but unsupported material must stay unavailable.
  const projection = native
    ? resolveSmallCraftArmorTag(
        native,
        facts.armorType,
        facts.smallCraftArmorTechBase,
      )
    : resolveSmallCraftArmor(facts.armorType, undefined);
  const clan =
    projection?.techLevel === undefined
      ? facts.techBase === TechBase.CLAN
      : isClanTechLevel(projection.techLevel);
  const profile =
    projection === undefined
      ? undefined
      : aerospaceArmorProfile({
          armorCode: projection.code,
          clan,
          tonnage: facts.tonnage,
          structuralIntegrity: facts.structuralIntegrity,
          spheroid: facts.motionType === AerospaceMotionType.SPHEROID,
          large: true,
          advanced: false,
        });
  if (!profile)
    throw new RangeError(
      `Unsupported small-craft armor: ${native ?? facts.armorType}`,
    );
  return profile;
}

export interface ISmallCraftArmorLimits {
  readonly pointsPerTon: number;
  readonly maximumTonnage: number;
  readonly maximumPoints: number;
  readonly availablePoints: number;
}

/** TestSmallCraft:99-139 and TestEntity:1148-1153; no per-location maximum. */
export function smallCraftArmor(
  facts: ISmallCraftArmorFacts & { readonly armorTonnage: number },
): ISmallCraftArmorLimits {
  const profile = smallCraftProfile(facts);
  const maximumPoints = aerospaceArmorPointsForTonnage(
    profile,
    profile.maximumTonnage,
  );
  return {
    pointsPerTon: profile.pointsPerTon,
    maximumTonnage: profile.maximumTonnage,
    maximumPoints,
    availablePoints: Math.min(
      maximumPoints,
      aerospaceArmorPointsForTonnage(profile, facts.armorTonnage),
    ),
  };
}

/** SmallCraft:783-797 reverses primitive rounding before subtracting SI armor. */
export function smallCraftArmorWeight(
  facts: ISmallCraftArmorFacts,
  points: number,
): number {
  return aerospaceArmorTonnageForPoints(smallCraftProfile(facts), points);
}
