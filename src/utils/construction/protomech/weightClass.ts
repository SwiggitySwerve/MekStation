/**
 * ProtoMech Weight Class — Single TypeScript Owner
 *
 * Mirrors pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:49-54`
 *   (`WEIGHT_LIGHT = 1` .. `WEIGHT_SUPER_HEAVY = 5`)
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:106`
 *   (`protoWeightLimits = { 0, 3, 5, 7, 9, 10 }`)
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:178-184,397-402`
 *   (`<=3 Light`, `<=5 Medium`, `<=7 Heavy`, `<=9 Assault`, `>9 WEIGHT_SUPER_HEAVY`)
 * - `megamek/src/megamek/common/units/ProtoMek.java:416`
 *   (`getWeightClass() == EntityWeightClass.WEIGHT_SUPER_HEAVY` -> `TA_ULTRA`)
 * - `megamek/src/megamek/common/verifier/TestProtoMek.java:60-71`
 *   (`MIN_TONNAGE = 2.0`, `MAX_STD_TONNAGE = 9.0`, `MAX_TONNAGE = 15.0`)
 *
 * And pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * (`config/reference-policy/derivation.json` `goalPins.megameklab`):
 * - `megameklab/src/megameklab/ui/protoMek/PMChassisView.java:205-207`
 *   (`isUltraHeavy(): getTonnage() > TestProtoMek.MAX_STD_TONNAGE`)
 *
 * Python converter mirror:
 * `scripts/megameklab-conversion/blk_protomech_converter.py:get_proto_weight_class`.
 * Cross-language and 86-unit catalog parity test:
 * `src/utils/construction/protomech/__tests__/weightClass.parity.test.tsx`.
 *
 * @spec openspec/changes/add-protomech-construction/specs/protomech-unit-system/spec.md
 * @spec openspec/changes/add-protomech-construction/tasks.md §2
 */

import { WeightClass } from '@/types/enums/WeightClass';
import {
  ProtoChassis,
  ProtoWeightClass,
} from '@/types/unit/ProtoMechInterfaces';

// =============================================================================
// Tonnage range constants
// =============================================================================

/** Minimum tonnage for a Standard ProtoMech (`TestProtoMek.MIN_TONNAGE`). */
export const PROTO_MIN_TONNAGE = 2;
/** Maximum tonnage for a Standard ProtoMech (`TestProtoMek.MAX_STD_TONNAGE`). */
export const PROTO_MAX_STANDARD_TONNAGE = 9;
/** Maximum tonnage for any ProtoMech (`TestProtoMek.MAX_TONNAGE`). */
export const PROTO_MAX_TONNAGE = 15;

// =============================================================================
// Single authoritative weight class table & projections
// =============================================================================

export interface ProtoWeightClassBand {
  readonly maxTonnage: number;
  readonly protoWeightClass: ProtoWeightClass;
  readonly unitWeightClass: WeightClass;
  readonly catalogToken: string;
}

/**
 * Single authoritative ProtoMech weight-class threshold table
 * (`EntityWeightClass.protoWeightLimits = { 0, 3, 5, 7, 9, 10 }`).
 *
 * Ordered ascending from Light (`<= 3 t`) through Assault (`<= 9 t`);
 * anything above `PROTO_MAX_STANDARD_TONNAGE` (`9 t`) resolves to
 * `PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND` (`WEIGHT_SUPER_HEAVY`).
 */
export const PROTO_WEIGHT_CLASS_LIMITS: readonly ProtoWeightClassBand[] =
  Object.freeze([
    {
      maxTonnage: 3,
      protoWeightClass: ProtoWeightClass.LIGHT,
      unitWeightClass: WeightClass.LIGHT,
      catalogToken: 'LIGHT',
    },
    {
      maxTonnage: 5,
      protoWeightClass: ProtoWeightClass.MEDIUM,
      unitWeightClass: WeightClass.MEDIUM,
      catalogToken: 'MEDIUM',
    },
    {
      maxTonnage: 7,
      protoWeightClass: ProtoWeightClass.HEAVY,
      unitWeightClass: WeightClass.HEAVY,
      catalogToken: 'HEAVY',
    },
    {
      maxTonnage: PROTO_MAX_STANDARD_TONNAGE,
      protoWeightClass: ProtoWeightClass.ASSAULT,
      unitWeightClass: WeightClass.ASSAULT,
      catalogToken: 'ASSAULT',
    },
  ]);

const PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND: ProtoWeightClassBand = Object.freeze({
  maxTonnage: PROTO_MAX_TONNAGE,
  protoWeightClass: ProtoWeightClass.ULTRAHEAVY,
  unitWeightClass: WeightClass.SUPERHEAVY,
  catalogToken: 'ULTRAHEAVY',
});

const ALL_PROTO_WEIGHT_CLASS_BANDS: readonly ProtoWeightClassBand[] = [
  ...PROTO_WEIGHT_CLASS_LIMITS,
  PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND,
];

const BAND_BY_PROTO_WEIGHT_CLASS: ReadonlyMap<
  ProtoWeightClass,
  ProtoWeightClassBand
> = new Map(
  ALL_PROTO_WEIGHT_CLASS_BANDS.map((band) => [band.protoWeightClass, band]),
);

function getProtoWeightClassBand(tonnage: number): ProtoWeightClassBand {
  for (const band of PROTO_WEIGHT_CLASS_LIMITS) {
    if (tonnage <= band.maxTonnage) return band;
  }
  return PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND;
}

/**
 * Derive the ProtoMech-domain `ProtoWeightClass` from individual unit tonnage.
 *
 * `<=3` Light, `<=5` Medium, `<=7` Heavy, `<=9` Assault, `>9` Ultraheavy
 * (`EntityWeightClass.java:106,178-184,397-402`; `PMChassisView.java:205-207`).
 */
export function getProtoWeightClass(tonnage: number): ProtoWeightClass {
  return getProtoWeightClassBand(tonnage).protoWeightClass;
}

/**
 * Project a `ProtoWeightClass` to the shared public `WeightClass` enum.
 *
 * `ProtoWeightClass.ULTRAHEAVY` projects to `WeightClass.SUPERHEAVY`, matching
 * MegaMek `EntityWeightClass.WEIGHT_SUPER_HEAVY = 5` (`EntityWeightClass.java:54,106,397-402`,
 * `ProtoMek.java:416`).
 */
export function toProtoUnitWeightClass(
  weightClass: ProtoWeightClass,
): WeightClass {
  const band = BAND_BY_PROTO_WEIGHT_CLASS.get(weightClass);
  if (!band) {
    throw new Error(`Unknown ProtoWeightClass: ${String(weightClass)}`);
  }
  return band.unitWeightClass;
}

/**
 * Derive the public shared `WeightClass` for a ProtoMech from individual unit tonnage.
 *
 * Intended for shared unit boundaries (`ProtoMechUnitHandler`, `customUnitMetadata`,
 * index/detail mappers) without duplicating ProtoMech tonnage cutoffs.
 */
export function getProtoUnitWeightClass(tonnage: number): WeightClass {
  return getProtoWeightClassBand(tonnage).unitWeightClass;
}

/** Upper-snake catalog token matching `blk_protomech_converter.py`. */
export function toProtoCatalogWeightClassToken(
  weightClass: ProtoWeightClass,
): string {
  const band = BAND_BY_PROTO_WEIGHT_CLASS.get(weightClass);
  if (!band) {
    throw new Error(
      `No ProtoMech catalog token for weightClass: ${String(weightClass)}`,
    );
  }
  return band.catalogToken;
}

// =============================================================================
// Chassis × tonnage legality
// =============================================================================

/**
 * Return true when the chassis type is legal for the given tonnage.
 *
 * Rules:
 * - Every motive accepts any legal tonnage (2–15), one spinner for all
 *   (PMChassisView.java:79). Ultraheavy is a mass above 9 t, not a chassis, so the
 *   deprecated `Ultraheavy` value is held to the same range. The pinned verifier has
 *   no glider weight rule (MML's spinner only raises a glider's minimum to 10 t when
 *   ultra and glider tech are legal, which is tech filtering and deferred).
 */
export function isChassisLegalForTonnage(
  chassisType: ProtoChassis,
  tonnage: number,
): boolean {
  switch (chassisType) {
    case ProtoChassis.ULTRAHEAVY:
    case ProtoChassis.GLIDER:
    case ProtoChassis.BIPED:
    case ProtoChassis.QUAD:
      return tonnage >= PROTO_MIN_TONNAGE && tonnage <= PROTO_MAX_TONNAGE;
    default:
      return false;
  }
}

// Re-export for convenience
export { ProtoWeightClass } from '@/types/unit/ProtoMechInterfaces';
