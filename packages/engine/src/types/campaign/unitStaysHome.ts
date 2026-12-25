/**
 * Why a damaged unit must stay at home until it is repaired. The one owner of
 * that rule: every place that deploys a campaign unit asks here.
 *
 * MekHQ e7adc2c6f Unit.java:1012-1066 (`isFunctional`, asked first by
 * `checkDeployment`, Unit.java:1660-1662). A unit is not functional:
 * - a 'Mech without its center torso or head, with more than two engine hits,
 *   or with any cockpit hit;
 * - a vehicle without any location but a turret or the rotor;
 * - a VTOL also without movement: its rotor gone or unable to lift it
 *   (VTOL.java:646-653), or its engine hit (Tank.java:2427-2429);
 * - an aircraft without structural integrity, or without movement, which three
 *   engine hits cause (Aero.java:470-475).
 *
 * Movement can also be used up by damage, against the design's value kept with
 * the limits (`IUnitMaxState`):
 * - a VTOL's cruise MP, by 1 for each rotor hit (TWGameManager.java:31603-31632)
 *   and each rotor damage critical (TWGameManager.java:22709-22717);
 * - an aircraft's safe thrust, by 2 for each engine hit, or by 1 on a small
 *   craft (Aero.java:477-481).
 * Limits saved without the value are not judged by it. A small craft takes six
 * engine hits (SmallCraft.java:809), but a battle here destroys it at three.
 * ProtoMechs (torso gone in MekHQ) cannot fight in a campaign, so they have no
 * record.
 *
 * A 'Mech without its center torso, a vehicle without a side and an aircraft
 * without structure can never be repaired (`beyondRepair.ts`). Every other
 * answer clears when the cause is repaired.
 */
