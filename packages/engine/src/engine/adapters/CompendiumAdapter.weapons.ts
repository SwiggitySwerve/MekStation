import type { IWeapon } from '@/simulation/ai/types';
import type { IAmmoSlotState } from '@/types/gameplay';
import type { VehicleArmorLocation } from '@/types/gameplay';
import type { IAmmoConstructionData } from '@/types/gameplay/AmmoTypes';

import {
  artemisLinksInEquipment,
  withArtemisGuidance,
} from '@/simulation/runner/UnitHydrationArtemis';
import { isDefensivePodCriticalSlot } from '@/simulation/runner/UnitHydrationCriticalSlotSupport';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { FiringArc } from '@/types/gameplay/HexGridInterfaces';
import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { normalizeArcLocation } from '@/utils/construction/aerospace/aerospaceBVArcs';
import { isAerospaceUnitType } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { resolveAerospaceContractArc } from '@/utils/construction/contractBVUnitAdapter';
import { isOneShotMissileBVWeapon } from '@/utils/construction/equipmentBV/weaponHeat';
import { PHYSICAL_WEAPON_IDS } from '@/utils/construction/equipmentBVCatalogData';
import { explosionDamagePerRound } from '@/utils/gameplay/ammoTracking/roundDamage';
import { mountAmmoWeaponType } from '@/utils/gameplay/ammoTracking/state';
import { isEnergyWeapon } from '@/utils/gameplay/ammoTracking/weapons';
import { linkMachineGunArrays } from '@/utils/gameplay/machineGunArrays';
import {
  torpedoLauncherId,
  torpedoMount,
  torpedoWeaponName,
} from '@/utils/gameplay/underwaterAttacks';
import { getVehicleWeaponArcs } from '@/utils/gameplay/vehicleFiringArc';
import { logger } from '@/utils/logger';

import type { IVehiclePod, IWeaponData } from '../types';

import {
  normalizedKey,
  recordField,
  stringField,
} from './CompendiumAdapter.fields';
import {
  canonicalizeWeaponId,
  getWeaponData,
} from './CompendiumAdapter.weaponData';

/** `issrm4os` or `lrm-5-i-os-registry`: how a vehicle lists a launcher with
 * a single salvo. */
const COMPACT_ONE_SHOT = /\d-?i?-?os(?:-registry)?$/i;

export type AdaptableEquipmentItem = Readonly<Record<string, unknown>> & {
  readonly id?: string;
  readonly equipmentId?: string;
  readonly name?: string;
  readonly location?: string;
};

export function ammoConstructionFromState(
  ammoState: Record<string, IAmmoSlotState>,
  weapons: readonly IWeapon[],
): IAmmoConstructionData[] {
  return Object.values(ammoState).map((bin) => ({
    binId: bin.binId,
    weaponType: bin.weaponType,
    location: bin.location,
    maxRounds: bin.maxRounds,
    damagePerRound:
      explosionDamagePerRound(bin, weapons) ??
      getWeaponData(bin.weaponType)?.damage ??
      1,
    isExplosive: bin.isExplosive,
    ...(bin.weaponId !== undefined ? { weaponId: bin.weaponId } : {}),
    ...(bin.munition ? { munition: bin.munition } : {}),
  }));
}

/** Even the number of skipped mounts can identify a concealed design. */
export function warnAboutEquipment(secret: boolean, message: string): void {
  if (!secret) logger.warn(message);
}

