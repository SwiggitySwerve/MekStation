/** ProtoMech construction mass, owned here and composed through public rules. */
import type { IProtoMech } from '@/types/unit/PersonnelInterfaces';

import { readBlkProtoEquipmentEntry } from '@/services/conversion/BlkProtoEquipmentEntry';
import { EngineType } from '@/types/construction/EngineType';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { itemAt } from '@/utils/indexed';
import { roundWeightToNearestKg } from '@/utils/physical/weightUtils';

import type { IHeatLoadMount } from '../vehicle/vehicleHeatLoad';

import { getNativeAmmoBVGroup } from '../battleValueAmmo';
import { isVariableCatalogWeight } from '../catalogWeight';
import {
  isSavedAmmoBin,
  loadAmmunitionCatalog,
} from '../equipmentBV/catalogLoader';
import { getEquipmentEntry } from '../equipmentBVResolver';
import { getCatalogHeatNeutralWeaponHeat } from '../vehicle/supportPayload';
import {
  isInsulatorLinkableLaser,
  sumVehicleHeatLoad,
} from '../vehicle/vehicleHeatLoad';
import { getProtoArmorDefinition, isProtoEDPArmorMount } from './armorType';
import { compactId } from './compactId';
import {
  accumulateProtoMountedTerms,
  classifyProtoCatalogMount,
  createUnavailableProtoMountedTerms,
  type ProtoMountedWeightTerms,
  type ProtoMountWeightCategory,
} from './mountWeightClass';
import { computeProtoEngineWeight } from './movementCaps';
import { isProtoExtendedJumpJet, isProtoUmu } from './movementRules';
import { getProtoAmmo } from './protoMechAmmo';
import {
  isProtoMagneticClampMount,
  isProtoMyomerBoosterMount,
  isProtoQuadMeleeKey,
  isProtoStandardJumpJet,
} from './systemEquipment';
import { PROTO_MAX_STANDARD_TONNAGE } from './weightClass';

export type ProtoMinimumWeightInput = Pick<
  IProtoMech,
  | 'weightPerUnit'
  | 'engineRating'
  | 'armorType'
  | 'hasMainGun'
  | 'armorByLocation'
> & {
  readonly metadata?: Pick<IProtoMech['metadata'], 'year'>;
  equipment: readonly (Pick<
    IProtoMech['equipment'][number],
    'equipmentId' | 'location'
  > &
    Partial<Pick<IProtoMech['equipment'][number], 'name'>>)[];
};

export interface ProtoWeightBreakdown {
  core: {
    engine: number | null;
    structure: number;
    controls: number;
    armor: number | null;
  };
  mounts: {
    equipmentId: string;
    weight: number | null;
    /** Pinned Java weight bucket, or `null` when missing or ambiguous. */
    category: ProtoMountWeightCategory | null;
  }[];
  /**
   * Independently measured Java mounted-equipment and inherited-zero terms
   * (`TestEntity.java:631-668,716-725,1011-1033,2065-2067`;
   * `TestProtoMek.java:149-152,240-243,492-507`, MegaMek `48fcb2f64a1b`).
   */
  mounted: ProtoMountedWeightTerms;
  heatSinks: number | null;
  minimum: number | undefined;
  /** Complete mass before TestProtoMek's final nearest-kilogram rounding. */
  exact: number | null;
  total: number | null;
  missingEquipment: string[];
}

/** Pinned SRMWeapon:70-75, StreakSRMWeapon:67-72, LRMWeapon:77-82,
 * StreakLRMWeapon:83-88 (48fcb2f64). Native family/rack identity is shared.
 */
const LAUNCHER_TONS_PER_TUBE: Readonly<Record<string, number>> = {
  SRM: 0.25,
  SRM_STREAK: 0.5,
  LRM: 0.2,
  LRM_STREAK: 0.4,
};

/** A context-free catalog mass cannot certify a variable-weight zero. */
export function getProtoMountWeight(equipmentId: string): number | undefined {
  const entry = getEquipmentEntry(equipmentId);
  if (
    !entry ||
    entry.weight === undefined ||
    !Number.isFinite(entry.weight) ||
    entry.weight < 0 ||
    isVariableCatalogWeight(entry)
  )
    return undefined;
  return entry.weight;
}

