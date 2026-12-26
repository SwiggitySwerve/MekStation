/**
 * Which 'Mechs, vehicles, troops and aircraft a faction fields in which year and
 * how often, from MegaMek's force generator (seed/faction-forces.json, written by scripts/faction-forces;
 * CC BY-NC-SA 4.0, its notice is in the file).
 *
 * The file is large, so it is a download of its own: `loadFactionForces`
 * fetches it once, and after that `factionForceEntries` answers at once. What a
 * better or worse equipped force fields is a second one, `loadRatedForces`, and
 * the vehicles of every force with the troops they carry a third,
 * `loadVehicleForces`, and its aircraft a fourth, `loadAircraftForces`.
 */
import { UnitTypeCategory } from '@/types/scenario';
import { itemAt } from '@/utils/indexed';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { IRATEntry } from './ratTypes';

import {
  decodeShare,
  type FactionForcesRow,
  type IFactionForcesFile,
  type IFactionForcesTables,
  type IRatedForcesFile,
  type ITroopSpaceFile,
  type IWholeForcesFile,
} from './factionForcesFile';

export interface IFactionForces {
  /**
   * The designs the faction with this code fields in `year`, each weighted by
   * its share in percent; a command such as "PP.DRR" without a table of its
   * own takes its faction's. Empty for an unknown code. `rating` is the force's
   * equipment, 0 (F) to 5 (A*); without one it is an ordinary force.
   */
  entries(code: string, year: number, rating?: number): readonly IRATEntry[];
}

type ForcesSource = Pick<IFactionForcesFile, 'years' | 'designs' | 'factions'>;

function rowsIn(
  tables: IFactionForcesTables,
  code: string,
): readonly FactionForcesRow[] | undefined {
  const value = Object.hasOwn(tables, code) ? tables[code] : undefined;
  return typeof value === 'string' ? rowsIn(tables, value) : value;
}

export function createFactionForces(
  ordinary: IFactionForcesFile,
  rated?: IRatedForcesFile,
  unitType = UnitTypeCategory.BattleMech,
): IFactionForces {
  /** The rated file leaves out what does not differ from the ordinary one. */
  function find(
    code: string,
    rating?: number,
  ): readonly [ForcesSource, readonly FactionForcesRow[]] | undefined {
    if (rating !== undefined && !rated) throw notLoaded();
    const factions =
      rating === undefined
        ? undefined
        : rated?.ratings[Math.min(rating, rated.ratings.length - 1)];
    const sources: readonly ForcesSource[] =
      rated && factions ? [{ ...rated, factions }, ordinary] : [ordinary];
    for (const key of [code, code.split('.')[0] ?? code]) {
      for (const source of sources) {
        const rows = rowsIn(source.factions, key);
        if (rows) return [source, rows];
      }
    }
    return undefined;
  }

  return {
    entries(code, year, rating) {
      const found = find(code, rating);
      if (!found) return [];
      const [file, rows] = found;
      if (rows.length === 0) return [];
      // Outside the faction's data years the nearest one counts.
      const first = Math.min(...rows.map(([, at]) => at));
      const last = Math.max(...rows.map(([, at, w]) => at + w.length - 1));
      const held = Math.min(
        Math.max(year, itemAt(file.years, first)),
        itemAt(file.years, last),
      );
      let from = first;
      while (from < last && itemAt(file.years, from + 1) <= held) from += 1;
      const to = Math.min(from + 1, last);
      // Between two data years a weight runs in a straight line, as in
      // RATGenerator's interpolation.
      const span = itemAt(file.years, to) - itemAt(file.years, from);
      const part = span > 0 ? (held - itemAt(file.years, from)) / span : 0;

      return rows.flatMap(([design, at, letters]): IRATEntry[] => {
        const [id, chassis, model, tonnage, bv, introductionYear, needsAir] =
          itemAt(file.designs, design);
        const before = decodeShare(letters.charAt(from - at));
        const after = decodeShare(letters.charAt(to - at));
        const weight = before + (after - before) * part;
        if (weight <= 0 || introductionYear > year) return [];
        return [
          {
            sourceUnitId: id,
            chassis,
            variant: model,
            designation: composeUnitName(chassis, model),
            bv,
            tonnage,
            unitType,
            weight,
            introductionYear,
            ...(needsAir && { needsAir: true }),
          },
        ];
      });
    },
  };
}

const notLoaded = (): Error =>
  new Error('The faction forces are not loaded yet. Try again in a moment.');

