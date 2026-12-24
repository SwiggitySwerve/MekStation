/**
 * The unit table behind a faction a contract names: what that faction fields
 * against the player, and what a market sells in its name.
 */
import type { IRandomAssignmentTable } from '@/constants/scenario/rats/ratTypes';

import { Faction, getRAT } from '@/constants/scenario/rats';
import { ERA_DEFINITIONS, Era } from '@/types/temporal/Era';

/** The factions with a table of their own. */
const OWN_TABLES: Readonly<Record<string, Faction>> = {
  Steiner: Faction.LYRAN_COMMONWEALTH,
  Davion: Faction.FEDERATED_SUNS,
  Kurita: Faction.DRACONIS_COMBINE,
  Wolf: Faction.CLAN_WOLF,
};

/** Clans without one: they field Wolf's in battle; no market sells it as theirs. */
const BORROWED_TABLES: Readonly<Record<string, Faction>> = {
  'Jade Falcon': Faction.CLAN_WOLF,
  'Ghost Bear': Faction.CLAN_WOLF,
};

/** The last year of the newest era any faction table is written for. */
const LAST_TABLE_YEAR = ERA_DEFINITIONS.find(
  ({ era }) => era === Era.CLAN_INVASION,
)!.endYear;

/**
 * The table a faction fields in battle in a year: its own, or the general one
 * when it has none, without the designs not built yet. A year in which nothing
 * of either table is built keeps the faction's table whole.
 */
export function fieldedUnitTable(
  faction: string,
  year: number,
): IRandomAssignmentTable {
  const whole = getRAT(
    OWN_TABLES[faction] ?? BORROWED_TABLES[faction] ?? Faction.PIRATES,
    Era.CLAN_INVASION,
  );
  for (const table of [whole, getRAT(Faction.PIRATES, Era.CLAN_INVASION)]) {
    const entries = table.entries.filter(
      ({ introductionYear }) => (introductionYear ?? 0) <= year,
    );
    if (entries.length > 0) return { ...table, entries };
  }
  return whole;
}

/**
 * The faction's own table, in the years it describes it: from the first year of
 * the era it is written for through 3061. The Kurita and Steiner tables are
 * written for 2901 on but already hold a 3024 design, and the game has no later
 * ones, so they run on through the Clan Invasion. Outside those years, or for a
 * faction without a table, there is none.
 */
export function ownUnitTable(
  faction: string,
  year: number,
): IRandomAssignmentTable | undefined {
  const own = OWN_TABLES[faction];
  if (!own) return undefined;
  const table = getRAT(own, Era.CLAN_INVASION);
  const { startYear } = ERA_DEFINITIONS.find(({ era }) => era === table.era)!;
  return year >= startYear && year <= LAST_TABLE_YEAR ? table : undefined;
}
