/**
 * Live facts for the in-game record sheet and the attack preview.
 *
 * The store's weapon rows and heat-sink counts are derived once when a
 * session is adopted. The sheet must show the unit as it is now, so this
 * adapter folds live unit state into those rows through the shared owners:
 * `mergeLiveAmmoIntoWeaponStatuses` for ammunition, `getLiveWeaponLegality`
 * for destroyed or jammed mounts, `workingHeatSinkCapacity` for dissipation
 * and the `hitLocation` location list and labels. It adds no rule of its own.
 */

import type {
  CombatLocation,
  IGameUnit,
  IUnitGameState,
  IVehicleCombatState,
  IWeaponStatus,
} from '@/types/gameplay';

import { BASE_HEAT_SINKS } from '@/constants/heat';
import { VEHICLE_AIMED_LOCATIONS } from '@/types/gameplay/CombatLocationTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { plural } from '@/utils/formatting/plural';
import { getLiveWeaponLegality } from '@/utils/gameplay/attackLegality';
import { shownHits } from '@/utils/gameplay/crewSeats';
import { workingHeatSinkCapacity } from '@/utils/gameplay/heat';
import {
  getAllLocations,
  getLocationDisplayName,
  getStandardLocations,
} from '@/utils/gameplay/hitLocation';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import {
  weaponsWithArrays,
  workingMachineGunArray,
} from '@/utils/gameplay/machineGunArrays';
import { radicalHeatSinkCooling } from '@/utils/gameplay/radicalHeatSinks';
import { vehicleHitLocationToArmorKey } from '@/utils/gameplay/vehicleDamage';
import { mergeLiveAmmoIntoWeaponStatuses } from '@/utils/gameplay/weaponAmmoDisplay';

import {
  damageLocationShortLabel,
  effectLocationLabel,
} from './effects/damageEffectHelpers';
import { quadLegAtLocation } from './quadLegLocation';
import {
  AIRCRAFT_WEAPON_LOCATION_LABELS,
  aerospaceLocations,
  protoMechLocations,
} from './recordSheetFamilyRows';

export function projectRecordSheetWeapons(
  weapons: readonly IWeaponStatus[],
  unitState: IUnitGameState,
): readonly IWeaponStatus[] {
  const rows = mergeLiveAmmoIntoWeaponStatuses(weapons, unitState);
  return rows.map((row) => {
    const weapon = workingMachineGunArray(row, rows, unitState);
    const live = getLiveWeaponLegality(weapon, unitState, { roster: rows });
    if (
      live.legal ||
      live.cause === 'linked_to_array' ||
      live.cause === 'capacitor_charging' ||
      live.cause === 'shield_raised' ||
      live.cause === 'chain_whip_grapple'
    )
      return weapon;
    if (live.cause === 'jammed') return { ...weapon, jammed: true };
    return { ...weapon, destroyed: true };
  });
}

/**
 * What each unit can fire now: its weapons with their live ammunition and
 * lost or jammed mounts, a machine gun array standing for its guns.
 */
export function liveFiringWeapons(
  unitWeapons: Readonly<Record<string, readonly IWeaponStatus[]>>,
  units: Readonly<Record<string, IUnitGameState>>,
): Record<string, readonly IWeaponStatus[]> {
  return Object.fromEntries(
    Object.entries(unitWeapons).map(([unitId, weapons]) => {
      const unit = units[unitId];
      return [
        unitId,
        unit
          ? weaponsWithArrays(projectRecordSheetWeapons(weapons, unit), unit)
          : weapons,
      ];
    }),
  );
}

/**
 * Heat-sink count the heat phase uses: the unit's own count, or the
 * `BASE_HEAT_SINKS` default when the session carries none
 * (`gameSessionHeat.sources.ts` `heatSinks ?? BASE_HEAT_SINKS`).
 */
export function recordSheetHeatSinkCount(
  heatSinkCount: number | undefined,
): number {
  return heatSinkCount ?? BASE_HEAT_SINKS;
}

/** The heat sinks that still work, single or double, as the heat phase counts them. */
export function recordSheetWorkingHeatSinks(
  heatSinkCount: number | undefined,
  { componentDamage }: Pick<IUnitGameState, 'componentDamage'>,
): number {
  return (
    recordSheetHeatSinkCount(heatSinkCount) -
    (componentDamage?.heatSinksDestroyed ?? 0)
  );
}

/**
 * Base dissipation per turn, as the heat phase computes it. The record
 * sheet and the attack composer's ledger both read this value.
 */