let loaded: IFactionForces | undefined;
let motorPool:
  | {
      readonly vehicles: IFactionForces;
      readonly infantry: IFactionForces;
      readonly battleArmor: IFactionForces;
      readonly troopSpace: ITroopSpaceFile['vehicles'];
    }
  | undefined;
let aircraft: IFactionForces | undefined;
let loading: Promise<IFactionForcesFile> | undefined;
let loadingRated: Promise<void> | undefined;
let loadingVehicles: Promise<void> | undefined;
let loadingAircraft: Promise<void> | undefined;

/** Tables with the ratings in the same file. */
function wholeForces(
  { default: json }: { readonly default: unknown },
  unitType: UnitTypeCategory,
): IFactionForces {
  const file = json as IWholeForcesFile;
  return createFactionForces(file, file, unitType);
}

/** Fetches the file once. A failed fetch is tried again on the next call. */
export async function loadFactionForces(): Promise<void> {
  loading ??= import('./seed/faction-forces.json').then(
    ({ default: json }) => {
      const file = json as unknown as IFactionForcesFile;
      loaded = createFactionForces(file);
      return file;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  await loading;
}

/** The same for the forces of a rated enemy, which only a launch needs. */
export async function loadRatedForces(): Promise<void> {
  loadingRated ??= Promise.all([
    import('./seed/faction-forces-rated.json'),
    loadFactionForces().then(() => loading!),
  ]).then(
    ([{ default: json }, ordinary]) => {
      loaded = createFactionForces(
        ordinary,
        json as unknown as IRatedForcesFile,
      );
    },
    (error: unknown) => {
      loadingRated = undefined;
      throw error;
    },
  );
  await loadingRated;
}

/** The same for the vehicles and the troops they carry, rated or not. */
export async function loadVehicleForces(): Promise<void> {
  loadingVehicles ??= Promise.all([
    import('./seed/faction-forces-vehicles.json'),
    import('./seed/faction-forces-infantry.json'),
    import('./seed/faction-forces-battle-armor.json'),
    import('./seed/troop-space.json'),
  ]).then(
    ([vehicles, infantry, battleArmor, troopSpace]) => {
      motorPool = {
        vehicles: wholeForces(vehicles, UnitTypeCategory.Vehicle),
        infantry: wholeForces(infantry, UnitTypeCategory.Infantry),
        battleArmor: wholeForces(battleArmor, UnitTypeCategory.BattleArmor),
        troopSpace: troopSpace.default.vehicles,
      };
    },
    (error: unknown) => {
      loadingVehicles = undefined;
      throw error;
    },
  );
  await loadingVehicles;
}

/** The same for the aerospace fighters, rated or not. */
export async function loadAircraftForces(): Promise<void> {
  loadingAircraft ??= import('./seed/faction-forces-aircraft.json').then(
    (file) => {
      aircraft = wholeForces(file, UnitTypeCategory.Aerospace);
    },
    (error: unknown) => {
      loadingAircraft = undefined;
      throw error;
    },
  );
  await loadingAircraft;
}

export function isFactionForcesLoaded(): boolean {
  return loaded !== undefined;
}

/**
 * `IFactionForces.entries`; `loadFactionForces` comes first, and
 * `loadRatedForces` for a rating.
 */
export function factionForceEntries(
  code: string,
  year: number,
  rating?: number,
): readonly IRATEntry[] {
  if (!loaded) throw notLoaded();
  return loaded.entries(code, year, rating);
}

/**
 * `factionForceEntries` for vehicles, or for the troops they carry with their
 * weight as cargo in `tonnage`; `loadVehicleForces` comes first.
 */
export function factionVehicleEntries(
  code: string,
  year: number,
  rating?: number,
  kind: 'vehicles' | 'infantry' | 'battleArmor' = 'vehicles',
): readonly IRATEntry[] {
  if (!motorPool) throw notLoaded();
  return motorPool[kind].entries(code, year, rating);
}

/** `factionForceEntries` for aircraft; `loadAircraftForces` comes first. */
export function factionAircraftEntries(
  code: string,
  year: number,
  rating?: number,
): readonly IRATEntry[] {
  if (!aircraft) throw notLoaded();
  return aircraft.entries(code, year, rating);
}

/** The tons of each troop space of a unit; `loadVehicleForces` comes first. */
export function troopSpaceOf(unitRef: string): readonly number[] {
  if (!motorPool) throw notLoaded();
  return motorPool.troopSpace[unitRef] ?? [];
}
