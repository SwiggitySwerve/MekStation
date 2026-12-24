import { itemAt } from '@/utils/indexed';

import type { IRandomAssignmentTable, IRATEntry } from './ratTypes';

import { ERA_DEFINITIONS } from '../../../types/temporal/Era';
import { CW_CLAN_INVASION_RAT, FS_CLAN_INVASION_RAT } from './clanInvasionRats';
import { PIRATES_GENERIC_RAT } from './piratesRat';
import { Era, Faction, FACTION_NAMES, type UnitTypeCategory } from './ratTypes';
import {
  DC_SUCCESSION_WARS_RAT,
  LC_SUCCESSION_WARS_RAT,
} from './successionWarsRats';

const RAT_REGISTRY: Map<string, IRandomAssignmentTable> = new Map();

function registerRAT(rat: IRandomAssignmentTable): void {
  const key = `${rat.faction}:${rat.era}`;
  RAT_REGISTRY.set(key, rat);
}

registerRAT(LC_SUCCESSION_WARS_RAT);
registerRAT(DC_SUCCESSION_WARS_RAT);
registerRAT(CW_CLAN_INVASION_RAT);
registerRAT(FS_CLAN_INVASION_RAT);
registerRAT(PIRATES_GENERIC_RAT);

export function getRAT(faction: string, era: Era): IRandomAssignmentTable {
  const key = `${faction}:${era}`;
  const rat = RAT_REGISTRY.get(key);

  if (rat) {
    return rat;
  }

  for (const entry of Array.from(RAT_REGISTRY.entries())) {
    if (entry[0].startsWith(`${faction}:`)) {
      return entry[1];
    }
  }

  return PIRATES_GENERIC_RAT;
}

function getAvailableFactions(): readonly string[] {
  const factions = new Set<string>();
  for (const rat of Array.from(RAT_REGISTRY.values())) {
    factions.add(rat.faction);
  }
  return Array.from(factions);
}

/**
 * The factions a player may pick as an enemy, in `Faction` order: the ones
 * with a unit list of their own. For any other faction `getRAT` hands out the
 * Pirates list. The unit catalog records no faction for a unit, so a missing
 * list cannot be derived from it.
 */
export const FACTION_OPTIONS: readonly {
  readonly value: Faction;
  readonly label: string;
}[] = Object.values(Faction)
  .filter((faction) => getAvailableFactions().includes(faction))
  .map((faction) => ({ value: faction, label: FACTION_NAMES[faction] }));

/**
 * The eras a unit list is offered in: the one it was written for. The generic
 * Pirates list is offered in every era that has seen all of its machines
 * introduced.
 */
function erasOfRAT(rat: IRandomAssignmentTable): readonly Era[] {
  if (rat !== PIRATES_GENERIC_RAT) return [rat.era];
  return ERA_DEFINITIONS.filter(({ endYear }) =>
    rat.entries.every((entry) => (entry.introductionYear ?? 0) <= endYear),
  ).map(({ era }) => era);
}

/** Which factions have a unit list in which era. */
export function enemyFactionsForEra(era: Era): typeof FACTION_OPTIONS {
  const factions = Array.from(RAT_REGISTRY.values())
    .filter((rat) => erasOfRAT(rat).includes(era))
    .map((rat) => rat.faction);
  return FACTION_OPTIONS.filter(({ value }) => factions.includes(value));
}

/** The eras in which some faction has a unit list, oldest first. */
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
  readonly faction: Faction;
  readonly era: Era;
}

/**
 * The faction and era an enemy force is drawn for. Without an offered era, the
 * faction keeps the era its list was written for. A faction with no list in the
 * era gives way to Pirates, or to the era's first faction.
 */
export function resolveEnemyChoice(choice: {
  readonly faction?: string;
  readonly era?: Era;
}): IEnemyChoice {
  const named =
    FACTION_OPTIONS.find(({ value }) => value === choice.faction)?.value ??
    Faction.PIRATES;
  const era = ENEMY_ERA_OPTIONS.some(({ value }) => value === choice.era)
    ? (choice.era as Era)
    : getRAT(named, Era.LATE_SUCCESSION_WARS).era;
  const offered = enemyFactionsForEra(era).map(({ value }) => value);
  const faction =
    [named, Faction.PIRATES].find((value) => offered.includes(value)) ??
    itemAt(offered, 0);
  return { faction, era };
}

/** One unit of the table, drawn by the entries' weights with one roll. */
export function selectUnitFromRAT(
  rat: IRandomAssignmentTable,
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

export function selectUnitsFromRAT(
  rat: IRandomAssignmentTable,
  targetBV: number,
  options: {
    unitTypeFilter?: UnitTypeCategory;
    minUnits?: number;
    maxUnits?: number;
    bvTolerance?: number;
    randomFn?: () => number;
  } = {},
): readonly IRATEntry[] {
  const {
    unitTypeFilter,
    minUnits = 1,
    maxUnits = 12,
    bvTolerance = 0.1,
    randomFn = Math.random,
  } = options;

  const selected: IRATEntry[] = [];
  let currentBV = 0;
  const bvFloor = targetBV * (1 - bvTolerance);
  const bvCeiling = targetBV * (1 + bvTolerance);

  while (selected.length < maxUnits) {
    const remainingBV = targetBV - currentBV;

    const availableEntries = (
      unitTypeFilter
        ? rat.entries.filter((e) => e.unitType === unitTypeFilter)
        : rat.entries
    ).filter((e) => e.bv <= remainingBV * 1.2);

    if (availableEntries.length === 0) break;

    const unit = selectUnitFromRAT(
      {
        ...rat,
        entries: availableEntries,
        totalWeight: availableEntries.reduce((s, e) => s + e.weight, 0),
      },
      unitTypeFilter,
      randomFn,
    );

    selected.push(unit);
    currentBV += unit.bv;

    if (currentBV >= bvFloor && selected.length >= minUnits) {
      break;
    }

    if (currentBV > bvCeiling) {
      break;
    }
  }

  return selected;
}
