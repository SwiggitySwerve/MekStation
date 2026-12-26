import { parseMountSourceSize } from '@/utils/equipment/equipmentSize';
/**
 * Minimum crew, gunners and officers of small craft, DropShips, JumpShips,
 * WarShips and Space Stations, read from the source blocks (MegaMek 48fcb2f64).
 * Vehicle crew has its own owner in `../vehicle/crew.ts`.
 */
import { itemAt } from '@/utils/indexed';

import { isNativeMegaMekWeaponMount } from '../catalogWeight';
import { getCapitalEquipmentBVFacts } from '../equipmentBV/catalogLoader';
import { getEquipmentEntry } from '../equipmentBVResolver';
import {
  advanced,
  large,
  mountToken,
  sourceMountLines,
  type Source,
} from './sourceWeight';

// Smaller craft keep no minimum crew (TestSmallCraft.java:69,340-342).
const MINIMUM_CREW_THRESHOLD_TONS = 25;

/** Crew for one mount beyond the class base (TestEntity.java:456-482). */
function equipmentCrew(id: string, token: string): number {
  const size = () => Math.trunc(parseMountSourceSize(token)) || 0;
  switch (id) {
    case 'mobilefieldbase':
      return 5;
    case 'mash-equipment':
      return 5 * size();
    case 'fieldkitchen':
      return 3;
    case 'communications-equipment':
      return size();
    case 'mobilehpg':
      return 10;
    case 'groundmobilehpg':
      return 1;
    case 'smallnavalcommscannersuite':
      return 6;
    case 'largenavalcommscannersuite':
      return 12;
    default:
      return 0;
  }
}

/**
 * The crew the equipment blocks ask for. A gunner is needed for each capital or
 * screen weapon, ten for each mass driver, and one for every six other weapons;
 * weapons of range 1 or less need none and a drone needs no gunners at all
 * (Compute.java:7517-7519,7547-7566). A `(B)` line is a weapon of its bay, not
 * an extra one.
 */
function equipmentNeeds(tokens: readonly string[]): {
  gunners: number;
  extraCrew: number;
  drone: boolean;
} {
  let capital = 0;
  let standard = 0;
  let extraCrew = 0;
  let drone = false;
  for (const token of tokens) {
    const entry = getEquipmentEntry(itemAt(token.split(':'), 0));
    if (!entry) continue;
    if (entry.id === 'droneoperatingsystem') drone = true;
    if (!isNativeMegaMekWeaponMount(entry)) {
      extraCrew += equipmentCrew(entry.id, token);
      continue;
    }
    if (entry.ranges && entry.ranges.long <= 1) continue;
    const facts = getCapitalEquipmentBVFacts(entry.id);
    if (entry.id.startsWith('mass-driver-')) capital += 10;
    else if (facts?.isCapital || facts?.isSubCapital || facts?.isScreen)
      capital += 1;
    else standard += 1;
  }
  return {
    gunners: drone ? 0 : capital + Math.ceil(standard / 6),
    extraCrew,
    drone,
  };
}

/** Pilots of a small craft (Compute.java:7822-7824). */
export const SMALL_CRAFT_PILOTS = 3;

/**
 * The gunners and further crew the mounts of a small craft design ask for, from
 * their ids; null for a drone, which seats nobody (Compute.java:7751-7754).
 */
export function smallCraftMountCrew(
  mountIds: readonly string[],
): { readonly gunners: number; readonly crew: number } | null {
  const { gunners, extraCrew, drone } = equipmentNeeds(
    mountIds.map(mountToken),
  );
  return drone ? null : { gunners, crew: extraCrew };
}

/**
 * The crew and officer shortfalls MegaMek reports, in its order. `bayPersonnel`
 * is the people the transport bays bring, who do not count as crew.
 * TestSmallCraft.java:311-332,775-794; TestAdvancedAerospace.java:322-348,868-882.
 */
export function aerospaceCrewErrors(s: Source, bayPersonnel: number): string[] {
  const vessel = advanced(s);
  if (!vessel && !(large(s) && s.tonnage > MINIMUM_CREW_THRESHOLD_TONS))
    return [];
  const { gunners, extraCrew } = equipmentNeeds(
    sourceMountLines(s).map(({ token }) => token),
  );
  let base: number;
  if (vessel) {
    base = /^(warship|space\s?station)$/i.test(s.unitType)
      ? 45 + Math.ceil(s.tonnage / 5000)
      : 6 + Math.ceil(s.tonnage / 20000);
  } else {
    base = SMALL_CRAFT_PILOTS;
    if (/^dropship$/i.test(s.unitType)) {
      // A craft without a design type is military (Aero.java:439).
      base += Math.ceil(s.tonnage / 5000) + ((s.designType ?? 1) === 1 ? 1 : 0);
    }
  }
  const required = base + extraCrew + gunners;
  const crew = (s.crew ?? 0) - bayPersonnel;
  const officers = Math.ceil(vessel ? crew / 6 : required / 5);
  const errors: string[] = [];
  if (crew < required)
    errors.push(`Requires ${required} crew and only has ${crew}`);
  if ((s.officers ?? 0) < officers)
    errors.push(`Requires at least ${officers} officers`);
  return errors;
}