/** MiscType.java:496-497,867-882: UMUs use the standard JJ mass tiers. */
function propulsionMass(tonnage: number, improved: boolean): number {
  const standard = tonnage < 6 ? 0.05 : tonnage < 10 ? 0.1 : 0.15;
  return standard * (improved ? 2 : 1);
}

interface ResolvedProtoMount {
  readonly lookupName: string;
  readonly entry: ReturnType<typeof getEquipmentEntry>;
  readonly ammo: ReturnType<typeof getProtoAmmo>;
  readonly weight: number | undefined;
  readonly category: ProtoMountWeightCategory | null;
}

function resolveProtoMount(
  equipmentId: string,
  tonnage: number,
  name?: string,
): ResolvedProtoMount {
  const syntax = readBlkProtoEquipmentEntry(equipmentId);
  const lookupName = syntax.lookupName ?? equipmentId;
  if (!syntax.lookupName || syntax.errors.length) {
    return {
      lookupName,
      entry: undefined,
      ammo: undefined,
      weight: undefined,
      category: null,
    };
  }
  const ammo = getProtoAmmo(syntax.lookupName);
  const entry = getEquipmentEntry(syntax.lookupName);
  const shared = { lookupName, entry, ammo };
  if (ammo) {
    return {
      ...shared,
      weight:
        syntax.shots === undefined
          ? undefined
          : Math.ceil(ammo.kgPerShot * syntax.shots) / 1000,
      category: 'ammo',
    };
  }
  // A shot declaration belongs to ammunition, never a whole launcher/bin.
  if (syntax.shots !== undefined) {
    return { ...shared, weight: undefined, category: null };
  }
  // A bin has its ammunition record's mass and no heat, whatever launcher its
  // id or ammunition group names (TestProtoMek.java:492-502).
  if (isSavedAmmoBin(syntax.lookupName, name)) {
    return {
      ...shared,
      entry: undefined,
      weight:
        loadAmmunitionCatalog().get(syntax.lookupName)?.weight ??
        getProtoMountWeight(syntax.lookupName),
      category: null,
    };
  }
  const candidateId = entry?.id ?? syntax.lookupName;
  const id = compactId(candidateId.replace(/-registry$/, ''));
  // ArmorType extends MiscType (ArmorType.java:59); TestEntity.java:659 excludes
  // F_ELECTRIC_DISCHARGE_ARMOR from getWeightMiscEquip (mass stays in core.armor).
  if (isProtoEDPArmorMount(syntax.lookupName)) {
    return { ...shared, weight: 0, category: 'armor' };
  }
  if (id === 'eiinterface') {
    return { ...shared, weight: 0, category: 'miscEquipment' };
  }
  if (isProtoQuadMeleeKey(id)) {
    return { ...shared, weight: 1, category: 'miscEquipment' };
  }
  if (isProtoMyomerBoosterMount(candidateId)) {
    return {
      ...shared,
      weight: roundWeightToNearestKg(tonnage * 0.025),
      category: 'miscEquipment',
    };
  }
  if (isProtoStandardJumpJet(candidateId) || isProtoUmu(id)) {
    return {
      ...shared,
      weight: propulsionMass(tonnage, false),
      category: 'miscEquipment',
    };
  }
  if (isProtoExtendedJumpJet(id)) {
    return {
      ...shared,
      weight: propulsionMass(tonnage, true),
      category: 'miscEquipment',
    };
  }
  // These are distinct ProtoMech rules, not the BattleMech wing/clamp formulas.
  if (isProtoMagneticClampMount(candidateId)) {
    return {
      ...shared,
      weight: tonnage < 6 ? 0.25 : tonnage < 10 ? 0.5 : 1,
      category: 'miscEquipment',
    };
  }
  if (id === 'protomechpartialwing') {
    return {
      ...shared,
      weight: roundWeightToNearestKg(tonnage / 5),
      category: 'miscEquipment',
    };
  }
  const group = entry ? getNativeAmmoBVGroup(syntax.lookupName) : undefined;
  if (group) {
    const parts = group.split(':');
    const family = itemAt(parts, 0);
    const rack = parts[1];
    const multiplier = LAUNCHER_TONS_PER_TUBE[family];
    if (multiplier !== undefined) {
      return {
        ...shared,
        weight: Number(rack) * multiplier,
        category: classifyProtoCatalogMount(syntax.lookupName, entry),
      };
    }
  }
  return {
    ...shared,
    weight: getProtoMountWeight(syntax.lookupName),
    category: classifyProtoCatalogMount(syntax.lookupName, entry),
  };
}