export function extractWeapons(
  equipment: readonly AdaptableEquipmentItem[],
  unitId: string,
  unitData: Record<string, unknown>,
  {
    technologyOf = (data) => data,
    secret = false,
  }: {
    readonly technologyOf?: (
      data: IWeaponData,
      location: string | undefined,
    ) => IWeaponData;
    readonly secret?: boolean;
  } = {},
): readonly IWeapon[] {
  const weapons: IWeapon[] = [];
  const idCounts = new Map<string, number>();

  for (const item of equipment) {
    const sourceWeaponId = equipmentWeaponId(item);
    if (!sourceWeaponId) {
      warnAboutEquipment(
        secret,
        `[CompendiumAdapter] Equipment mount on unit "${unitId}" has no ` +
          'weapon id/equipmentId/name field - skipping.',
      );
      continue;
    }

    // Custom/saved units list ammo bins and heat sinks in the same equipment
    // array as weapons; they are not weapons, so skip them without warning.
    // Some ammunition has its weapon's id (`rotaryac2`): a save marks it.
    if (
      item.isAmmo === true ||
      isNonWeaponMount(sourceWeaponId) ||
      podName(sourceWeaponId)
    )
      continue;
    const canonicalId = canonicalizeWeaponId(sourceWeaponId);
    const launcherId = torpedoLauncherId(sourceWeaponId);
    const catalogData = getWeaponData(launcherId);
    if (!catalogData) {
      warnAboutEquipment(
        secret,
        `[CompendiumAdapter] Weapon id "${sourceWeaponId}" on unit "${unitId}" ` +
          `(canonical: "${canonicalId}") has no official weapon catalog entry - ` +
          `skipping. Add it to the official catalog or WEAPON_ID_ALIASES.`,
      );
      continue;
    }

    const count = (idCounts.get(canonicalId) ?? 0) + 1;
    idCounts.set(canonicalId, count);

    const location = stringField(
      item,
      'location',
      'mountLocation',
      'locationKey',
    );
    const data = technologyOf(catalogData, location);
    const torpedo = torpedoMount(launcherId);
    weapons.push({
      ...data,
      id: `${unitId}-${canonicalId}-${count}`,
      mountId: canonicalId,
      ammoWeaponType: data.id,
      ...torpedo,
      ...(torpedo && { name: torpedoWeaponName(data.name) }),
      ...mountAmmoWeaponType(sourceWeaponId),
      ...((isOneShotMissileBVWeapon(sourceWeaponId) ||
        COMPACT_ONE_SHOT.test(sourceWeaponId)) &&
        !isEnergyWeapon(data.name) && { isOneShot: true }),
      location,
      ...weaponMountArcsFromEquipment(item, unitData),
    });
  }

  // A 'Mech's fire control systems and machine gun arrays are read from its
  // critical slots (mountMekWeapons).
  return isAerospaceUnitType({ unitType: stringField(unitData, 'unitType') }) ||
    isVehicleLikeUnitData(unitData)
    ? linkMachineGunArrays(
        withArtemisGuidance(
          weapons,
          artemisLinksInEquipment(equipment, weapons),
        ),
      )
    : weapons;
}

const podName = (equipmentId: string): IVehiclePod['name'] | undefined => {
  const key = normalizedKey(equipmentId);
  if (isDefensivePodCriticalSlot(key, 'b')) return 'B-Pod';
  return isDefensivePodCriticalSlot(key, 'm') ? 'M-Pod' : undefined;
};

/** The B- and M-Pods of a vehicle, each at its location. */
export function vehiclePods(
  equipment: readonly AdaptableEquipmentItem[],
  unitId: string,
): readonly IVehiclePod[] {
  return equipment.flatMap((item, index) => {
    const name = podName(stringField(item, 'equipmentId', 'id') ?? '');
    const vehicleMountLocation = vehicleMountLocationFromEquipment(item);
    return name && vehicleMountLocation
      ? [
          {
            id: `${unitId}-${name.toLowerCase()}-${index + 1}`,
            name,
            heat: 0,
            destroyed: false,
            vehicleMountLocation,
          },
        ]
      : [];
  });
}

/**
 * The weapons as a battle unit carries them, without the two facts only the
 * adapter reads: which mount of the unit file each is, and its one-shot mark.
 */
export function battleWeapons(weapons: readonly IWeapon[]): readonly IWeapon[] {
  return weapons.map(({ mountId: _, isOneShot: __, ...weapon }) => weapon);
}

const NON_WEAPON_MOUNT_PATTERN = /(^|[-_\s])ammo($|[-_\s:])|heat[-_\s]?sink/i;

/** Nothing to shoot with: ammunition, heat sinks and melee weapons. */
function isNonWeaponMount(equipmentId: string): boolean {
  return (
    NON_WEAPON_MOUNT_PATTERN.test(equipmentId) ||
    PHYSICAL_WEAPON_IDS.has(equipmentId.toLowerCase())
  );
}

