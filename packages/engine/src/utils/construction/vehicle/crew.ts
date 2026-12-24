/**
 * Vehicle required crew: the one owner.
 *
 * Contract of MegaMek `Compute.getFullCrewSize` at pin 48fcb2f64
 * (megamek/src/megamek/common/compute/Compute.java:7751-7766), with its helpers
 * getSVBaseCrewNeeds (:7474-7507), getSupportVehicleGunnerNeeds (:7561-7609),
 * getAdditionalNonGunner and the crew-type helpers (:7647-7747), and
 * Tank.defaultCrewType (megamek/src/megamek/common/units/Tank.java:276-284).
 * Parity: crew-oracle.jsonl (a454ee6e), 1,444 vehicle sources joined by path + sha.
 *
 * Crew is derived, never configured: pinned Java validates no stated vehicle
 * headcount (STEP-4-ACCEPTANCE A). Mount classification and mass come from the
 * mounted-weight owner's per-mount figures; nothing is weighed twice here.
 */

import { VehicleOnlyEngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';
import { AMS_WEAPON_IDS } from '@/utils/equipment/equipmentConstants';

import { getSupportVehicleSizeClass } from './engine';
import { combatVehicleItemSlots } from './itemSlots';
import {
  computeVehicleMountedWeightFigures,
  type EquipmentResolver,
  type VehicleMountFigure,
  type VehicleMountedWeightState,
} from './mountedWeight';
import { getMountSourceSize } from './variableEquipmentMass';

export interface VehicleCrewState extends VehicleMountedWeightState {
  readonly tonnage: number;
  readonly motionType: GroundMotionType;
  readonly isTrailer?: boolean;
  /** Combat vehicle crew seats beyond the required crew (BLK `extra_seats`). */
  readonly extraCrewSeats?: number;
  /** Structural TechRating index, A = 0 to F = 5 (support gunners use E and F). */
  readonly structuralTechRating?: number;
}

export interface VehicleCrewFigures {
  /** Compute.getFullCrewSize; null while a mount it depends on is unresolved. */
  readonly requiredCrew: number | null;
  readonly hasDroneOs: boolean;
  /** Tank.defaultCrewType() == CrewType.NONE (Entity.isNotCrewedEntityType). */
  readonly isNotCrewed: boolean;
  readonly baseSupportCrew: number | null;
  readonly gunnerNeeds: number | null;
  readonly additionalNonGunner: number | null;
}

const NAVAL: ReadonlySet<GroundMotionType> = new Set([
  GroundMotionType.NAVAL,
  GroundMotionType.HYDROFOIL,
  GroundMotionType.SUBMARINE,
]);

const isMisc = (mount: VehicleMountFigure) =>
  !mount.weapon && !mount.isAmmunition;
const hasMisc = (mounts: readonly VehicleMountFigure[], id: string) =>
  mounts.some((mount) => isMisc(mount) && mount.id === id);

/**
 * Compute.getAdditionalNonGunner (:7647-7673) for vehicles: communications
 * (int tonnage each, :7682-7694), MASH doctors and medics (size and 4 x size,
 * :7696-7722), mobile field base combat tech and astechs (1 + 4 each,
 * :7724-7747) and field kitchens (3 each). Null when a mass it needs is unknown.
 * MASH size is Mounted.getSize(), 1 when the source names none (the same reader
 * the mass owner uses). Each extra crew seat of a combat vehicle is one more
 * (:7664-7666).
 */
function additionalNonGunner(
  mounts: readonly VehicleMountFigure[],
  extraCrewSeats: number,
): number | null {
  let crew = extraCrewSeats;
  for (const mount of mounts.filter(isMisc)) {
    if (mount.id.startsWith('communications-equipment')) {
      if (mount.weight === null) return null;
      crew += Math.trunc(mount.weight);
    } else if (mount.id.startsWith('mash-equipment')) {
      crew += 5 * Math.trunc(getMountSourceSize(mount.sourceId));
    } else if (/mobilefieldbase$/.test(mount.id)) {
      crew += 5;
    } else if (/fieldkitchen$/.test(mount.id)) {
      crew += 3;
    }
  }
  return crew;
}

/** Compute.getSupportVehicleGunnerNeeds (:7561-7609). */
function supportGunnerNeeds(
  mounts: readonly VehicleMountFigure[],
  weightClass: SupportVehicleSizeClass,
  structuralTechRating: number | undefined,
): number | null {
  const weapons = mounts.filter((mount) => mount.weapon);
  const advanced = hasMisc(mounts, 'advanced-fire-control');
  const basic = !advanced && hasMisc(mounts, 'basic-fire-control');
  if (weightClass === SupportVehicleSizeClass.SMALL) {
    if (!advanced && !basic) return weapons.length;
    const facings = new Set<string>();
    const pintles = new Set<string>();
    for (const mount of weapons)
      (mount.pintleMounted ? pintles : facings).add(mount.location);
    const gunners = facings.size + pintles.size;
    return advanced ? Math.max(0, gunners - 1) : gunners;
  }
  let tonnage = 0;
  for (const mount of weapons) {
    if (AMS_WEAPON_IDS.includes(mount.id)) continue;
    if (mount.weight === null) return null;
    tonnage += mount.weight;
  }
  if (advanced) {
    if (structuralTechRating === 5) return Math.ceil(tonnage / 6);
    if (structuralTechRating === 4) return Math.ceil(tonnage / 5);
    return Math.ceil(tonnage / 4);
  }
  return Math.ceil(tonnage / (basic ? 3 : 2));
}

/**
 * Entity.isTrailer: a combat Tank's own trailer flag (Tank.java); a support
 * vehicle is a trailer when it mounts the trailer chassis modification
 * (SupportTank.java:422-424, hasWorkingMisc(F_TRAILER_MODIFICATION)).
 */
function isTrailer(
  state: VehicleCrewState,
  mounts: readonly VehicleMountFigure[],
): boolean {
  if (state.unitType !== UnitType.SUPPORT_VEHICLE)
    return state.isTrailer === true;
  return mounts.some(
    (mount) =>
      isMisc(mount) &&
      (mount.id === 'sv-chassis-mod-trailer' ||
        /chassis-mod-\[?trailer\]?$/i.test(mount.sourceId)),
  );
}

/** Compute.getSVBaseCrewNeeds (:7474-7507); the drone case is handled by the caller. */
function supportBaseCrew(
  state: VehicleCrewState,
  weightClass: SupportVehicleSizeClass,
  trailer: boolean,
): number {
  if (trailer && state.engineType === VehicleOnlyEngineType.NONE) return 0;
  const naval = NAVAL.has(state.motionType);
  if (weightClass === SupportVehicleSizeClass.SMALL) return 1;
  if (weightClass === SupportVehicleSizeClass.MEDIUM) return naval ? 4 : 2;
  return 3 + (naval ? Math.ceil(state.tonnage / 5000) : 0);
}

export function computeVehicleCrewFigures(
  state: VehicleCrewState,
  resolve: EquipmentResolver,
): VehicleCrewFigures {
  const { mounts } = computeVehicleMountedWeightFigures(state, resolve);
  // An unresolved definition has unknown classification (weapon, crew misc or
  // drone OS), so the crew is unknown, never computed as if the mount were inert.
  if (mounts.some((mount) => mount.item === undefined && !mount.isAmmunition))
    return {
      requiredCrew: null,
      hasDroneOs: false,
      isNotCrewed: false,
      baseSupportCrew: null,
      gunnerNeeds: null,
      additionalNonGunner: null,
    };
  const hasDroneOs = mounts.some(
    (mount) => isMisc(mount) && mount.id === 'droneoperatingsystem',
  );
  if (hasDroneOs)
    return {
      requiredCrew: 0,
      hasDroneOs,
      isNotCrewed: false,
      baseSupportCrew: 0,
      gunnerNeeds: 0,
      additionalNonGunner: 0,
    };
  const additional = additionalNonGunner(mounts, state.extraCrewSeats ?? 0);
  const trailer = isTrailer(state, mounts);
  const isNotCrewed =
    trailer &&
    !mounts.some((mount) => mount.weapon) &&
    state.engineType === VehicleOnlyEngineType.NONE &&
    additional === 0;
  if (isNotCrewed)
    return {
      requiredCrew: 0,
      hasDroneOs,
      isNotCrewed,
      baseSupportCrew: 0,
      gunnerNeeds: 0,
      additionalNonGunner: 0,
    };
  if (state.unitType !== UnitType.SUPPORT_VEHICLE)
    return {
      requiredCrew:
        additional === null ? null : Math.ceil(state.tonnage / 15) + additional,
      hasDroneOs,
      isNotCrewed,
      baseSupportCrew: null,
      gunnerNeeds: null,
      additionalNonGunner: additional,
    };
  const weightClass = getSupportVehicleSizeClass(
    state.tonnage,
    state.motionType,
  );
  const base = supportBaseCrew(state, weightClass, trailer);
  const gunners = supportGunnerNeeds(
    mounts,
    weightClass,
    state.structuralTechRating,
  );
  const crew =
    gunners === null || additional === null
      ? null
      : base + gunners + additional;
  return {
    requiredCrew: crew === null || crew < 4 ? crew : crew + Math.ceil(crew / 6),
    hasDroneOs,
    isNotCrewed,
    baseSupportCrew: base,
    gunnerNeeds: gunners,
    additionalNonGunner: additional,
  };
}

/** Tons of one extra crew seat (TestTank.java:296-298, MegaMek 48fcb2f64). */
export const EXTRA_CREW_SEAT_TONS = 0.5;

/**
 * The most extra crew seats a vehicle may have; 0 when it may have none.
 *
 * Combat vehicles only, VTOLs, superheavies and trailers of every motion type
 * among them (MegaMekLab 62bf1936 CVChassisView). Support vehicles have seat
 * bays instead: their loaders and verifier never read the seats.
 *
 * MegaMekLab's spinner has no upper bound. The bound here is the vehicle's item
 * slots: each seat takes one (Tank.java:2676), so any higher count is refused by
 * the verifier (TestTank.java:331-337). Mounted items leave fewer free; the slot
 * check reports that.
 */
export function maxExtraCrewSeats(
  state: Pick<VehicleCrewState, 'unitType' | 'tonnage'>,
): number {
  return state.unitType === UnitType.SUPPORT_VEHICLE
    ? 0
    : combatVehicleItemSlots(state.tonnage);
}

/**
 * Crew carries no separate tonnage entry; its mass is part of the vehicle's
 * construction (unchanged no-op kept for API symmetry).
 */
export function computeCrewWeight(_crewSize: number): number {
  return 0;
}

/** The derived crew every read point uses; null while it cannot be derived. */
export function deriveVehicleCrew(
  state: VehicleCrewState,
  resolve: EquipmentResolver,
): number | null {
  return computeVehicleCrewFigures(state, resolve).requiredCrew;
}
