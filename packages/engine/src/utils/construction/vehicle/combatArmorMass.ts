/**
 * Armor mass of a combat vehicle from its BLK armor codes, or the reason it has
 * none. MegaMek 48fcb2f64: uniform armor Entity.java:13145-13164, patchwork
 * TestEntity.java:588-616,1017-1018.
 */
import {
  decodeBlkArmorType,
  decodeNativeArmorType,
} from '@/services/conversion/BlkArmorCodes';
import {
  ArmorTypeEnum,
  getArmorDefinition,
  JAVA_PATCHWORK_ARMOR_CODE,
} from '@/types/construction/ArmorType';
import { ceilComponentTons } from '@/utils/physical/weightUtils';

import { computeVehicleArmorWeight } from './armor';

// TestTank.java:106-122 offers only F_TANK_EQUIPMENT armor. ArmorType.java:
// 695-721,744-764,1048-1103 give these four F_MEK_EQUIPMENT only.
const MEK_ONLY_ARMOR: ReadonlySet<ArmorTypeEnum> = new Set([
  ArmorTypeEnum.INDUSTRIAL,
  ArmorTypeEnum.PRIMITIVE,
  ArmorTypeEnum.HEAT_DISSIPATING,
  ArmorTypeEnum.IMPACT_RESISTANT,
]);

export interface CombatArmorMassInput {
  readonly armorType: number;
  /** Armor side of uniform armor (from `armor_tech_level`). */
  readonly clanArmor: boolean;
  /** BLKTankFile.java:305-312 gives every patchwork location the chassis side. */
  readonly clanChassis: boolean;
  readonly totalArmorPoints: number;
  readonly armorTypeByLocation?: Readonly<Record<string, number>>;
  readonly armorByLocation?: Readonly<Record<string, number>>;
}

type Refusal = {
  readonly ok: false;
  readonly kind: 'unsupported-subclass' | 'invalid-term';
  readonly reason: string;
};

export type CombatArmorMass =
  | {
      readonly ok: true;
      readonly armorType: ArmorTypeEnum;
      readonly tonnage: number;
    }
  | Refusal;

/** The weighable type for one code; `where` names a patchwork location. */
function combatArmorType(
  code: number,
  clan: boolean,
  where = '',
): { readonly ok: true; readonly type: ArmorTypeEnum } | Refusal {
  const native = decodeNativeArmorType(code, clan);
  if (native !== undefined && MEK_ONLY_ARMOR.has(native)) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `MegaMek does not allow ${getArmorDefinition(native)?.name} armor on a combat vehicle${where}`,
    };
  }
  // Anti-penetrative armor is allowed (ArmorType.java:1117-1118) but the
  // uniform editor cannot select it, so decodeBlkArmorType omits it.
  const type =
    native === ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION
      ? native
      : decodeBlkArmorType(code, clan);
  return type === undefined
    ? {
        ok: false,
        kind: 'unsupported-subclass',
        reason: `unsupported combat vehicle armorType ${String(code)}${where}`,
      }
    : { ok: true, type };
}

/** Each location unrounded, then the sum rounded up to the half ton once. */
function patchworkArmorMass(input: CombatArmorMassInput): CombatArmorMass {
  let points = 0;
  let tons = 0;
  for (const [location, code] of Object.entries(
    input.armorTypeByLocation ?? {},
  )) {
    const armor = combatArmorType(code, input.clanChassis, ` (${location})`);
    if (!armor.ok) return armor;
    const atLocation = input.armorByLocation?.[location] ?? 0;
    points += atLocation;
    tons += atLocation / (getArmorDefinition(armor.type)?.pointsPerTon ?? 16);
  }
  if (!input.armorTypeByLocation || points !== input.totalArmorPoints) {
    return {
      ok: false,
      kind: 'invalid-term',
      reason: `patchwork armor covers ${points} of ${input.totalArmorPoints} armor points`,
    };
  }
  return {
    ok: true,
    armorType: ArmorTypeEnum.PATCHWORK,
    tonnage: tons === 0 ? 0 : ceilComponentTons(tons, 'half-ton'),
  };
}

export function combatVehicleArmorMass(
  input: CombatArmorMassInput,
): CombatArmorMass {
  if (input.armorType === JAVA_PATCHWORK_ARMOR_CODE) {
    return patchworkArmorMass(input);
  }
  const armor = combatArmorType(input.armorType, input.clanArmor);
  return armor.ok
    ? {
        ok: true,
        armorType: armor.type,
        tonnage: computeVehicleArmorWeight(input.totalArmorPoints, armor.type),
      }
    : armor;
}
