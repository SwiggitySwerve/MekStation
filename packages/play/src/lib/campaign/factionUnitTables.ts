/**
 * The unit table behind a faction a contract names: what that faction fields
 * against the player, and what a market sells in its name. Both come from
 * MegaMek's force generator (`factionForces.ts`), so both need its tables,
 * which `loadStarMap` fetches with the map.
 */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';

import {
  factionAircraftEntries,
  factionForceEntries,
  factionVehicleEntries,
} from '@/constants/scenario/rats/factionForces';
import { factionCodesOf } from '@/lib/starmap/factionNames';

export interface IUnitTable {
  readonly entries: readonly IRATEntry[];
}

/** First entry on ties, so seeded forces keep the table's order. */
export function lowestBattleValue(entries: readonly IRATEntry[]): IRATEntry {
  return entries.reduce((a, b) => (b.bv < a.bv ? b : a));
}

/** A name without a realm, such as Kell Hounds, stands for a mercenary. */
const MERCENARY = 'MERC';
const PIRATES = 'PIR';
/** For a campaign on a date before anything was built. */
const USUAL_YEAR = 3025;

const tableOf = (code: string, year: number, rating?: number): IUnitTable => ({
  entries: factionForceEntries(code, year, rating),
});

/** The table's code of a faction a contract names. */
const fieldedCode = (faction: string): string =>
  faction ? (factionCodesOf(faction)[0] ?? MERCENARY) : PIRATES;

/**
 * The table a faction fields in battle in a year; pirates' when no faction is
 * named, or when nothing of its own is built by then. `rating` is how well the
 * force is equipped (`contractEnemyEquipment`), an ordinary one without it.
 */
export function fieldedUnitTable(
  faction: string,
  year: number,
  rating?: number,
): IUnitTable {
  const code = fieldedCode(faction);
  return (
    [tableOf(code, year, rating), tableOf(PIRATES, year, rating)].find(
      ({ entries }) => entries.length > 0,
    ) ?? tableOf(PIRATES, USUAL_YEAR, rating)
  );
}

/**
 * The same for its vehicles or the troops in them, which it may have none of
 * (loadVehicleForces).
 */
export const fieldedVehicleTable = (
  faction: string,
  year: number,
  rating?: number,
  kind?: Parameters<typeof factionVehicleEntries>[3],
): IUnitTable => ({
  entries: factionVehicleEntries(fieldedCode(faction), year, rating, kind),
});

/** The same for its aircraft (loadAircraftForces). */
export const fieldedAircraftTable = (
  faction: string,
  year: number,
  rating?: number,
): IUnitTable => ({
  entries: factionAircraftEntries(fieldedCode(faction), year, rating),
});

/** The table a market sells from in a faction's name; undefined without one. */
export function ownUnitTable(
  faction: string,
  year: number,
): IUnitTable | undefined {
  const [code] = factionCodesOf(faction);
  const table = code ? tableOf(code, year) : undefined;
  return table?.entries.length ? table : undefined;
}
