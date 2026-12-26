/**
 * Turns the force generator's data into the files of seed/: for each
 * faction and data year, the share of every design in the table a force of that
 * faction draws from, salvage included. faction-forces.json holds an ordinary
 * force, faction-forces-rated.json what differs from it for each equipment
 * rating; the vehicles and the troops they carry have both in one file.
 */
import {
  encodeShare,
  type FactionForcesDesignRow,
  type FactionForcesRow,
  type IFactionForcesFile,
  type IFactionForcesTables,
  type IRatedForcesFile,
  type IWholeForcesFile,
} from '../../packages/engine/src/constants/scenario/rats/factionForcesFile';
import {
  createRatGenerator,
  type IRatFaction,
  type IRatModel,
  type IRatSource,
  type IRatTable,
  type RatGenerator,
} from './rat-generator';

export interface IForceFaction {
  readonly code: string;
  /** What MekHQ draws for a faction the force generator has no record of. */
  readonly fallback: 'IS' | 'CLAN' | 'Periphery';
  /** No enemy of this faction is rated lower, so lower ratings get no table. */
  readonly leastRating: number;
}

export interface IFactionForcesInput {
  readonly commit: string;
  readonly notice: readonly string[];
  readonly source: IRatSource;
  readonly factions: readonly IForceFaction[];
  readonly firstYear: number;
  readonly design: (unitId: string) => FactionForcesDesignRow;
  /** The weight classes of its units, `MECH_WEIGHTS` unless named. */
  readonly classWeights?: readonly number[];
}

/** A design stays in a faction's table only if it reaches this share once. */
const LEAST_PERCENT = 0.1;

/** Equipment ratings with a table, F to A; an A* force draws from A's. */
const RATINGS = [0, 1, 2, 3, 4];

/**
 * The faction's own name for an equipment rating, as MekHQ picks it
 * (RATGeneratorConnector.getFactionSpecificRating): 0 is the lowest. Without a
 * rating the force is an ordinary one: C for the Inner Sphere; for a Clan the
 * two steps higher that ChaosEmployerForceRating.resolveEquipment gives an
 * ordinary Clan enemy.
 */
function ratingOf(
  generator: RatGenerator,
  faction: IRatFaction,
  rating = faction.clan ? 4 : 2,
): string | undefined {
  if (faction.ratingLevels.length === 1) return undefined;
  const system = generator.ratingSystem(faction);
  return system[Math.min(rating, system.length - 1)];
}

const activeIn = (faction: IRatFaction, year: number): boolean =>
  !faction.yearsActive?.length ||
  faction.yearsActive.some(
    ({ start, end }) =>
      (start === undefined || start <= year) &&
      (end === undefined || end >= year),
  );

