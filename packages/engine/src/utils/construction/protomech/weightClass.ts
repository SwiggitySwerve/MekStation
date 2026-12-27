/**
 * ProtoMech Weight Class — Single TypeScript Owner
 *
 * Mirrors pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/units/EntityWeightClass.java:49-54`
 *   (`WEIGHT_LIGHT = 1` .. `WEIGHT_SUPER_HEAVY = 5`)
 * - `megamek/src/megamek/common/units/ProtoMek.java:416`
 *   (`getWeightClass() == EntityWeightClass.WEIGHT_SUPER_HEAVY` -> `TA_ULTRA`)
 * - `megamek/src/megamek/common/verifier/TestProtoMek.java:60-71`
 *   (`MIN_TONNAGE = 2.0`, `MAX_STD_TONNAGE = 9.0`, `MAX_TONNAGE = 15.0`)
 *
 * And pinned MegaMekLab `62bf19360382049e2e6a1e8f24e859e27bdc5878`
 * (`config/reference-policy/derivation.json` `goalPins.megameklab`):
 * - `megameklab/src/megameklab/ui/protoMek/PMChassisView.java:205-207`
 *   (`isUltraHeavy(): getTonnage() > TestProtoMek.MAX_STD_TONNAGE`)
 */

import { WeightClass } from '@/types/enums/WeightClass';
import { ProtoWeightClass } from '@/types/unit/ProtoMechInterfaces';

// Tonnage range constants

/** Minimum tonnage for a Standard ProtoMech (`TestProtoMek.MIN_TONNAGE`). */
export const PROTO_MIN_TONNAGE = 2;
/** Maximum tonnage for a Standard ProtoMech (`TestProtoMek.MAX_STD_TONNAGE`). */
export const PROTO_MAX_STANDARD_TONNAGE = 9;
/** Maximum tonnage for any ProtoMech (`TestProtoMek.MAX_TONNAGE`). */
export const PROTO_MAX_TONNAGE = 15;

// Single authoritative weight class table & projections

export interface ProtoWeightClassBand {
  readonly maxTonnage: number;
  readonly protoWeightClass: ProtoWeightClass;
  readonly unitWeightClass: WeightClass;
}

/**
 * Single authoritative ProtoMech weight-class threshold table
 * (`EntityWeightClass.protoWeightLimits = { 0, 3, 5, 7, 9, 10 }`).
 *
 * Ordered ascending from Light (`<= 3 t`) through Assault (`<= 9 t`);
 * anything above `PROTO_MAX_STANDARD_TONNAGE` (`9 t`) resolves to
 * `PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND` (`WEIGHT_SUPER_HEAVY`).
 */
const PROTO_WEIGHT_CLASS_LIMITS: readonly ProtoWeightClassBand[] =
  Object.freeze([
    {
      maxTonnage: 3,
      protoWeightClass: ProtoWeightClass.LIGHT,
      unitWeightClass: WeightClass.LIGHT,
    },
    {
      maxTonnage: 5,
      protoWeightClass: ProtoWeightClass.MEDIUM,
      unitWeightClass: WeightClass.MEDIUM,
    },
    {
      maxTonnage: 7,
      protoWeightClass: ProtoWeightClass.HEAVY,
      unitWeightClass: WeightClass.HEAVY,
    },
    {
      maxTonnage: PROTO_MAX_STANDARD_TONNAGE,
      protoWeightClass: ProtoWeightClass.ASSAULT,
      unitWeightClass: WeightClass.ASSAULT,
    },
  ]);

const PROTO_ULTRAHEAVY_WEIGHT_CLASS_BAND: ProtoWeightClassBand = Object.freeze({
  maxTonnage: PROTO_MAX_TONNAGE,
  protoWeightClass: ProtoWeightClass.ULTRAHEAVY,
  unitWeightClass: WeightClass.SUPERHEAVY,
});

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
 * Derive the public shared `WeightClass` for a ProtoMech from individual unit tonnage.
 *
 * Intended for shared unit boundaries (`ProtoMechUnitHandler`, `customUnitMetadata`,
 * index/detail mappers) without duplicating ProtoMech tonnage cutoffs.
 */
export function getProtoUnitWeightClass(tonnage: number): WeightClass {
  return getProtoWeightClassBand(tonnage).unitWeightClass;
}

/** Upper-snake catalog token of the unit files. */
export function toProtoCatalogWeightClassToken(
  weightClass: ProtoWeightClass,
): string {
  return weightClass.toUpperCase();
}
