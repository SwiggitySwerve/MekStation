/**
 * Which factions a player may fight in which era, and drawing units from a
 * faction's table (factionForces.ts).
 */
import { itemAt } from '@/utils/indexed';

import type { IEnemyFaction, IRATEntry, UnitTypeCategory } from './ratTypes';

import {
  Era,
  ERA_DEFINITIONS,
  type EraDefinition,
  getEraDefinition,
} from '../../../types/temporal/Era';
import { loadFactionForces } from './factionForces';
import enemyFactions from './seed/enemy-factions.json';

const FACTIONS: readonly IEnemyFaction[] = enemyFactions.factions;
const TABLE_YEARS = enemyFactions.tableYears;

/** Where the screen's word is not the data's ('Pirate'). */
const SCREEN_NAMES: Readonly<Record<string, string>> = { PIR: 'Pirates' };
/** Offered in every era, and shown first. */
const LISTED_FIRST: readonly string[] = ['PIR', 'MERC'];
/** Codes of older saves (data/universe/factions/LA.yml: sucsCodes). */
const OLD_CODES: Readonly<Record<string, string>> = { LC: 'LA' };

/** The name the faction with this code goes by in `year`. */
function factionNameInYear(code: string, year: number): string {
  const faction = FACTIONS.find((entry) => entry.code === code);
  return (
    SCREEN_NAMES[code] ??
    faction?.nameChanges.findLast((change) => change.year <= year)?.name ??
    faction?.name ??
    code
  );
}

/**
 * The year of the era whose table the faction fields: its last year in the
 * era, and no later than the data goes. None when it does not exist there.
 */
function yearIn(
  { yearsActive }: IEnemyFaction,
  { startYear, endYear }: EraDefinition,
): number | undefined {
  const first = Math.max(startYear, TABLE_YEARS.first);
  const last = Math.min(endYear, TABLE_YEARS.last);
  const years = (yearsActive.length > 0 ? yearsActive : [{}]).flatMap(
    ({ start = first, end = last }) => {
      const year = Math.min(end, last);
      return year >= Math.max(start, first) ? [year] : [];
    },
  );
  return years.length > 0 ? Math.max(...years) : undefined;
}

/** `yearIn` by code and era; the data's last year for a pair not offered. */
export function enemyTableYear(code: string, era: Era): number {
  const faction = FACTIONS.find((entry) => entry.code === code);
  const definition = getEraDefinition(era);
  return (
    (faction && definition && yearIn(faction, definition)) ?? TABLE_YEARS.last
  );
}

/** What an enemy of this code is called in the era: its table year's name. */
export function enemyFactionName(code: string, era: Era): string {
  return factionNameInYear(code, enemyTableYear(code, era));
}

export interface IEnemyOption {
  readonly value: string;
  readonly label: string;
}

/** The factions that exist in the era, under the names of their table year. */
export function enemyFactionsForEra(era: Era): readonly IEnemyOption[] {
  const definition = getEraDefinition(era);
  if (!definition) return [];
  const rank = (code: string): number => {
    const first = LISTED_FIRST.indexOf(code);
    return first < 0 ? LISTED_FIRST.length : first;
  };
  return FACTIONS.flatMap((faction) => {
    const year = yearIn(faction, definition);
    return year === undefined
      ? []
      : [
          {
            value: faction.code,
            label: factionNameInYear(faction.code, year),
          },
        ];
  }).sort(
    (a, b) =>
      rank(a.value) - rank(b.value) || a.label.localeCompare(b.label, 'en'),
  );
}

/** The eras the faction forces reach, oldest first. */
export const ENEMY_ERA_OPTIONS: readonly {
  readonly value: Era;
  readonly label: string;
}[] = ERA_DEFINITIONS.filter(
  ({ era }) => enemyFactionsForEra(era).length > 0,
).map(({ era, name, startYear, endYear }) => ({
  value: era,
  label:
    endYear === Infinity
      ? `${name} (${startYear}+)`
      : `${name} (${startYear}-${endYear})`,
}));