const drawn = (model: IRatModel): boolean => !model.neverDrawn;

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
  equipment?: number,
): ReadonlyMap<string, number> {
  const rating = ratingOf(generator, faction, equipment);
  const table = generator.generateTable(faction, year, rating);
  const others: [IRatTable, number][] = table.salvage.flatMap(
    ([from, weight]): [IRatTable, number][] => {
      if (!activeIn(from, year - 5)) return [];
      const theirs = generator.generateTable(from, year - 5, rating, faction);
      return theirs.units.some(([model]) => drawn(model))
        ? [[theirs, weight]]
        : [];
    },
  );
  const own = sum(table.units.filter(([model]) => drawn(model)));
  const salvageAll = sum(table.salvage);
  const otherAll = sum(others);
  // UnitTable.generateUnit: salvage is drawn this whole percentage of times.
  let salvaged =
    otherAll > 0
      ? Math.floor((100 * salvageAll) / (salvageAll + own)) / 100
      : 0;
  if (own === 0 && otherAll > 0) salvaged = 1;

  const shares = new Map<string, number>();
  const add = (all: IRatTable['units'], part: number): void => {
    const units = all.filter(([model]) => drawn(model));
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

export function buildFactionForces(input: IFactionForcesInput): {
  readonly ordinary: IFactionForcesFile;
  readonly rated: IRatedForcesFile;
  /** Both in one file. */
  readonly whole: IWholeForcesFile;
} {
  const generator = createRatGenerator(input.source, input.classWeights);
  // The data years from `firstYear` on, and the one before to lean on.
  const before = generator.years.filter((y) => y < input.firstYear).pop();
  const years = generator.years.filter(
    (y) => y === before || y >= input.firstYear,
  );

  // One rating's name often serves several, and a parent several children.
  const known = new Map<string, ReadonlyMap<string, number>>();
  const sharesOnce = (
    faction: IRatFaction,
    year: number,
    rating?: number,
  ): ReadonlyMap<string, number> => {
    const key = [
      faction.key,
      year,
      ratingOf(generator, faction, rating),
    ].join();
    const shares = known.get(key) ?? sharesOf(generator, faction, year, rating);
    known.set(key, shares);
    return shares;
  };

  /** RATGeneratorConnector.findOpForTable: an empty table takes a parent's. */
  function tableOf(
    faction: IRatFaction,
    year: number,
    rating?: number,
    depth = 0,
  ): ReadonlyMap<string, number> {
    let shares = sharesOnce(faction, year, rating);
    for (const code of faction.parents) {
      if (shares.size > 0 || depth >= 10) break;
      const parent = generator.getFaction(code);
      if (parent) shares = tableOf(parent, year, rating, depth + 1);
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

  type Rows = ReadonlyMap<string, string[]>;
  function rowsOf(record: IRatFaction, rating?: number): Rows {
    const cells = new Map<string, number[]>();
    years.forEach((year, at) => {
      if (!standsNear(record, at)) return;
      for (const [id, share] of Array.from(tableOf(record, year, rating))) {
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
    return rows;
  }
  const contentOf = (rows: Rows): string =>
    JSON.stringify(Array.from(rows).sort((a, b) => (a[0] < b[0] ? -1 : 1)));

  /** The tables of one rating; `leaveOut` drops a faction's by its content. */
  function tablesOf(
    rating?: number,
    leaveOut?: (code: string, content: string) => boolean,
  ): ReadonlyMap<string, string | Rows> {
    const tables = new Map<string, string | Rows>();
    const byContent = new Map<string, string>();
    for (const { code, record, fallback, leastRating } of wanted) {
      if (!record || (rating !== undefined && rating < leastRating)) continue;
      const rows = rowsOf(record, rating);
      const content = contentOf(rows);
      if (leaveOut?.(code, content)) continue;
      if (rows.size === 0) {
        // No ratings reach it and it has no parent; it holds systems all the
        // same, so it takes the general table. An empty general one stays empty.
        tables.set(code, code === fallback ? rows : fallback);
        continue;
      }
      const twin = byContent.get(content);
      if (!twin) byContent.set(content, code);
      tables.set(code, twin ?? rows);
    }
    return tables;
  }

  /** The tables under the numbers of the designs they name between them. */
  function written(
    all: readonly ReadonlyMap<string, string | Rows>[],
  ): readonly [
    designs: readonly FactionForcesDesignRow[],
    tables: readonly IFactionForcesTables[],
  ] {
    const ids = Array.from(
      new Set(
        all.flatMap((tables) =>
          Array.from(tables.values()).flatMap((rows) =>
            typeof rows === 'string' ? [] : Array.from(rows.keys()),
          ),
        ),
      ),
    ).sort();
    const indexOf = new Map(ids.map((id, index) => [id, index]));
    const row = ([id, letters]: [string, string[]]): FactionForcesRow => {
      const text = letters.join('');
      const first = text.search(/[^.]/);
      return [
        indexOf.get(id) ?? 0,
        first,
        text.slice(first).replace(/\.+$/, ''),
      ];
    };
    return [
      ids.map(input.design),
      all.map((tables) =>
        Object.fromEntries(
          Array.from(tables, ([code, rows]) => [
            code,
            typeof rows === 'string'
              ? rows
              : Array.from(rows, row).sort((a, b) => a[0] - b[0]),
          ]).sort(([a], [b]) => (a! < b! ? -1 : 1)),
        ),
      ),
    ];
  }

  const ordinary = tablesOf();
  const ordinaryContent = new Map(
    Array.from(ordinary, ([code, rows]) => {
      const own = typeof rows === 'string' ? ordinary.get(rows) : rows;
      return [code, typeof own === 'object' ? contentOf(own) : ''];
    }),
  );
  const rated = RATINGS.map((rating) =>
    tablesOf(
      rating,
      (code, content) =>
        content === '[]' || content === ordinaryContent.get(code),
    ),
  );
  const head = {
    notice: input.notice,
    source: { 'mm-data': input.commit },
    years,
  };
  const [designs, [factions]] = written([ordinary]);
  const [ratedDesigns, ratings] = written(rated);
  const [allDesigns, [plain, ...others]] = written([ordinary, ...rated]);
  return {
    ordinary: { ...head, designs, factions: factions! },
    rated: { ...head, designs: ratedDesigns, ratings },
    whole: {
      ...head,
      designs: allDesigns,
      factions: plain!,
      ratings: others,
    },
  };
}
