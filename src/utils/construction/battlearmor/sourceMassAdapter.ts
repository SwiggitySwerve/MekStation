/**
 * A suit's verifier weight includes its share of squad mounts plus
 * equipment mounted on that trooper. Sum in tons to preserve the order
 * of rounding at the weapon, trooper and squad boundaries.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `TestBattleArmor.java:435-525,1170-1314`, `TestEntity.java:165,244-246,1011-1020,1668-1673`
 * - `BattleArmor.java:79-91,653-658,1200-1201`, `EntityWeightClass.java:77,438-440`
 */

import {
  BAWeightClass,
  BA_WEIGHT_CLASS_LIMITS,
} from '@/types/unit/BattleArmorInterfaces';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

import { resolveBattleArmorSourceArmorWeightPerPoint } from './sourceArmor';
import {
  parseBattleArmorEquipmentLine,
  resolveBattleArmorDwpAmmoLinks,
  type BAMountLoc,
  type ResolvedBAMount,
} from './sourceEquipment';
import { resolveBattleArmorMount } from './sourceEquipmentMass';
import {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  parseBattleArmorBlkHeader,
  type BattleArmorBlkSource,
  type BattleArmorMotionMode,
} from './sourceHeader';

export {
  computeBattleArmorStructureWeightTons,
  computeBattleArmorTurretWeightTons,
  type BattleArmorBlkSource,
  type BattleArmorMotionMode,
};

export type BattleArmorSourceQuantityKey =
  | 'weightDesign'
  | 'armorPoints'
  | 'weightExact'
  | 'weightRounded';

export interface BattleArmorTrooperMassTerms {
  readonly trooperIndex: number;
  readonly getWeightStructure: number;
  readonly getWeightArmor: number;
  readonly getWeightMisc: number;
  readonly getWeightMiscEquip: number;
  readonly getWeightWeapon: number;
  readonly getWeightAmmo: number;
  readonly rounding: number;
  /** Rounded per-trooper mass in metric tons (`TestBattleArmor.calculateWeight(i)`). */
  readonly total: number;
}

export interface BattleArmorSourceMassFacts {
  /** Native verifier quantities owned by this adapter (tons / points). */
  readonly quantities: Partial<Record<BattleArmorSourceQuantityKey, number>>;
  /** Explicit reasons for any quantity that could not be derived. */
  readonly quantityGaps: Partial<Record<BattleArmorSourceQuantityKey, string>>;
  /** Flattened additive weight terms (`trooper.<i>.<term>`), in metric tons. */
  readonly terms: Readonly<Record<string, number>>;
  /** Complete per-trooper breakdowns for indices `0..squadSize-1`. */
  readonly troopers: readonly BattleArmorTrooperMassTerms[];
  /** Exact squad mass (`TestBattleArmor.calculateWeightExact`), in tons. */
  readonly weightTotal?: number;
  /** Rounded squad mass (`TestEntity.calculateWeight`), in tons. */
  readonly roundedTotal?: number;
  /** Explicit reasons for omitted additive terms or squad totals. */
  readonly termGaps: Readonly<Record<string, string>>;
  /** Each unresolved BLK equipment line followed by the reason it could not be weighed. */
  readonly unresolved: readonly string[];
  /** Present when the parsed BLK cannot produce BA facts at all. */
  readonly unavailable?: string;
}

const WEIGHT_CLASS_ENUM: readonly BAWeightClass[] = [
  BAWeightClass.PA_L,
  BAWeightClass.LIGHT,
  BAWeightClass.MEDIUM,
  BAWeightClass.HEAVY,
  BAWeightClass.ASSAULT,
];

function mountAppliesToTrooper(
  entityLocation: number,
  mountLoc: BAMountLoc,
  trooperIndex: number,
): boolean {
  // TestBattleArmor.java:1176-1186, 1226-1236, 1257-1269
  if (
    entityLocation !== 0 &&
    (entityLocation !== trooperIndex || trooperIndex === 0)
  ) {
    return false;
  }
  if (
    entityLocation === trooperIndex &&
    trooperIndex !== 0 &&
    mountLoc === 'NONE'
  ) {
    return false;
  }
  return true;
}

function unavailableResult(reason: string): BattleArmorSourceMassFacts {
  return {
    quantities: {},
    quantityGaps: {
      weightDesign: reason,
      armorPoints: reason,
      weightExact: reason,
      weightRounded: reason,
    },
    terms: {},
    troopers: [],
    termGaps: {},
    unresolved: [],
    unavailable: reason,
  };
}

/**
 * Derive native Battle Armor verifier quantities and additive per-trooper mass
 * terms from a parsed BLK document.
 */
