import { decodeBlkVehicleEngine } from '@/services/conversion/blkEngineIdentity';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  type ISupportVehicle,
  type IVehicleMountedEquipment,
  TurretType,
} from '@/types/unit/VehicleInterfaces';
import {
  getEquipmentEntry,
  type EquipmentCatalogEntry,
} from '@/utils/construction/equipmentBV';
import { isAmmunitionEquipmentId } from '@/utils/construction/equipmentBV/catalogLoader';
import { getAmmunitionWeightEntry } from '@/utils/construction/equipmentBV/resolution';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { itemAt } from '@/utils/indexed';
import { isValidWeight } from '@/utils/physical/weightUtils';

import {
  isExcludedTestEntityMiscEquip,
  isNativeMegaMekMiscAmmoId,
  isNativeMegaMekWeaponMount,
} from '../catalogWeight';
import { isSmallSupportVehicle } from './engine';
import { getVehicleHeatNeutralWeaponHeat } from './mountedWeight';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
  requiresPowerAmplifiers,
} from './powerAmplifier';
import {
  smallSupportClipWeight,
  infantryLightMGEquipmentId,
} from './smallSupportWeapons';
import {
  applyVehicleMountMechanismWeights,
  computeTurretWeight,
  isSponsonMechanismPayload,
  isVehicleMechanismMountId,
  turretRoundsToKilogram,
} from './turret';
import {
  applyVehicleDumperWeights,
  isFireControlBasisWeapon,
  isVehicleDumperId,
  resolveVehicleVariableMass,
} from './variableEquipmentMass';
import {
  isInsulatorLinkableLaser,
  sumVehicleHeatLoad,
} from './vehicleHeatLoad';

/**
 * Pinned mass for a raw BLK mount token that a service-layer owner can identify
 * as a Java-derived registry entry, or undefined. Injected so this rule stays
 * pure: the BV catalog matches some raw tokens by name to legacy stubs whose
 * mass is not pinned (`LRT 10` -> `lrtorpedo10`, 2.5 t against Java 5 t).
 */
export type SupportRegistryMass = (
  equipmentId: string,
  name?: string,
) => number | undefined;

/** Adapt the BV catalog category to the shared heat-neutral weapon contract. */
export function getCatalogHeatNeutralWeaponHeat(
  item: EquipmentCatalogEntry,
): number | null {
  return getVehicleHeatNeutralWeaponHeat({
    ...item,
    category:
      item.category === 'Energy'
        ? EquipmentCategory.ENERGY_WEAPON
        : EquipmentCategory.BALLISTIC_WEAPON,
  });
}

/** Structural mount subset needed by TestSupportVehicle payload accounting. */
export type SupportPayloadMountInput = Pick<
  IVehicleMountedEquipment,
  'equipmentId' | 'name' | 'isPintleTurretMounted' | 'isSponsonMounted'
> & {
  readonly location: string;
};

/** Structural unit subset shared by ground SupportVehicle and FixedWingSupport. */
export type SupportPayloadUnitInput = Pick<
  ISupportVehicle,
  | 'tonnage'
  | 'engineType'
  | 'baseChassisFireConWeight'
  | 'baseChassisSponsonPintleWeight'
> & {
  readonly equipment: readonly SupportPayloadMountInput[];
  readonly metadata: { readonly year?: number };
};

/** TestEntity.java:631-667,716-769: sum catalog mount weights by kind.
 * A non-ammunition mount uses the injected registry mass when it has one,
 * otherwise its BV catalog entry's.
 */