import {
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { MOTIVE_SYSTEM } from '@/types/gameplay/CampaignCondition';
import {
  MAX_ENGINE_HITS,
  SMALL_CRAFT_MAX_ENGINE_HITS,
} from '@/utils/gameplay/aerospace/state';
import { ENGINE_DESTRUCTION_THRESHOLD } from '@/utils/gameplay/criticalHitResolution/constants';

import {
  isCenterTorso,
  type IDestroyedComponent,
  type IUnitCombatState,
  type IUnitMaxState,
} from './UnitCombatState';

/** Battles write `head`; hand-made and older records may write `HD`. */
const isHead = (location: string): boolean =>
  location === 'head' || location === 'HD';

/**
 * A recorded system, by the type battles and maintenance write, or by the name
 * alone in older records.
 */
const isSystem = (
  { componentType, name }: IDestroyedComponent,
  type: string,
  typeName: string,
): boolean => componentType === type || name === typeName;

/** Where an aircraft's record keeps its structural integrity. */
const STRUCTURAL_INTEGRITY = 'si';

/** A vehicle can lose these and still be functional (VehicleLocations.java). */
export const TURRETS_AND_ROTOR: ReadonlySet<string> = new Set([
  VehicleLocation.TURRET,
  VehicleLocation.TURRET_2,
  VTOLLocation.ROTOR,
]);

/** How a sentence names a vehicle's location; others go by their own name. */
const VEHICLE_PLACES: Partial<Record<string, string>> = {
  [VehicleLocation.LEFT]: 'left side',
  [VehicleLocation.RIGHT]: 'right side',
};

/** The sentence for a vehicle or VTOL, or undefined when it can go out. */
function whyVehicleStaysHome(
  { destroyedComponents }: IUnitCombatState,
  lost: ReadonlySet<string>,
  vtol: boolean,
  cruiseMP: number | undefined,
): string | undefined {
  const side = Array.from(lost).find((place) => !TURRETS_AND_ROTOR.has(place));
  if (side)
    return `The ${VEHICLE_PLACES[side] ?? side.toLowerCase()} of this ${vtol ? 'VTOL' : 'vehicle'} is gone, so it cannot go out.`;
  // A ground vehicle that cannot move still counts as functional.
  if (!vtol) return undefined;
  if (lost.has(VTOLLocation.ROTOR))
    return 'The rotor of this VTOL is gone. Repair it before it goes out.';
  if (destroyedComponents.some((part) => isSystem(part, 'engine', 'Engine')))
    return 'The engine of this VTOL is hit. Repair it before it goes out.';
  const mpLost = destroyedComponents
    .flatMap(({ hits = [] }) => hits)
    .reduce(
      (total, { componentType, effect, mpPenalty = 0 }) =>
        total +
        (componentType === MOTIVE_SYSTEM ? mpPenalty : 0) +
        (effect === 'rotor_damage' ? 1 : 0),
      0,
    );
  // Without the cruise MP, only a hit that says it grounded the VTOL tells.
  const grounded =
    (cruiseMP !== undefined && mpLost > 0 && mpLost >= cruiseMP) ||
    destroyedComponents.some(
      ({ componentType, hits = [] }) =>
        (componentType === MOTIVE_SYSTEM &&
          hits.some(({ effect }) => effect === 'immobilized')) ||
        hits.some(({ effect }) => effect === 'rotor_destroyed'),
    );
  return grounded
    ? 'The rotor of this VTOL can no longer lift it. Repair it before it goes out.'
    : undefined;
}

/** The sentence for an aircraft, or undefined when it can go out. */
function whyAircraftStaysHome(
  { destroyedComponents }: IUnitCombatState,
  lost: ReadonlySet<string>,
  { safeThrust, thrustPerEngineHit = 2 }: Partial<IUnitMaxState>,
): string | undefined {
  if (lost.has(STRUCTURAL_INTEGRITY))
    return 'The structure of this aircraft is gone, so it cannot go out.';
  // A life boat is built without any (Unit.java:1056-1066).
  if (safeThrust === 0)
    return 'This aircraft has no thrust, so it cannot go out.';
  // One record entry holds every hit on the engine.
  const engineHits = destroyedComponents
    .filter((part) => isSystem(part, 'engine', 'Engine'))
    .reduce((total, part) => total + (part.hits?.length ?? 1), 0);
  const thrustGone =
    safeThrust !== undefined &&
    engineHits > 0 &&
    engineHits * thrustPerEngineHit >= safeThrust;
  // A small craft loses 1 thrust for each hit where a fighter loses 2.
  const lastHit =
    thrustPerEngineHit === 1 ? SMALL_CRAFT_MAX_ENGINE_HITS : MAX_ENGINE_HITS;
  return engineHits >= lastHit || thrustGone
    ? 'The engine of this aircraft is wrecked. Repair it before it goes out.'
    : undefined;
}

/** The sentence that keeps the unit home, or undefined when nothing does. */
export function whyUnitStaysHome(
  state: IUnitCombatState,
  maxState?: IUnitMaxState,
): string | undefined {
  // An old or partial record without locations says nothing about damage.
  if (!state.currentStructurePerLocation) return undefined;
  // The places the record names say what kind of unit it is.
  const places = [
    ...Object.keys(state.currentStructurePerLocation),
    ...Object.keys(maxState?.maxStructurePerLocation ?? {}),
    ...state.destroyedLocations,
  ];
  const lost = new Set([
    ...state.destroyedLocations,
    ...Object.entries(state.currentStructurePerLocation)
      .filter(([, points]) => points <= 0)
      .map(([location]) => location),
  ]);
  // Only a 'Mech has a center torso, only a vehicle a front.
  if (!places.some(isCenterTorso)) {
    if (places.includes(VehicleLocation.FRONT))
      return whyVehicleStaysHome(
        state,
        lost,
        places.includes(VTOLLocation.ROTOR),
        maxState?.cruiseMP,
      );
    return places.includes(STRUCTURAL_INTEGRITY)
      ? whyAircraftStaysHome(state, lost, maxState ?? {})
      : undefined;
  }
  if (Array.from(lost).some(isCenterTorso))
    return "The center torso is gone, so this 'Mech cannot go out.";
  if (Array.from(lost).some(isHead))
    return "The head is gone. Rebuild it before this 'Mech goes out.";
  // Engine slots hit, and those gone with their location, each counted once.
  const engineSlots = new Set([
    ...state.destroyedComponents
      .filter((part) => isSystem(part, 'engine', 'Engine'))
      .flatMap((part) =>
        (part.hits ?? [{ location: part.location, slotIndex: part.slot }]).map(
          ({ location, slotIndex }) => `${location}:${slotIndex}`,
        ),
      ),
    ...(maxState?.mountedParts ?? [])
      .filter(
        ({ componentType, location }) =>
          componentType === 'engine' && lost.has(location),
      )
      .map(({ location, slotIndex }) => `${location}:${slotIndex}`),
  ]);
  if (engineSlots.size >= ENGINE_DESTRUCTION_THRESHOLD)
    return "The engine has taken three hits. Repair it before this 'Mech goes out.";
  if (
    state.destroyedComponents.some((part) =>
      isSystem(part, 'cockpit', 'Cockpit'),
    )
  )
    return "The cockpit is broken. Repair it before this 'Mech goes out.";
  return undefined;
}
