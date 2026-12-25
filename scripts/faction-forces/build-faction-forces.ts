/**
 * Turns the force generator's data into seed/faction-forces.json: for each
 * faction and data year, the share of every design in the table an ordinary
 * force of that faction draws from, salvage included.
 */
import {
  encodeShare,
  type FactionForcesDesignRow,
  type FactionForcesRow,
  type IFactionForcesFile,
} from '../../packages/engine/src/constants/scenario/rats/factionForcesFile';
import {
  createRatGenerator,
  type IRatFaction,
  type IRatSource,
  type IRatTable,
  type RatGenerator,
} from './rat-generator';

export interface IForceFaction {
  readonly code: string;
  /** What MekHQ draws for a faction the force generator has no record of. */
  readonly fallback: 'IS' | 'CLAN' | 'Periphery';
}

export interface IFactionForcesInput {
  readonly commit: string;
  readonly notice: readonly string[];
  readonly source: IRatSource;
  readonly factions: readonly IForceFaction[];
  readonly firstYear: number;
  readonly design: (unitId: string) => FactionForcesDesignRow;
}

/** A design stays in a faction's table only if it reaches this share once. */
const LEAST_PERCENT = 0.1;

/**
 * The equipment rating of an ordinary force, as MekHQ picks it
 * (RATGeneratorConnector.getFactionSpecificRating): 0 is the lowest. C for the
 * Inner Sphere; for a Clan the two steps higher that
 * ChaosEmployerForceRating.resolveEquipment gives an ordinary Clan enemy.
 */
function ratingOf(
  generator: RatGenerator,
  faction: IRatFaction,
): string | undefined {
  if (faction.ratingLevels.length === 1) return undefined;
  const system = generator.ratingSystem(faction);
  return system[Math.min(faction.clan ? 4 : 2, system.length - 1)];
}

const activeIn = (faction: IRatFaction, year: number): boolean =>
  !faction.yearsActive?.length ||
  faction.yearsActive.some(
    ({ start, end }) =>
      (start === undefined || start <= year) &&
      (end === undefined || end >= year),
  );

const sum = <T>(rows: readonly (readonly [T, number])[]): number =>
  rows.reduce((total, [, weight]) => total + weight, 0);

/**
 * Shares in percent by unit id. A salvage entry of generateTable stands for a
 * draw from that faction's table five years back (UnitTable.generateSalvage),
 * if it then exists and has units (UnitTable's constructor); its own salvage
 * is left out.
 */
export function sharesOf(
  generator: RatGenerator,
  faction: IRatFaction,
  year: number,
): ReadonlyMap<string, number> {
  const rating = ratingOf(generator, faction);
  const table = generator.generateTable(faction, year, rating);
  const others: [IRatTable, number][] = table.salvage.flatMap(
    ([from, weight]): [IRatTable, number][] => {
      if (!activeIn(from, year - 5)) return [];
      const theirs = generator.generateTable(from, year - 5, rating, faction);
      return theirs.units.length > 0 ? [[theirs, weight]] : [];
    },
  );
  const own = sum(table.units);
  const salvageAll = sum(table.salvage);
  const otherAll = sum(others);
  // UnitTable.generateUnit: salvage is drawn this whole percentage of times.
  let salvaged =
    otherAll > 0
      ? Math.floor((100 * salvageAll) / (salvageAll + own)) / 100
      : 0;
  if (own === 0 && otherAll > 0) salvaged = 1;

  const shares = new Map<string, number>();
  const add = (units: IRatTable['units'], part: number): void => {
    const total = sum(units);
    if (part <= 0 || total === 0) return;
    for (const [model, weight] of units) {
      shares.set(
        model.id,
        (shares.get(model.id) ?? 0) + (100 * part * weight) / total,
      );
    }
  };
  add(table.units, 1 - salvaged);
  for (const [theirs, weight] of others) {
    add(theirs.units, (salvaged * weight) / otherAll);
  }
  return shares;
}

