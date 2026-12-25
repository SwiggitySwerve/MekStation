/**
 * The mounted items of a design that maintenance checks one by one. MekHQ
 * e7adc2c6f Unit.java:4743-4770 makes a part of every mounted item that can be
 * hit, and AmmoBin.java:902 gives ammunition no check. A critical layout lists
 * slots, so the slots of one item are joined here.
 *
 * Engine, gyro, sensor, life support and cockpit slots are listed one by one:
 * each system is one part (`WHOLE_SYSTEMS`). A broken cockpit keeps the 'Mech
 * home until repaired (`whyUnitStaysHome`). MekHQ makes no shoulder or hip
 * part (Unit.java:5048-5170), so those two actuators are not listed.
 *
 * A combat vehicle has no critical slots. Its weapons are listed by location
 * and id, as a battle names them; its other equipment has no identity a battle
 * can place, so no check breaks it. Its sensors, engine and stabilizers are
 * added from the record (`vehicleSystemsLeft`). No check breaks its motive
 * system: MekHQ's part changes nothing when damaged (MotiveSystem.java:185-188).
 */
import type { IAdaptedUnit } from '@/engine/types';
import type {
  IUnitCombatState,
  IUnitMountedPart,
} from '@/types/campaign/UnitCombatState';
import type { ICriticalSlotEntry } from '@/utils/gameplay/criticalHitResolution';

import { isUnhittableEquipmentName } from '@/services/printing/recordsheet/equipmentUtils';
import {
  getHeatSinkDefinition,
  HeatSinkType,
} from '@/types/construction/HeatSinkType';
import { VehicleLocation } from '@/types/construction/UnitLocation';

/**
 * The systems a 'Mech has one of, wherever their slots are: MekHQ makes one
 * part of each (Unit.java:4950-5047).
 */
export const WHOLE_SYSTEMS = [
  'engine',
  'gyro',
  'sensor',
  'life_support',
  'cockpit',
] as const satisfies readonly IUnitMountedPart['componentType'][];

const CHECKED: readonly string[] = [
  'weapon',
  'equipment',
  'heat_sink',
  'jump_jet',
  'actuator',
  ...WHOLE_SYSTEMS,
] satisfies readonly IUnitMountedPart['componentType'][];

/** CASE and endo-composite (MegaMek MiscType.java:4717, 9874). */
const ALSO_UNHITTABLE = /^(?:IS|CL|Clan)? ?CASE|Endo-Composite/i;

/** The most slots of one name that are still one item. */
function slotsPerItem({
  componentType,
  componentName,
}: ICriticalSlotEntry): number {
  if (componentType === 'jump_jet')
    return componentName.includes('Improved') ? 2 : 1;
  if (componentType === 'weapon' || componentType === 'equipment')
    return Number.POSITIVE_INFINITY;
  // A system or actuator slot stands for itself.
  if (componentType !== 'heat_sink') return 1;
  const type = componentName.includes('Laser')
    ? HeatSinkType.LASER
    : !componentName.includes('Double')
      ? HeatSinkType.SINGLE
      : /^(?:CL|Clan)/.test(componentName)
        ? HeatSinkType.DOUBLE_CLAN
        : HeatSinkType.DOUBLE_IS;
  return getHeatSinkDefinition(type)?.criticalSlots ?? 1;
}

/** The weapons a battle mounts on a vehicle location and can destroy. */
function vehicleWeaponsOf(
  weapons: IAdaptedUnit['weapons'],
): readonly IUnitMountedPart[] {
  return weapons.flatMap(
    ({ id, name, vehicleMountLocation: location }, slotIndex) =>
      location === undefined
        ? []
        : [
            {
              location,
              slotIndex,
              slotCount: 1,
              componentType: 'weapon' as const,
              componentName: name,
              weaponId: id,
            },
          ],
  );
}

/** What a check can break: a mounted item, or a vehicle's stabilizer. */
export type ICheckedPart = Omit<IUnitMountedPart, 'componentType'> & {
  readonly componentType: IUnitMountedPart['componentType'] | 'stabilizer';
};

/**
 * The hits a combat vehicle's systems can still take, named as its critical
 * hits are: four on the sensors (VeeSensor.java:102-106), one on the engine
 * (EnginePart.java:294-299) and one on each location's stabilizer
 * (Unit.java:4737-4741). A sensor or engine hit is filed at the front.
 */
