/**
 * Which 'Mechs a faction fields in which year and how often, from MegaMek's
 * force generator (seed/faction-forces.json, written by scripts/faction-forces;
 * CC BY-NC-SA 4.0, its notice is in the file).
 *
 * The file is large, so it is a download of its own: `loadFactionForces`
 * fetches it once, and after that `factionForceEntries` answers at once.
 */
import { UnitTypeCategory } from '@/types/scenario';
import { itemAt } from '@/utils/indexed';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import type { IRATEntry } from './ratTypes';

import {
  decodeShare,
  type FactionForcesRow,
  type IFactionForcesFile,
} from './factionForcesFile';

export interface IFactionForces {
  /**
   * The designs the faction with this code fields in `year`, each weighted by
   * its share in percent; a command such as "PP.DRR" without a table of its
   * own takes its faction's. Empty for an unknown code.
   */
  entries(code: string, year: number): readonly IRATEntry[];
}

export function createFactionForces(file: IFactionForcesFile): IFactionForces {
  const rowsOf = (code: string): readonly FactionForcesRow[] => {
    const key = Object.hasOwn(file.factions, code)
      ? code
      : (code.split('.')[0] ?? code);
    if (!Object.hasOwn(file.factions, key)) return [];
    const value = file.factions[key] ?? [];
    return typeof value === 'string' ? rowsOf(value) : value;
  };

  return {
    entries(code, year) {
      const rows = rowsOf(code);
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
            unitType: UnitTypeCategory.BattleMech,
            weight,
            introductionYear,
            ...(needsAir && { needsAir: true }),
          },
        ];
      });
    },
  };
}

let loaded: IFactionForces | undefined;
let loading: Promise<IFactionForces> | undefined;

/** Fetches the file once. A failed fetch is tried again on the next call. */
export function loadFactionForces(): Promise<IFactionForces> {
  loading ??= import('./seed/faction-forces.json').then(
    (file) => {
      loaded = createFactionForces(
        file.default as unknown as IFactionForcesFile,
      );
      return loaded;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

export function isFactionForcesLoaded(): boolean {
  return loaded !== undefined;
}

/** `IFactionForces.entries`; `loadFactionForces` comes first. */
export function factionForceEntries(
  code: string,
  year: number,
): readonly IRATEntry[] {
  if (!loaded) {
    throw new Error(
      'The faction forces are not loaded yet. Try again in a moment.',
    );
  }
  return loaded.entries(code, year);
}
