/**
 * The unit table behind a faction a contract names: what that faction fields
 * against the player, and what a market sells in its name. Both come from
 * MegaMek's force generator (`factionForces.ts`), so both need its tables,
 * which `loadStarMap` fetches with the map.
 */
import type { IRATEntry } from '@/constants/scenario/rats/ratTypes';

import { factionForceEntries } from '@/constants/scenario/rats/factionForces';
import { factionCodesOf } from '@/lib/starmap/factionNames';

export interface IUnitTable {
  readonly entries: readonly IRATEntry[];
}

/** A name without a realm, such as Kell Hounds, stands for a mercenary. */
const MERCENARY = 'MERC';
const PIRATES = 'PIR';
/** For a campaign on a date before anything was built. */
const USUAL_YEAR = 3025;

const tableOf = (code: string, year: number): IUnitTable => ({
  entries: factionForceEntries(code, year),
});

/**
 * The table a faction fields in battle in a year; pirates' when no faction is
 * named, or when nothing of its own is built by then.
 */
export function fieldedUnitTable(faction: string, year: number): IUnitTable {
  const code = faction ? (factionCodesOf(faction)[0] ?? MERCENARY) : PIRATES;
  return (
    [tableOf(code, year), tableOf(PIRATES, year)].find(
      ({ entries }) => entries.length > 0,
    ) ?? tableOf(PIRATES, USUAL_YEAR)
  );
}

/** The table a market sells from in a faction's name; undefined without one. */
export function ownUnitTable(
  faction: string,
  year: number,
): IUnitTable | undefined {
  const [code] = factionCodesOf(faction);
  const table = code ? tableOf(code, year) : undefined;
  return table?.entries.length ? table : undefined;
}