export function recordSheetHeatDissipation(
  heatSinkCount: number | undefined,
  unit: Pick<IGameUnit, 'heatSinkType'>,
  unitState: Pick<
    IUnitGameState,
    | 'componentDamage'
    | 'radicalHeatSinksOn'
    | 'radicalHeatSinksFailed'
    | 'hasRadicalHeatSinks'
    | 'criticalSlotManifest'
    | 'destroyedLocations'
  >,
): number {
  const sinks = recordSheetHeatSinkCount(heatSinkCount);
  const destroyed = unitState.componentDamage?.heatSinksDestroyed ?? 0;
  return (
    workingHeatSinkCapacity(sinks, unit.heatSinkType, destroyed) +
    radicalHeatSinkCooling(
      unitState,
      recordSheetWorkingHeatSinks(heatSinkCount, unitState),
    )
  );
}

export interface IRecordSheetLocationRow {
  readonly location: string;
  readonly label: string;
  readonly armor: number;
  readonly maxArmor: number;
  /** Absent where structure is not kept by location (aircraft). */
  readonly structure?: number;
  readonly maxStructure?: number;
  readonly destroyed: boolean;
  readonly rearArmor?: number;
  readonly maxRearArmor?: number;
}

export type RecordSheetLocationProjection =
  | {
      readonly status: 'available';
      readonly rows: readonly IRecordSheetLocationRow[];
      /** An aircraft's one Structural Integrity, for the whole craft. */
      readonly structuralIntegrity?: {
        readonly current: number;
        readonly max: number;
      };
    }
  | {
      /** The sheet has no rows for this family's `combatState`. */
      readonly status: 'unavailable';
      readonly reason: 'family';
      readonly family: string;
    }
  | {
      /** No construction maxima reached the sheet for this unit. */
      readonly status: 'unavailable';
      readonly reason: 'missing-facts';
    };

function chassisLocations(
  state: Pick<IUnitGameState, 'isTripod'>,
): readonly CombatLocation[] {
  const standard = getStandardLocations();
  return state.isTripod ? [...standard, 'center_leg'] : standard;
}

function locationLabel(
  location: CombatLocation,
  state: Pick<IUnitGameState, 'isQuad'>,
): string {
  // A quad's legs sit in its arm and leg slots (`quadLegAtLocation`).
  const quadLeg = state.isQuad ? quadLegAtLocation(location) : undefined;
  return quadLeg
    ? effectLocationLabel(quadLeg)
    : getLocationDisplayName(location);
}

/** Every mech location the sheet can label, including tripod center legs. */
const SHEET_LOCATIONS: ReadonlySet<string> = new Set<string>([
  ...getAllLocations(),
  'center_leg',
]);

const VEHICLE_LOCATION_LABELS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    front: 'Front',
    front_left: 'Front Left',
    front_right: 'Front Right',
    rear_left: 'Rear Left',
    rear_right: 'Rear Right',
    left_side: 'Left Side',
    right_side: 'Right Side',
    rear: 'Rear',
    turret: 'Turret',
    turret_2: 'Front Turret',
    rotor: 'Rotor',
  } satisfies Record<(typeof VEHICLE_AIMED_LOCATIONS)[number], string>),
);

/** The same labels by the name a vehicle's hits and armor carry (`Front`). */
const VEHICLE_ARMOR_LABELS: ReadonlyMap<string, string> = new Map(
  VEHICLE_AIMED_LOCATIONS.map((aimed) => [
    vehicleHitLocationToArmorKey(aimed),
    VEHICLE_LOCATION_LABELS.get(aimed) ?? aimed,
  ]),
);

/**
 * What has happened to a vehicle's crew, empty while it is unhurt; undefined
 * for any other unit. A crew has no wounds: critical hits strike its driver
 * and commander (a VTOL's pilot and copilot), stun it or kill it.
 */
export function vehicleCrewState(
  unit: IUnitGameState,
): readonly string[] | undefined {
  if (unit.combatState?.kind !== 'vehicle') return undefined;
  const { motive, motionType, destructionCause } = unit.combatState.state;
  if (destructionCause === 'crew_killed') return ['Killed'];
  const flies = motionType === GroundMotionType.VTOL;
  const stunned = motive.crewStunnedPhases;
  return [
    ...(motive.driverHits > 0 ? [flies ? 'Pilot Hit' : 'Driver Hit'] : []),
    ...(motive.commanderHits > 0
      ? [flies ? 'Copilot Hit' : 'Commander Hit']
      : []),
    ...(stunned > 0 ? [`Stunned, ${plural(stunned, 'Round')}`] : []),
  ];
}

export type PilotOrCrewState =
  | { readonly kind: 'pilot'; readonly wounds: number }
  | { readonly kind: 'crew'; readonly text: string };

/**
 * Who runs a unit and how they are: a vehicle crew's state in words, or the
 * wounds of a pilot. Undefined for a platoon or a squad, which has neither.
 */
