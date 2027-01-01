import type {
  IGameSession,
  IGameUnit,
  IGmCorrectionAppliedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { CombatLocation } from '@/types/gameplay/CombatLocationTypes';

import { getFrontCombatLocation } from '@/types/gameplay/CombatLocationHelpers';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';

import { arcArmorKey, isArcArmorKey } from './aerospace/state';
import {
  livingTroopers,
  PLATOON_LOCATION,
  trooperIndexOf,
  trooperLocation,
} from './infantry/smallUnitLocations';
import { protoMechLiveProtection } from './protomech/liveProtection';
import { getArmForSideTorso } from './torsoLoss';

export const UNCHANGED = 'Enter a value that differs from the current one.';

export type Correction<F extends IGmCorrectionAppliedPayload['family']> =
  Extract<IGmCorrectionAppliedPayload, { readonly family: F }>;

type Points = Readonly<Record<string, number>>;

/** Armor and structure by location. */
interface IDamageValues {
  readonly armor: Points;
  readonly structure: Points;
}

/**
 * Where the structure behind this armor is kept: a rear location shares its
 * front's, and all arcs of an aircraft share its structural integrity.
 */
export function structureLocationOf(location: string): string {
  // Any other unit's location comes back as it is.
  return isArcArmorKey(location)
    ? 'si'
    : getFrontCombatLocation(location as CombatLocation);
}

/** A recorded location as the unit keeps its armor: `LeftWing` is `leftWing`. */
export const armorKeyOf = (
  { combatState }: IUnitGameState,
  location: string,
): string =>
  combatState?.kind === 'aero'
    ? arcArmorKey(location as Parameters<typeof arcArmorKey>[0])
    : location;

/**
 * The armor and structure a unit has by location, read where the engine reads
 * them. A platoon's structure is its troopers; a trooper of a squad has one
 * point of it while he lives.
 */
export function heldDamageValues(unit: IUnitGameState): IDamageValues {
  const combat = unit.combatState;
  switch (combat?.kind) {
    case 'vehicle':
      return combat.state as Pick<IUnitGameState, 'armor' | 'structure'>;
    case 'aero':
      return {
        armor: { ...combat.state.armorByArc },
        structure: { si: combat.state.currentSI },
      };
    case 'proto':
      return protoMechLiveProtection(unit, combat.state);
    default:
      return unit;
  }
}

/** The same values as built, or undefined where the battle has none. */
function builtDamageValues(
  { combatState }: IUnitGameState,
  built: IGameUnit | undefined,
): { readonly armor?: Points; readonly structure?: Points } | undefined {
  switch (combatState?.kind) {
    case undefined:
      return (
        built && {
          armor: built.armorByLocation,
          structure: built.structureByLocation,
        }
      );
    case 'vehicle':
      return built?.vehicleInit;
    case 'aero':
      return (
        built?.aerospaceInit && {
          armor: { ...built.aerospaceInit.armorByArc },
          structure: { si: built.aerospaceInit.maxSI },
        }
      );
    case 'proto':
      return (
        built?.protoMechInit && {
          armor: built.protoMechInit.armorByLocation,
          structure: built.protoMechInit.structureByLocation,
        }
      );
    case 'platoon':
      return {
        armor: { [PLATOON_LOCATION]: 0 },
        structure: { [PLATOON_LOCATION]: combatState.state.startingTroopers },
      };
    case 'squad': {
      const each = (points: number) =>
        Object.fromEntries(
          combatState.state.troopers.map((_, index) => [
            trooperLocation(index),
            points,
          ]),
        );
      const plate = built?.battleArmorInit?.armorPointsPerTrooper;
      return plate === undefined
        ? undefined
        : { armor: each(plate), structure: each(1) };
    }
  }
}

/** Armor and structure at one location, now and as built. */
function locationValues(
  unit: IUnitGameState,
  built: IGameUnit | undefined,
  location: string,
) {
  const now = heldDamageValues(unit);
  const full = builtDamageValues(unit, built);
  const inside = structureLocationOf(location);
  return {
    armor: now.armor[location],
    structure: now.structure[inside],
    maxArmor: full?.armor?.[location],
    maxStructure: full?.structure?.[inside],
    destroyed:
      unit.destroyedLocations.includes(location) ||
      unit.destroyedLocations.includes(inside),
  };
}

/** A correction for every location of the unit, with armor and structure as built. */
export function damageAsBuilt(
  session: IGameSession,
  unitId: string,
): readonly Correction<'damage'>[] {
  const unit = session.currentState.units[unitId];
  if (!unit) return [];
  const built = session.units.find((each) => each.id === unitId);
  return Object.keys(builtDamageValues(unit, built)?.armor ?? {}).flatMap(
    (location) => {
      const { maxArmor, maxStructure } = locationValues(unit, built, location);
      return maxArmor === undefined || maxStructure === undefined
        ? []
        : [
            {
              family: 'damage',
              unitId,
              location,
              armor: maxArmor,
              structure: maxStructure,
            },
          ];
    },
  );
}

const PROTO_BODY: ReadonlySet<string> = new Set([
  ProtoLocation.HEAD,
  ProtoLocation.TORSO,
]);

/** What a unit's structure is called, and what it can lose and live on. */
interface IUnitParts {
  readonly structure: string;
  readonly losable: (location: string) => boolean;
  /** Those places in words. */
  readonly parts?: string;
}

/**
 * Losing any other place ends the unit, or can. A 'Mech that loses a side
 * torso loses engine slots with it.
 */
const UNIT_PARTS = {
  mech: {
    structure: 'Structure',
    losable: (location) => /_(arm|leg)$/.test(location),
    parts: 'an arm or a leg',
  },
  vehicle: { structure: 'Structure', losable: () => false },
  aero: { structure: 'Structural integrity', losable: () => false },
  proto: {
    structure: 'Structure',
    losable: (location) => !PROTO_BODY.has(location),
    parts: 'an arm, the legs or the main gun',
  },
  squad: {
    structure: 'Troopers',
    losable: (location) => trooperIndexOf(location) !== undefined,
    parts: 'a trooper',
  },
  platoon: { structure: 'Troopers', losable: () => false },
} satisfies Record<string, IUnitParts>;

/**
 * Why one location cannot be set to these values, or undefined. Values typed
 * by hand are whole; those the battle works out may not be, because a support
 * laser does a fraction of a point.
 */
export function damageRefusal(
  session: IGameSession,
  unit: IUnitGameState,
  { location, armor, structure }: Correction<'damage'>,
  workedOut = false,
): string | undefined {
  const values = locationValues(
    unit,
    session.units.find((built) => built.id === unit.id),
    location,
  );
  const { maxArmor, maxStructure } = values;
  if (maxArmor === undefined || maxStructure === undefined)
    return 'This unit has no such location.';
  const kind: IUnitParts = UNIT_PARTS[unit.combatState?.kind ?? 'mech'];
  const losable = kind.losable(location);
  if (values.destroyed || !values.structure) {
    if (!losable)
      return kind.parts
        ? `This location is destroyed. A correction restores only ${kind.parts}.`
        : 'This location is destroyed, so it cannot be corrected.';
    if (
      unit.destroyedLocations.some(
        (lost) => getArmForSideTorso(lost) === location,
      )
    )
      return 'This arm went with its side torso, so it cannot be restored.';
  }
  const counts = workedOut ? Number.isFinite : Number.isSafeInteger;
  if (!counts(armor) || armor < 0 || armor > maxArmor)
    return `Armor must be a whole number, 0 to ${maxArmor}.`;
  const least = losable ? 0 : 1;
  if (!counts(structure) || structure < least || structure > maxStructure) {
    const range = `${kind.structure} must be a whole number, ${least} to ${maxStructure}`;
    if (losable) return `${range}.`;
    return kind.parts
      ? `${range}: a correction destroys only ${kind.parts}.`
      : `${range}: a correction does not destroy the unit.`;
  }
  if (structure === 0 && armor > 0)
    return 'A destroyed location has no armor. Set the armor to 0 too.';
  if (
    unit.combatState?.kind === 'squad' &&
    structure === 0 &&
    values.structure === livingTroopers(unit.structure)
  )
    return 'This is the last trooper: a correction does not destroy the unit.';
  return armor === values.armor && structure === values.structure
    ? UNCHANGED
    : undefined;
}