export function deriveBattleArmorSourceMass(
  document: BattleArmorBlkSource,
): BattleArmorSourceMassFacts {
  const headerResult = parseBattleArmorBlkHeader(document);
  if (!headerResult.ok) return unavailableResult(headerResult.unavailable);
  const h = headerResult.header;

  const quantities: Partial<Record<BattleArmorSourceQuantityKey, number>> = {};
  const quantityGaps: Partial<Record<BattleArmorSourceQuantityKey, string>> =
    {};
  const terms: Record<string, number> = {};
  const termGaps: Record<string, string> = {};
  const unresolved: string[] = [];

  if (h.squadSize !== undefined && h.weightClass !== undefined) {
    const limitKg =
      BA_WEIGHT_CLASS_LIMITS[WEIGHT_CLASS_ENUM[h.weightClass]].maxMassKg;
    quantities.weightDesign = (limitKg / 1000) * h.squadSize;
  } else {
    quantityGaps.weightDesign = h.squadSizeGap ?? h.weightClassGap!;
  }

  if (h.squadSize !== undefined && h.armorPerTrooper !== undefined) {
    quantities.armorPoints = h.armorPerTrooper * h.squadSize;
  } else {
    quantityGaps.armorPoints = h.squadSizeGap ?? h.armorArrayGap!;
  }

  if (h.squadSize === undefined) {
    quantityGaps.weightExact = h.squadSizeGap!;
    quantityGaps.weightRounded = h.squadSizeGap!;
    return {
      quantities,
      quantityGaps,
      terms,
      troopers: [],
      termGaps,
      unresolved,
    };
  }

  let armorWeight: number | undefined;
  let armorWeightGap: string | undefined;
  if (h.armorPerTrooper === undefined) {
    armorWeightGap = h.armorArrayGap;
  } else if (h.armorTypeCode === undefined) {
    armorWeightGap = h.armorTypeGap;
  } else if (h.armorTechInvalid) {
    armorWeightGap = 'Invalid BattleArmor armor_tech tag';
  } else {
    const resolvedArmor = resolveBattleArmorSourceArmorWeightPerPoint({
      armorTypeCode: h.armorTypeCode,
      armorTechLevel: h.armorTechLevel,
      isClanChassis: h.isClanChassis,
      isMixedTech: h.isMixedTech,
    });
    if ('gap' in resolvedArmor) armorWeightGap = resolvedArmor.gap;
    else armorWeight = resolvedArmor.weightPerPoint * h.armorPerTrooper;
  }

  const equipByLocLower = new Map<string, readonly string[]>();
  for (const [key, lines] of Object.entries(
    document.equipmentByLocation ?? {},
  )) {
    equipByLocLower.set(key.trim().toLowerCase(), lines);
  }
  const squadLocationName = h.isClanChassis ? 'point' : 'squad';
  const resolvedMounts: ResolvedBAMount[] = [];
  const unresolvedByLocation: Array<{
    readonly entityLocation: number;
    readonly mountLoc: BAMountLoc;
    readonly reason: string;
  }> = [];

  for (let loc = 0; loc <= h.squadSize; loc++) {
    const blockKey = loc === 0 ? squadLocationName : `trooper ${loc}`;
    for (const rawLine of equipByLocLower.get(blockKey) ?? []) {
      const parsedLine = parseBattleArmorEquipmentLine(rawLine, loc);
      if (!parsedLine.equipName && !parsedLine.parseError) continue;
      if (h.weightClass === undefined) {
        const reason = `${rawLine}: cannot resolve BA equipment weight without valid weightclass`;
        unresolved.push(reason);
        unresolvedByLocation.push({
          entityLocation: loc,
          mountLoc: parsedLine.mountLoc,
          reason,
        });
        continue;
      }
      const res = resolveBattleArmorMount(parsedLine, {
        weightClass: h.weightClass,
        isClanChassis: h.isClanChassis,
        isMixedTech: h.isMixedTech,
        fallbackPrefix: h.fallbackPrefix,
      });
      if (res.ok) resolvedMounts.push(res.mount);
      else {
        unresolved.push(res.reason);
        unresolvedByLocation.push({
          entityLocation: loc,
          mountLoc: res.parsed.mountLoc,
          reason: res.reason,
        });
      }
    }
  }

  const dwpAmmoLinks = resolveBattleArmorDwpAmmoLinks(resolvedMounts);
  const hasDwpWeapon = resolvedMounts.some(
    (m) => m.kind === 'weapon' && m.parsed.dwpMounted,
  );
  if (hasDwpWeapon) {
    for (const mount of resolvedMounts) {
      if (mount.kind === 'ammo' && mount.ammoPool === undefined) {
        const reason = `${mount.parsed.rawLine}: unresolved ammo pool while :DWP weapon is mounted`;
        unresolved.push(reason);
        unresolvedByLocation.push({
          entityLocation: mount.parsed.entityLocation,
          mountLoc: mount.parsed.mountLoc,
          reason,
        });
      }
    }
  }

  const troopers: BattleArmorTrooperMassTerms[] = [];
  let squadTotal = 0;
  let squadComplete = true;
  let firstIncompleteReason: string | undefined;

  for (let i = 0; i < h.squadSize; i++) {
    const prefix = `trooper.${i}`;

    if (h.structureWeight !== undefined) {
      terms[`${prefix}.getWeightStructure`] = h.structureWeight;
    } else {
      termGaps[`${prefix}.getWeightStructure`] =
        h.structureGap ?? 'Unavailable BattleArmor structure mass';
    }

    if (armorWeight !== undefined) {
      terms[`${prefix}.getWeightArmor`] = armorWeight;
    } else {
      termGaps[`${prefix}.getWeightArmor`] =
        armorWeightGap ?? 'Unavailable BattleArmor armor mass';
    }

    if (h.miscTurretWeight !== undefined) {
      terms[`${prefix}.getWeightMisc`] = h.miscTurretWeight;
    } else {
      termGaps[`${prefix}.getWeightMisc`] =
        h.miscTurretGap ?? 'Unavailable BattleArmor turret mass';
    }

    const trooperUnresolved = unresolvedByLocation.filter((u) =>
      mountAppliesToTrooper(u.entityLocation, u.mountLoc, i),
    );

    let miscEquipWeight: number | undefined;
    let weaponWeight: number | undefined;
    let ammoWeight: number | undefined;

    if (trooperUnresolved.length > 0) {
      const reason = trooperUnresolved.map((u) => u.reason).join('; ');
      termGaps[`${prefix}.getWeightMiscEquip`] = reason;
      termGaps[`${prefix}.getWeightWeapon`] = reason;
      termGaps[`${prefix}.getWeightAmmo`] = reason;
    } else {
      let weaponTons = 0;
      miscEquipWeight = 0;
      ammoWeight = 0;

      for (const mount of resolvedMounts) {
        if (
          !mountAppliesToTrooper(
            mount.parsed.entityLocation,
            mount.parsed.mountLoc,
            i,
          )
        ) {
          continue;
        }
        if (mount.kind === 'weapon') {
          if (mount.parsed.apmMounted) continue;
          weaponTons += mount.tonnage;
        } else if (mount.kind === 'misc') {
          if (!mount.excludedMisc) miscEquipWeight += mount.tonnage;
        } else {
          // TestBattleArmor.java:1270-1283. Resolve the pack link before
          // applying a squad support modifier, retaining fractional kg.
          const factor = dwpAmmoLinks.get(mount)
            ? 0.75
            : mount.parsed.sswMounted
              ? h.isClanChassis
                ? 0.4
                : 0.5
              : 1;
          ammoWeight += mount.tonnage * factor;
        }
      }

      weaponWeight = roundWeightToNearestKg(weaponTons);
      terms[`${prefix}.getWeightMiscEquip`] = miscEquipWeight;
      terms[`${prefix}.getWeightWeapon`] = weaponWeight;
      terms[`${prefix}.getWeightAmmo`] = ammoWeight;
    }

    if (
      h.structureWeight !== undefined &&
      armorWeight !== undefined &&
      h.miscTurretWeight !== undefined &&
      miscEquipWeight !== undefined &&
      weaponWeight !== undefined &&
      ammoWeight !== undefined
    ) {
      const rawSum =
        h.structureWeight +
        armorWeight +
        h.miscTurretWeight +
        miscEquipWeight +
        weaponWeight +
        ammoWeight;
      const roundedTrooper = roundWeightToNearestKg(rawSum);
      const rounding = roundedTrooper - rawSum;
      terms[`${prefix}.rounding`] = rounding;
      troopers.push({
        trooperIndex: i,
        getWeightStructure: h.structureWeight,
        getWeightArmor: armorWeight,
        getWeightMisc: h.miscTurretWeight,
        getWeightMiscEquip: miscEquipWeight,
        getWeightWeapon: weaponWeight,
        getWeightAmmo: ammoWeight,
        rounding,
        total: roundedTrooper,
      });
      squadTotal += roundedTrooper;
    } else {
      const reason =
        termGaps[`${prefix}.getWeightStructure`] ??
        termGaps[`${prefix}.getWeightArmor`] ??
        termGaps[`${prefix}.getWeightMisc`] ??
        termGaps[`${prefix}.getWeightMiscEquip`] ??
        'Incomplete BattleArmor trooper mass terms';
      termGaps[`${prefix}.rounding`] = reason;
      squadComplete = false;
      firstIncompleteReason ??= reason;
    }
  }

  if (squadComplete) {
    const roundedTotal = roundWeightToNearestKg(squadTotal);
    quantities.weightExact = squadTotal;
    quantities.weightRounded = roundedTotal;
    return {
      quantities,
      quantityGaps,
      terms,
      troopers,
      weightTotal: squadTotal,
      roundedTotal,
      termGaps,
      unresolved,
    };
  }

  const gap = firstIncompleteReason ?? 'Incomplete BattleArmor mass derivation';
  quantityGaps.weightExact = gap;
  quantityGaps.weightRounded = gap;
  return {
    quantities,
    quantityGaps,
    terms,
    troopers,
    termGaps,
    unresolved,
  };
}