export interface IEnemyChoice {
  readonly faction: string;
  readonly era: Era;
}

/**
 * The faction and era an enemy force is drawn for. Without an offered era it is
 * the Renaissance. A faction not offered in the era gives way to Pirates.
 */
export function resolveEnemyChoice(choice: {
  readonly faction?: string;
  readonly era?: Era;
}): IEnemyChoice {
  const era =
    ENEMY_ERA_OPTIONS.find(({ value }) => value === choice.era)?.value ??
    Era.RENAISSANCE;
  const named = OLD_CODES[choice.faction ?? ''] ?? choice.faction;
  const offered = enemyFactionsForEra(era).map(({ value }) => value);
  const faction = named && offered.includes(named) ? named : 'PIR';
  return { faction, era };
}

/** `loadFactionForces`, with a failure the screens can show as it is. */
export async function loadEnemyForces(): Promise<void> {
  try {
    await loadFactionForces();
  } catch {
    throw new Error('Could not load the enemy unit lists. Please try again.');
  }
}

/** One unit of the table, drawn by the entries' weights with one roll. */
export function selectUnitFromRAT(
  rat: { readonly entries: readonly IRATEntry[] },
  unitTypeFilter?: UnitTypeCategory,
  randomFn: () => number = Math.random,
): IRATEntry {
  const entries = unitTypeFilter
    ? rat.entries.filter((e) => e.unitType === unitTypeFilter)
    : rat.entries;

  if (entries.length === 0) {
    return itemAt(rat.entries, 0);
  }

  const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);

  let roll = randomFn() * totalWeight;

  for (const entry of entries) {
    roll -= entry.weight;
    if (roll <= 0) {
      return entry;
    }
  }

  return itemAt(entries, entries.length - 1);
}

interface IUnitList {
  readonly entries: readonly IRATEntry[];
}

/**
 * Units up to a Battle Value; `rat` may be another table for each place. What
 * `carried` names for a unit comes with it and follows it in the list, as far
 * as there is room.
 */
export function selectUnitsFromRAT(
  rat: IUnitList | ((place: number) => IUnitList),
  targetBV: number,
  options: {
    unitTypeFilter?: UnitTypeCategory;
    minUnits?: number;
    maxUnits?: number;
    bvTolerance?: number;
    randomFn?: () => number;
    carried?: (unit: IRATEntry) => readonly IRATEntry[];
  } = {},
): readonly IRATEntry[] {
  const {
    unitTypeFilter,
    minUnits = 1,
    maxUnits = 12,
    bvTolerance = 0.1,
    randomFn = Math.random,
    carried,
  } = options;

  const selected: IRATEntry[] = [];
  let currentBV = 0;
  let place = 0;
  const bvFloor = targetBV * (1 - bvTolerance);
  const bvCeiling = targetBV * (1 + bvTolerance);

  while (selected.length < maxUnits) {
    const { entries } = typeof rat === 'function' ? rat(place) : rat;
    const remainingBV = targetBV - currentBV;

    const availableEntries = (
      unitTypeFilter
        ? entries.filter((e) => e.unitType === unitTypeFilter)
        : entries
    ).filter((e) => e.bv <= remainingBV * 1.2);

    if (availableEntries.length === 0) break;

    const unit = selectUnitFromRAT(
      { entries: availableEntries },
      unitTypeFilter,
      randomFn,
    );

    place += 1;
    for (const next of [unit, ...(carried?.(unit) ?? [])]) {
      if (selected.length === maxUnits) break;
      selected.push(next);
      currentBV += next.bv;
    }

    if (currentBV >= bvFloor && selected.length >= minUnits) {
      break;
    }

    if (currentBV > bvCeiling) {
      break;
    }
  }

  return selected;
}