function equipmentWeaponId(item: AdaptableEquipmentItem): string | undefined {
  const candidates = [
    stringField(item, 'equipmentId'),
    stringField(item, 'weaponId'),
    stringField(item, 'id'),
    stringField(item, 'name'),
  ].filter((candidate): candidate is string => candidate !== undefined);
  return (
    candidates.find((candidate) => getWeaponData(candidate) !== undefined) ??
    candidates[0]
  );
}

/** The arc of an aircraft's mount, from where its unit file puts it. */
export function aerospaceMountArc(location: string | undefined): AerospaceArc {
  if (!location) throw new TypeError('Missing aerospace weapon location');
  const arc =
    normalizeArcLocation(location) ??
    normalizeArcLocation(resolveAerospaceContractArc(location));
  if (!arc) throw new TypeError(`Unknown aerospace weapon arc: ${location}`);
  return arc;
}

function weaponMountArcsFromEquipment(
  item: AdaptableEquipmentItem,
  unitData: Record<string, unknown>,
): Pick<
  IWeapon,
  | 'mountingArc'
  | 'mountingArcs'
  | 'vehicleMountLocation'
  | 'vehicleIsTurretMounted'
> {
  if (isAerospaceUnitType({ unitType: stringField(unitData, 'unitType') })) {
    const arc = aerospaceMountArc(
      stringField(item, 'location', 'mountLocation', 'locationKey'),
    );
    // Wing guns fire ahead, or behind when mounted so (Aero.java:1244-1257);
    // which half of that arc a wing covers is in weaponMountFiringArc.ts. A
    // spheroid's guns turn all the way round, its side guns on their own side;
    // what height allows is in spheroidGuns.ts (SmallCraft.java:741-748).
    const wing = equipmentBooleanField(item, 'isRearMounted')
      ? [FiringArc.Rear]
      : [FiringArc.Front];
    const spheroid = /spheroid/i.test(
      stringField(unitData, 'motionType') ?? '',
    );
    const allRound = Object.values(FiringArc);
    const mapping: Record<AerospaceArc, readonly FiringArc[]> = {
      [AerospaceArc.NOSE]: spheroid ? allRound : [FiringArc.Front],
      [AerospaceArc.AFT]: spheroid ? allRound : [FiringArc.Rear],
      [AerospaceArc.LEFT_WING]: wing,
      [AerospaceArc.LEFT_SIDE]: spheroid ? allRound : wing,
      [AerospaceArc.RIGHT_WING]: wing,
      [AerospaceArc.RIGHT_SIDE]: spheroid ? allRound : wing,
      [AerospaceArc.FUSELAGE]: allRound,
    };
    const mountingArcs = mapping[arc];
    return {
      ...(mountingArcs.length === 1 ? { mountingArc: mountingArcs[0] } : {}),
      mountingArcs,
    };
  }
  if (!isVehicleLikeUnitData(unitData))
    return equipmentBooleanField(item, 'isRearMounted')
      ? { mountingArc: FiringArc.Rear, mountingArcs: [FiringArc.Rear] }
      : {};

  const mountLocation = vehicleMountLocationFromEquipment(item);
  if (!mountLocation) return {};
  const isTurretMounted =
    equipmentBooleanField(item, 'isTurretMounted') ||
    locationHas(item, 'turret', 'chin');
  const isSponsonMounted =
    equipmentBooleanField(item, 'isSponsonMounted') ||
    locationHas(item, 'sponson');

  const arcs = getVehicleWeaponArcs({
    mountLocation,
    isTurretMounted,
    isSponsonMounted,
    turretType: primaryTurretTypeFromUnitData(unitData),
    turretLocked: false,
    isSecondary: locationHas(item, 'turret2', 'turret 2', 'secondary turret'),
    secondaryTurretType: secondaryTurretTypeFromUnitData(unitData),
    secondaryTurretLocked: false,
  });

  const vehicleMountMetadata = {
    vehicleMountLocation: mountLocation,
    vehicleIsTurretMounted: isTurretMounted,
  };
  if (arcs.length === 0) {
    return { ...vehicleMountMetadata, mountingArcs: [] };
  }
  if (arcs.length === 1) {
    return {
      ...vehicleMountMetadata,
      mountingArc: arcs[0],
      mountingArcs: arcs,
    };
  }
  return { ...vehicleMountMetadata, mountingArcs: arcs };
}

