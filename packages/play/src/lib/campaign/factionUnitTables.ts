/**
 * The unit table behind a faction a contract names: what that faction fields
 * against the player, and what a market sells in its name.
 */
import type {
  IRandomAssignmentTable,
  IRATEntry,
} from '@/constants/scenario/rats/ratTypes';

import { Faction, getRAT } from '@/constants/scenario/rats';
import { UnitTypeCategory } from '@/constants/scenario/rats/ratTypes';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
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

/** No faction table holds a design this late; the enemy gets general ones. */
const FIRST_LATER_YEAR = LAST_TABLE_YEAR + 1;

/** As often as a middling entry of the faction tables. */
const LATER_WEIGHT = 12;

/**
 * Chassis, tonnage and calculated Battle Value of the general 'Mechs built from
 * 3062 (`UNIT_MARKET_DESIGNS`); a test compares each with the unit catalog.
 */
const LATER_STATS: Readonly<Record<string, readonly [string, number, number]>> =
  {
    'argus-ags-4d': ['Argus', 60, 1638],
    'templar-tlr1-o': ['Templar', 85, 2045],
    'hellspawn-hsn-7d': ['Hellspawn', 45, 1220],
    'tessen-tsn-c3': ['Tessen', 50, 1234],
    'centurion-cn9-d5': ['Centurion', 50, 1738],
    'uziel-uzl-2s': ['Uziel', 50, 1352],
    'osiris-osr-3d': ['Osiris', 30, 1138],
    'fafnir-fnr-5': ['Fafnir', 100, 2636],
    'rifleman-rfl-8d': ['Rifleman', 60, 1777],
    'locust-lct-5m': ['Locust', 20, 719],
    'griffin-grf-6s': ['Griffin', 55, 1781],
    'warhammer-whm-8d': ['Warhammer', 70, 1744],
    'shadow-hawk-shd-9d': ['Shadow Hawk', 55, 1313],
    'warlord-blr-2g': ['Warlord', 80, 2033],
    'legionnaire-lgn-2d': ['Legionnaire', 50, 1386],
    'shockwave-skw-2f': ['Shockwave', 50, 1453],
    'mad-cat-mk-ii-unknown': ['Mad Cat Mk II', 90, 3135],
    'bear-cub-unknown': ['Bear Cub', 25, 1052],
  };

/** The general 'Mechs of one tech base built from 3062 to `year`. */
function laterDesigns(clan: boolean, year: number): readonly IRATEntry[] {
  return UNIT_MARKET_DESIGNS.flatMap((design) => {
    const stats = LATER_STATS[design.id];
    if (!stats || design.clan !== clan || design.year > year) return [];
    const [chassis, tonnage, bv] = stats;
    return {
      sourceUnitId: design.id,
      chassis,
      variant: design.variant,
      designation: design.name,
      bv,
      tonnage,
      unitType: UnitTypeCategory.BattleMech,
      weight: LATER_WEIGHT,
      introductionYear: design.year,
    };
  });
}

/**
 * The table a faction fields in battle in a year: its own, or the general one
 * when it has none, without the designs not built yet. From 3062 the general
 * designs of its tech base built by then are added. A year in which nothing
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
    if (entries.length === 0) continue;
    if (year < FIRST_LATER_YEAR) return { ...table, entries };
    const clan = whole.faction === Faction.CLAN_WOLF;
    const all = [...entries, ...laterDesigns(clan, year)];
    return {
      ...table,
      entries: all,
      totalWeight: all.reduce((sum, { weight }) => sum + weight, 0),
    };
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