export function getProtoArmorPoints(
  unit: Pick<ProtoMinimumWeightInput, 'armorByLocation'>,
): number {
  return Object.values(unit.armorByLocation).reduce(
    (sum, points) => sum + points,
    0,
  );
}

/** TestProtoMek.java:176-177: allocated armor stays unrounded. */
export function computeProtoArmorWeight(
  points: number,
  armorType: number | undefined,
): number | null {
  const armor = getProtoArmorDefinition(armorType);
  if (!armor || !Number.isSafeInteger(points) || points < 0) return null;
  return points * armor.weightPerPoint;
}

/** TestProtoMek.java:135-177 and TestEntity.java:1011-1032 (48fcb2f64).
 * Known terms form a lower bound; unavailable mass/heat prevents a complete total.
 * Motive extras, power amps and carrying space are zero for these ProtoMechs.
 */
export function computeProtoWeightBreakdown(
  unit: ProtoMinimumWeightInput,
): ProtoWeightBreakdown {
  const core = {
    engine: computeProtoEngineWeight(unit.engineRating),
    structure: roundWeightToNearestKg(unit.weightPerUnit * 0.1),
    controls: unit.weightPerUnit > PROTO_MAX_STANDARD_TONNAGE ? 0.75 : 0.5,
    armor: computeProtoArmorWeight(getProtoArmorPoints(unit), unit.armorType),
  };
  if (core.engine === null || core.armor === null)
    return {
      core,
      mounts: [],
      mounted: createUnavailableProtoMountedTerms(),
      heatSinks: null,
      minimum: undefined,
      exact: null,
      total: null,
      missingEquipment: ['Unsupported armor or engine mass'],
    };
  let exact = core.engine + core.structure + core.controls + core.armor;
  const mounts: ProtoWeightBreakdown['mounts'] = [];
  const heatLoad: IHeatLoadMount<ProtoMechLocation>[] = [];
  const missingEquipment: string[] = [];
  unit.equipment.forEach((mount, order) => {
    if (mount.location === ProtoMechLocation.MAIN_GUN && !unit.hasMainGun)
      return;
    const { lookupName, entry, ammo, weight, category } = resolveProtoMount(
      mount.equipmentId,
      unit.weightPerUnit,
      mount.name,
    );
    const weapon =
      !ammo && entry !== undefined && isFireWeaponCategory(entry.category);
    mounts.push({
      equipmentId: mount.equipmentId,
      weight: weight ?? null,
      category,
    });
    if (weight === undefined) missingEquipment.push(mount.equipmentId);
    else exact += weight;
    heatLoad.push({
      id: entry?.id ?? lookupName,
      location: mount.location,
      order,
      laser: isInsulatorLinkableLaser(entry),
      linked: false,
      insulated: false,
      capacitor: false,
      heat:
        weapon && entry
          ? getCatalogHeatNeutralWeaponHeat(entry)
          : weight === undefined
            ? null
            : 0,
      miscHeatExcluded: !!ammo || weapon || weight === undefined,
    });
  });
  // Share the native heat predicate, links and miscellaneous heat owner.
  const heat = sumVehicleHeatLoad(heatLoad, {
    engineType: EngineType.STANDARD,
    year: unit.metadata?.year,
  });
  const heatSinks = heat === null ? null : heat * 0.25;
  if (heatSinks === null) {
    if (!missingEquipment.length)
      missingEquipment.push('Unsupported heat requirement');
  } else exact += heatSinks;
  const minimum = roundWeightToNearestKg(exact);
  return {
    core,
    mounts,
    mounted: accumulateProtoMountedTerms(mounts),
    heatSinks,
    minimum,
    exact: missingEquipment.length ? null : exact,
    total: missingEquipment.length ? null : minimum,
    missingEquipment,
  };
}

export function computeProtoWeight(unit: ProtoMinimumWeightInput): {
  total: number | null;
  missingEquipment: string[];
} {
  const { total, missingEquipment } = computeProtoWeightBreakdown(unit);
  return { total, missingEquipment };
}