export function vehicleSystemsLeft(
  locations: readonly string[],
  { destroyedComponents }: IUnitCombatState,
): readonly ICheckedPart[] {
  const slotsLeft = (
    componentType: 'sensor' | 'engine',
    componentName: string,
    slots: number,
  ): readonly ICheckedPart[] => {
    const taken = destroyedComponents
      .filter((component) => component.componentType === componentType)
      .reduce((total, { hits }) => total + (hits?.length ?? 1), 0);
    return Array.from({ length: Math.max(0, slots - taken) }, (_, index) => ({
      location: VehicleLocation.FRONT,
      slotIndex: taken + index,
      slotCount: 1,
      componentType,
      componentName,
    }));
  };
  return [
    ...slotsLeft('sensor', 'Sensor', 4),
    ...slotsLeft('engine', 'Engine', 1),
    ...locations
      .filter((location) => location !== VehicleLocation.BODY)
      .map((location) => ({
        location,
        slotIndex: 0,
        slotCount: 1,
        componentType: 'stabilizer' as const,
        componentName: 'Stabilizer',
      })),
  ];
}

/**
 * The further locations of the weapons a part list names by their first one.
 * The list is saved and this is not: each load, and each settlement on the
 * server, reads the design again and keeps it here, in memory only.
 */
const splitWeapons = new Map<string, ReadonlyMap<string, readonly string[]>>();

/** One key for a list as built and as read back from a save. */
const weaponsKey = (parts: readonly IUnitMountedPart[]): string =>
  parts
    .flatMap(({ weaponId, location }) =>
      weaponId === undefined ? [] : [`${weaponId}@${location}`],
    )
    .join();

/** The parts of this list with a slot in one of these locations. */
export function partsMountedIn(
  parts: readonly IUnitMountedPart[],
  places: readonly string[],
): readonly IUnitMountedPart[] {
  const split = splitWeapons.get(weaponsKey(parts));
  return parts.filter(({ location, weaponId }) =>
    [location, ...(split?.get(weaponId ?? '') ?? [])].some((place) =>
      places.includes(place),
    ),
  );
}

export function mountedPartsOf({
  criticalSlotManifest: manifest,
  vehicleInit,
  weapons: mounted,
}: Pick<
  IAdaptedUnit,
  'criticalSlotManifest' | 'vehicleInit' | 'weapons'
>): readonly IUnitMountedPart[] {
  if (vehicleInit) return vehicleWeaponsOf(mounted);
  const parts: IUnitMountedPart[] = [];
  const weapons = new Map<string, string>();
  const split = new Map<string, readonly string[]>();
  for (const [location, slots] of Object.entries(manifest ?? {})) {
    let open: (IUnitMountedPart & { slotCount: number }) | undefined;
    for (const slot of [...slots].sort((a, b) => a.slotIndex - b.slotIndex)) {
      const { slotIndex, componentName, weaponId } = slot;
      if (
        !CHECKED.includes(slot.componentType) ||
        isUnhittableEquipmentName(componentName) ||
        (slot.componentType === 'actuator' &&
          /shoulder|hip/i.test(componentName)) ||
        ALSO_UNHITTABLE.test(componentName)
      )
        continue;
      // A weapon's id names it, wherever its slots are.
      if (weaponId !== undefined) {
        const first = weapons.get(weaponId);
        if (first !== undefined) {
          const others = split.get(weaponId) ?? [];
          if (first !== location && !others.includes(location))
            split.set(weaponId, [...others, location]);
          continue;
        }
        weapons.set(weaponId, location);
      } else if (
        open?.location === location &&
        open.componentName === componentName &&
        open.slotIndex + open.slotCount === slotIndex &&
        open.slotCount < slotsPerItem(slot)
      ) {
        open.slotCount += 1;
        continue;
      }
      open = {
        location,
        slotIndex,
        slotCount: 1,
        componentType: slot.componentType as IUnitMountedPart['componentType'],
        componentName,
        ...(weaponId !== undefined && { weaponId }),
        ...(slot.linkedCriticalWeaponId !== undefined && {
          linkedCriticalWeaponId: slot.linkedCriticalWeaponId,
        }),
        ...(slot.linkedCriticalWeaponName !== undefined && {
          linkedCriticalWeaponName: slot.linkedCriticalWeaponName,
        }),
      };
      parts.push(open);
    }
  }
  if (split.size > 0) splitWeapons.set(weaponsKey(parts), split);
  return parts;
}