export function computeSupportPayloadWeights(
  unit: SupportPayloadUnitInput,
  engineWeight: number,
  registryMassOf?: SupportRegistryMass,
): {
  weapons: number;
  ammo: number;
  miscEquipment: number;
  heatSinks: number;
  powerAmplifiers: number;
  misc: number;
  unresolved: string[];
} {
  const unresolved: string[] = [];
  const small = isSmallSupportVehicle(unit.tonnage);
  let clips = 0;
  const mounts = unit.equipment.map((mount) => {
    const ammoToken = isAmmunitionEquipmentId(mount.equipmentId);
    const lookupId =
      small && !ammoToken
        ? infantryLightMGEquipmentId(mount.equipmentId)
        : mount.equipmentId;
    const catalogItem = ammoToken
      ? getAmmunitionWeightEntry(mount.equipmentId)
      : (getEquipmentEntry(lookupId) ??
        getEquipmentEntry(mount.equipmentId.replace(/[ /]+/g, '-')));
    const ammo =
      ammoToken ||
      (catalogItem !== undefined && isNativeMegaMekMiscAmmoId(catalogItem.id));
    // Ammunition keeps its own path; only a launcher can be a name stub.
    const registryMass =
      ammo || !catalogItem ? undefined : registryMassOf?.(lookupId, mount.name);
    const item =
      catalogItem && registryMass !== undefined
        ? { ...catalogItem, weight: registryMass }
        : catalogItem;
    // A weapon the pinned registry allows neither on a support vehicle nor as an
    // infantry weapon (for example a battle-armor gun reached by a shared native
    // name) is a misidentified mount, not a mass: report it, never charge it.
    const misidentified =
      item !== undefined &&
      !ammo &&
      isFireWeaponCategory(item.category) &&
      item.allowedUnitTypes !== undefined &&
      !item.allowedUnitTypes.includes('Support Vehicle') &&
      !item.allowedUnitTypes.includes('Infantry');
    if (!item || item.weight === undefined || misidentified) {
      unresolved.push(
        misidentified
          ? `${mount.equipmentId} (not a support-vehicle weapon)`
          : mount.equipmentId,
      );
      return {
        ...mount,
        id: mount.equipmentId,
        ammo,
        weapon: false,
        basis: false,
        weight: 0,
        heat: 0,
        energy: false,
        laser: false,
        miscHeatExcluded: true,
        excludedMisc: false,
        known: false,
      };
    }
    // TestEntity.java:716-724,753-769: an artillery ammo category is not a weapon,
    // while TAGWeapon / C3MasterWeapon subclasses extend WeaponType.
    const weapon = !ammo && isNativeMegaMekWeaponMount(item);
    if (small && weapon) {
      const weight = smallSupportClipWeight(
        item.id,
        mount.equipmentId,
        unit.tonnage,
      );
      if (weight === undefined)
        unresolved.push(`${mount.equipmentId} (clip ammunition mass)`);
      else clips += weight;
    }
    const energy =
      weapon &&
      isPowerAmplifierEnergyWeapon({
        id: item.id,
        name: item.name,
        category:
          item.category === 'Energy'
            ? EquipmentCategory.ENERGY_WEAPON
            : EquipmentCategory.MISC_EQUIPMENT,
        special: item.special,
      });
    // The sponson and pintle mechanisms and the dumpers are weighed from their
    // neighbours after every mount is known (see the passes below), not from a
    // catalog value.
    const deferred =
      isVehicleMechanismMountId(item.id) || isVehicleDumperId(item.id);
    const resolvedWeight = deferred
      ? 0
      : resolveVehicleVariableMass(item, mount.equipmentId, {
          tonnage: unit.tonnage,
          engineWeight,
          isSupportVehicle: true,
        });
    const validWeight =
      resolvedWeight !== undefined && isValidWeight(resolvedWeight);
    if (!validWeight) unresolved.push(mount.equipmentId);
    const weight = validWeight ? resolvedWeight : 0;
    // TestEntity.java:938-982: heat-neutral weapon load; small SVs need no sinks.
    const heat = weapon ? (getCatalogHeatNeutralWeaponHeat(item) ?? 0) : 0;
    return {
      ...mount,
      ammo,
      weapon,
      // MiscType.java:714-722: what the fire controls are sized from.
      basis: weapon && isFireControlBasisWeapon(item),
      weight,
      heat,
      energy,
      id: item.id,
      laser: isInsulatorLinkableLaser(item),
      miscHeatExcluded: ammo || weapon,
      excludedMisc: isExcludedTestEntityMiscEquip(item),
      known: validWeight,
    };
  });
  // MiscType.java:563-603: the sponson and pintle mechanisms, one owner shared
  // with the editor. A mechanism whose weapons or payload have an unresolved
  // mass is itself unresolved, never charged as if that mass were zero.
  const mechanisms = mounts.map((m) => ({
    id: m.id,
    location: m.location,
    sourceId: m.equipmentId,
    weight: m.known ? m.weight : null,
    // An unidentified non-ammunition mount may be the very weapon the pintle
    // carries, so it must make the pintle unresolved, not weightless.
    weapon: m.weapon || (!m.known && !m.ammo),
    pintleMounted: m.isPintleTurretMounted === true,
    sponsonPayload: isSponsonMechanismPayload({
      isSponsonMounted: m.isSponsonMounted,
      isAmmunition: m.ammo,
      id: m.id,
    }),
  }));
  applyVehicleMountMechanismWeights(mechanisms, {
    baseChassisWeight: unit.baseChassisSponsonPintleWeight,
    kilograms: isSmallSupportVehicle(unit.tonnage),
  });
  applyVehicleDumperWeights(mechanisms, {
    tonnage: unit.tonnage,
    isSupportVehicle: true,
  });
  mounts.forEach((mount, index) => {
    if (!isVehicleMechanismMountId(mount.id) && !isVehicleDumperId(mount.id))
      return;
    const weight = itemAt(mechanisms, index).weight;
    if (weight === null) unresolved.push(mount.equipmentId);
    else mount.weight = weight;
  });
  const sum = (predicate: (mount: (typeof mounts)[number]) => boolean) =>
    mounts.filter(predicate).reduce((n, m) => n + m.weight, 0);
  const weapons = sum((m) => m.weapon),
    ammo = small ? clips : sum((m) => m.ammo);
  // At this pin hasFlag(EXCLUDE) requires ALL flags (EquipmentBitSet.java:81-91),
  // so individual fire controls remain in misc, despite the stale exclusion comment.
  for (const mount of mounts)
    if (
      mount.id === 'basic-fire-control' ||
      mount.id === 'advanced-fire-control'
    )
      mount.weight =
        resolveVehicleVariableMass(
          { id: mount.id, weight: mount.weight },
          mount.equipmentId,
          {
            tonnage: unit.tonnage,
            engineWeight,
            weaponWeight: sum((m) => m.basis),
            baseChassisFireConWeight: unit.baseChassisFireConWeight,
            isSupportVehicle: true,
          },
        ) ?? mount.weight;
  const miscEquipment = sum((m) => !m.ammo && !m.weapon && !m.excludedMisc);
  // TestSupportVehicle.java:917-931: no free sinks, none for a small vehicle.
  // The load is the one shared with the combat/editor path (insulators,
  // capacitors and miscellaneous heat included).
  const heatLoad = isSmallSupportVehicle(unit.tonnage)
    ? 0
    : sumVehicleHeatLoad(
        mounts.map((m, order) => ({
          id: 'id' in m ? (m.id ?? '') : '',
          location: m.location,
          order,
          laser: m.laser,
          linked: false,
          insulated: false,
          capacitor: false,
          heat: m.heat,
          miscHeatExcluded: m.miscHeatExcluded,
        })),
        {
          year: unit.metadata.year,
          engineType: decodeBlkVehicleEngine(unit.engineType, false),
        },
      );
  if (heatLoad === null) unresolved.push('heat sink load');
  const heatSinks = heatLoad ?? 0;
  const powerAmplifiers =
    isSmallSupportVehicle(unit.tonnage) ||
    !requiresPowerAmplifiers(decodeBlkVehicleEngine(unit.engineType, false))
      ? 0
      : computePowerAmplifierWeight(sum((m) => m.energy)); // TestSupportVehicle.java:871-901
  const turret = (location: string) => {
    const weight = sum((m) => !m.ammo && m.location === location);
    return computeTurretWeight(
      TurretType.SINGLE,
      weight,
      turretRoundsToKilogram(location, small),
    );
  };
  const misc = turret('Turret') + turret('Turret 2'); // TestTank.java:178-235; SV :837-854
  return {
    weapons,
    ammo,
    miscEquipment,
    heatSinks,
    powerAmplifiers,
    misc,
    unresolved,
  };
}