export function buildFactionForces(
  input: IFactionForcesInput,
): IFactionForcesFile {
  const generator = createRatGenerator(input.source);
  // The data years from `firstYear` on, and the one before to lean on.
  const before = generator.years.filter((y) => y < input.firstYear).pop();
  const years = generator.years.filter(
    (y) => y === before || y >= input.firstYear,
  );

  /** RATGeneratorConnector.findOpForTable: an empty table takes a parent's. */
  function tableOf(
    faction: IRatFaction,
    year: number,
    depth = 0,
  ): ReadonlyMap<string, number> {
    let shares = sharesOf(generator, faction, year);
    for (const code of faction.parents) {
      if (shares.size > 0 || depth >= 10) break;
      const parent = generator.getFaction(code);
      if (parent) shares = tableOf(parent, year, depth + 1);
    }
    return shares;
  }

  /**
   * Whether the faction exists between the data years on either side of this
   * one, so that a year it exists in has a table on both sides. Outside those
   * years the loader holds the nearest.
   */
  const standsNear = (faction: IRatFaction, at: number): boolean =>
    !faction.yearsActive?.length ||
    faction.yearsActive.some(
      ({ start, end }) =>
        (start === undefined || start < (years[at + 1] ?? Infinity)) &&
        (end === undefined || end > (years[at - 1] ?? -Infinity)),
    );

  const depthOf = (faction: IRatFaction | undefined, depth = 0): number =>
    faction && faction.parents.length > 0 && depth < 10
      ? 1 +
        Math.min(
          ...faction.parents.map((code) =>
            depthOf(generator.getFaction(code), depth + 1),
          ),
        )
      : 0;
  // Parents first, and a table's own faction before those that borrow it, so
  // that an equal table points there.
  const wanted = input.factions
    .map((entry) => ({
      ...entry,
      record:
        generator.getFaction(entry.code) ??
        generator.getFaction(entry.fallback),
    }))
    .sort(
      (a, b) =>
        depthOf(a.record) - depthOf(b.record) ||
        Number(a.record?.key !== a.code) - Number(b.record?.key !== b.code) ||
        (a.code < b.code ? -1 : 1),
    );

  const tables: [string, Map<string, string[]>][] = [];
  const same = new Map<string, string>();
  const byContent = new Map<string, string>();
  const used = new Set<string>();
  for (const { code, record, fallback } of wanted) {
    if (!record) continue;
    const cells = new Map<string, number[]>();
    years.forEach((year, at) => {
      if (!standsNear(record, at)) return;
      for (const [id, share] of Array.from(tableOf(record, year))) {
        const row = cells.get(id) ?? years.map(() => 0);
        row[at] = share;
        cells.set(id, row);
      }
    });
    const rows = new Map<string, string[]>();
    for (const [id, shares] of Array.from(cells)) {
      if (Math.max(...shares) < LEAST_PERCENT) continue;
      rows.set(id, shares.map(encodeShare));
    }
    if (rows.size === 0) {
      // No ratings reach it and it has no parent; it holds systems all the
      // same, so it takes the general table.
      same.set(code, fallback);
      continue;
    }
    const content = JSON.stringify(
      Array.from(rows).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    );
    const twin = byContent.get(content);
    if (twin) {
      same.set(code, twin);
      continue;
    }
    byContent.set(content, code);
    tables.push([code, rows]);
    for (const id of Array.from(rows.keys())) used.add(id);
  }

  const ids = Array.from(used).sort();
  const indexOf = new Map(ids.map((id, index) => [id, index]));
  const factions: [string, string | FactionForcesRow[]][] = Array.from(same);
  for (const [code, rows] of tables) {
    factions.push([
      code,
      Array.from(rows, ([id, letters]): FactionForcesRow => {
        const text = letters.join('');
        const first = text.search(/[^.]/);
        return [
          indexOf.get(id) ?? 0,
          first,
          text.slice(first).replace(/\.+$/, ''),
        ];
      }).sort((a, b) => a[0] - b[0]),
    ]);
  }
  factions.sort((a, b) => (a[0] < b[0] ? -1 : 1));

  return {
    notice: input.notice,
    source: { 'mm-data': input.commit },
    years,
    designs: ids.map(input.design),
    factions: Object.fromEntries(factions),
  };
}