export function pilotOrCrewState(
  unit: IUnitGameState,
): PilotOrCrewState | undefined {
  if (infantryKind({ combatStateKind: unit.combatState?.kind }))
    return undefined;
  const crew = vehicleCrewState(unit);
  return crew
    ? { kind: 'crew', text: crew.join(' · ') || 'Unhurt' }
    : { kind: 'pilot', wounds: shownHits(unit) };
}

/** The name of the place a vehicle was hit, or undefined for any other place. */
export function vehicleHitPlaceLabel(location: unknown): string | undefined {
  return typeof location === 'string'
    ? VEHICLE_ARMOR_LABELS.get(location)
    : undefined;
}

function isSheetLocation(location: string): location is CombatLocation {
  return SHEET_LOCATIONS.has(location);
}

export interface IRecordSheetWeaponLocationLabels {
  /** Compact cell text: a record-sheet code (`RA`, `LTR`, `FLL`). */
  readonly short: string;
  /** Full name for assistive tech and hover. */
  readonly full: string;
}

/**
 * Labels for a weapon's mount location on the live sheet, from the same
 * owners as the armor rows. A location outside the mech, vehicle and aircraft
 * sets keeps its source string, so nothing is guessed. A vehicle
 * location an attack can aim at is named; its second turret is its front one.
 */
export function recordSheetWeaponLocationLabels(
  location: string,
  isQuad = false,
): IRecordSheetWeaponLocationLabels {
  const named =
    VEHICLE_LOCATION_LABELS.get(location) ??
    AIRCRAFT_WEAPON_LOCATION_LABELS.get(location);
  if (named) return { short: named, full: named };
  if (!isSheetLocation(location)) return { short: location, full: location };
  const full = locationLabel(location, { isQuad });
  const quadLeg = isQuad ? quadLegAtLocation(location) : undefined;
  const short = damageLocationShortLabel(quadLeg ?? location) ?? full;
  return { short, full };
}

function hasEntries(
  values: Record<string, number> | undefined,
): values is Record<string, number> {
  return values !== undefined && Object.keys(values).length > 0;
}

/**
 * A vehicle's rows: each location it was built with structure in, keyed as
 * its damage events name it, with the live numbers from its combat state.
 */
function vehicleRows(
  vehicle: IVehicleCombatState,
  maxArmor: Record<string, number>,
  maxStructure: Record<string, number>,
): readonly IRecordSheetLocationRow[] {
  // Read as plain records: the location enums share names such as `Front`.
  const armor: Readonly<Record<string, number | undefined>> = vehicle.armor;
  const structure: Readonly<Record<string, number | undefined>> =
    vehicle.structure;
  return VEHICLE_AIMED_LOCATIONS.flatMap((aimed) => {
    const location = vehicleHitLocationToArmorKey(aimed);
    if (maxStructure[location] === undefined) return [];
    return {
      location,
      label: recordSheetWeaponLocationLabels(aimed).full,
      armor: armor[location] ?? 0,
      maxArmor: maxArmor[location] ?? 0,
      structure: structure[location] ?? 0,
      maxStructure: maxStructure[location],
      destroyed: vehicle.destroyedLocations.includes(location),
    };
  });
}

/**
 * The sheet's armor and structure rows for this unit's real locations, or
 * an explicit unavailable state instead of invented 0/0 rows.
 */
export function projectRecordSheetLocations(
  state: IUnitGameState,
  maxArmor: Record<string, number> | undefined,
  maxStructure: Record<string, number> | undefined,
): RecordSheetLocationProjection {
  const combat = state.combatState;
  if (combat?.kind === 'aero') return aerospaceLocations(combat.state);
  if (combat?.kind === 'proto') return protoMechLocations(state, combat.state);
  if (combat && combat.kind !== 'vehicle') {
    return { status: 'unavailable', reason: 'family', family: combat.kind };
  }
  if (!hasEntries(maxArmor) || !hasEntries(maxStructure)) {
    return { status: 'unavailable', reason: 'missing-facts' };
  }
  if (combat) {
    return {
      status: 'available',
      rows: vehicleRows(combat.state, maxArmor, maxStructure),
    };
  }
  const allLocations: readonly string[] = getAllLocations();
  const rows = chassisLocations(state).map((location) => {
    const rearKey = `${location}_rear`;
    const hasRear = allLocations.includes(rearKey);
    return {
      location,
      label: locationLabel(location, state),
      armor: state.armor[location] ?? 0,
      maxArmor: maxArmor[location] ?? 0,
      structure: state.structure[location] ?? 0,
      maxStructure: maxStructure[location] ?? 0,
      destroyed: state.destroyedLocations.includes(location),
      ...(hasRear
        ? {
            rearArmor: state.armor[rearKey] ?? 0,
            maxRearArmor: maxArmor[rearKey] ?? 0,
          }
        : {}),
    };
  });
  return { status: 'available', rows };
}