const VEHICLE_LIKE_UNIT_TYPES = new Set([
  'vehicle',
  'tank',
  'supportvehicle',
  'supporttank',
  'supportvtol',
  'vtol',
  'naval',
]);

function isVehicleLikeUnitData(unitData: Record<string, unknown>): boolean {
  return VEHICLE_LIKE_UNIT_TYPES.has(
    normalizedKey(stringField(unitData, 'unitType', 'type')),
  );
}

const SIX_SIDE_CORNERS = [
  SuperHeavyVehicleLocation.FRONT_RIGHT,
  SuperHeavyVehicleLocation.FRONT_LEFT,
  SuperHeavyVehicleLocation.REAR_RIGHT,
  SuperHeavyVehicleLocation.REAR_LEFT,
] as const;

function vehicleMountLocationFromEquipment(
  item: AdaptableEquipmentItem,
): VehicleArmorLocation | undefined {
  const normalized = normalizedKey(
    stringField(item, 'location', 'mountLocation', 'locationKey'),
  );
  if (!normalized) return undefined;

  if (normalized.includes('turret2') || normalized.includes('turretsecond')) {
    return VehicleLocation.TURRET_2;
  }
  if (normalized.includes('turret') || normalized.includes('chin')) {
    return VehicleLocation.TURRET;
  }
  const corner = SIX_SIDE_CORNERS.find((location) =>
    normalized.includes(normalizedKey(location)),
  );
  if (corner) return corner;
  if (normalized.includes('front')) return VehicleLocation.FRONT;
  if (normalized.includes('left')) return VehicleLocation.LEFT;
  if (normalized.includes('right')) return VehicleLocation.RIGHT;
  if (normalized.includes('rear')) return VehicleLocation.REAR;
  if (normalized.includes('rotor')) return VTOLLocation.ROTOR;
  if (normalized.includes('body')) return VehicleLocation.BODY;
  return undefined;
}

function locationHas(
  item: AdaptableEquipmentItem,
  ...needles: readonly string[]
): boolean {
  const normalized = normalizedKey(
    stringField(item, 'location', 'mountLocation', 'locationKey'),
  );
  return needles.some((needle) => normalized.includes(normalizedKey(needle)));
}

function equipmentBooleanField(
  item: AdaptableEquipmentItem,
  ...fieldNames: readonly string[]
): boolean {
  return fieldNames.some((fieldName) => item[fieldName] === true);
}

function primaryTurretTypeFromUnitData(
  unitData: Record<string, unknown>,
): TurretType | undefined {
  return (
    turretTypeFromRecord(recordField(unitData.turret)) ??
    turretTypeFromRecord(recordField(unitData.chinTurret)) ??
    defaultTurretTypeForUnitData(unitData)
  );
}

function secondaryTurretTypeFromUnitData(
  unitData: Record<string, unknown>,
): TurretType | undefined {
  return turretTypeFromRecord(recordField(unitData.secondaryTurret));
}

function turretTypeFromRecord(
  record: Record<string, unknown> | undefined,
): TurretType | undefined {
  switch (normalizedKey(stringField(record, 'type', 'turretType'))) {
    case 'single':
      return TurretType.SINGLE;
    case 'dual':
      return TurretType.DUAL;
    case 'chin':
      return TurretType.CHIN;
    case 'sponsonleft':
      return TurretType.SPONSON_LEFT;
    case 'sponsonright':
      return TurretType.SPONSON_RIGHT;
    case 'none':
      return TurretType.NONE;
    default:
      return undefined;
  }
}

function defaultTurretTypeForUnitData(
  unitData: Record<string, unknown>,
): TurretType | undefined {
  return normalizedKey(stringField(unitData, 'unitType', 'type')).includes(
    'vtol',
  )
    ? TurretType.CHIN
    : TurretType.SINGLE;
}
