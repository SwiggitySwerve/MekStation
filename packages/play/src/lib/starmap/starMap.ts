/**
 * The star map of the Inner Sphere, the Periphery and the Clans' worlds from
 * 2750 on, from MegaMek's data (seed/star-map.json, written by
 * scripts/star-map; CC BY-NC-SA 4.0, its notice is in the file).
 *
 * The file is large, so it is a download of its own: `loadStarMap` fetches it
 * once, and after that `starMap` answers at once. Whoever starts something
 * that needs the map loads it first.
 */
import type {
  HpgClass,
  IPlanetFacts,
  IStarSystem,
  PlanetaryRating,
  TechRating,
} from '@/types/starmap/StarSystem';

import { loadFactionForces } from '@/constants/scenario/rats/factionForces';
import {
  HiringHallLevel,
  HPG_CLASSES,
  PLANET_KINDS,
  PLANET_LIFE,
  PLANET_PUBLISHABLE,
} from '@/types/starmap/StarSystem';
import { itemAt } from '@/utils/indexed';

import type { IStarMapFile, StarMapBody, StarMapWorldRow } from './starMapFile';

import { createFactionData, type IFactionData } from './factionData';
import { createJumpGraph, type IJumpGraph } from './jumpGraph';
import { dayOf, valueOn } from './starMapFile';

/** A system before and after its owners changed. */
export interface IOwnerChange {
  readonly before: IStarSystem;
  readonly after: IStarSystem;
}

/** The HPG stations of a system on one day. */
export interface IHpgStation {
  /** The main planet's. */
  readonly planet: HpgClass;
  /** The best of any of the system's planets. */
  readonly system: HpgClass;
  /** Whether a book publishes what `planet` says. */
  readonly published: boolean;
}

export interface IStarMap extends IJumpGraph, IFactionData {
  /**
   * Every system somebody has discovered by `date`, abandoned ones included.
   * The two systems no source has (retired) are left out.
   */
  systemsOn(date: Date): readonly IStarSystem[];
  /**
   * The systems whose owners change on `date`: `before` as of the day before,
   * realm names included, `after` as of `date`. Left out are:
   * - a change dated 31 December: such entries are a yearly list, not days of
   *   conquest;
   * - one that takes back such an entry within 366 days of it;
   * - one after which the same codes, or realms of the same names, hold the
   *   system, abandoned and undiscovered counting as nobody;
   * - one that leaves the system undiscovered.
   * Nothing after `date` is read.
   */
  ownerChangesOn(date: Date): readonly IOwnerChange[];
  /**
   * The system `id` as of `from` and as of `to`, where the two have other
   * owners (same codes, or realms of the same names, are one owner). What
   * happened between the two days is not read.
   */
  ownerChangeBetween(
    id: string,
    from: Date,
    to: Date,
  ): IOwnerChange | undefined;
  /** The system with this id, retired and undiscovered ones included. */
  findSystem(id: string, date: Date): IStarSystem | undefined;
  /** Whether every faction that holds the system on `date` is a Clan. */
  isClanOnly(id: string, date: Date): boolean;
  /**
   * The id of a system named by id or by any name it has had or will have;
   * contracts save the name.
   */
  resolveId(idOrName: string): string | undefined;
  /**
   * The people of all planets of the system with this id; undefined where
   * nobody recorded any. `findSystem` counts the main planet only.
   */
  systemPopulationOn(id: string, date: Date): number | undefined;
  /** The facts of the main planet of the system with this id. */
  planetOn(id: string, date: Date): IPlanetFacts;
  /**
   * The year from which the system has stood abandoned on `date`; undefined
   * while somebody owns it or nobody has discovered it.
   */
  abandonedSince(id: string, date: Date): number | undefined;
  /** The best hiring hall of any planet of the system with this id. */
  hiringHallOn(id: string, date: Date): HiringHallLevel;
  /** The HPG stations of the system with this id. */
  hpgOn(id: string, date: Date): IHpgStation;
}

/** `day`, as a timeline writes it, in milliseconds. */
const timeOf = (day: number): number =>
  Date.UTC(
    Math.floor(day / 10_000),
    (Math.floor(day / 100) % 100) - 1,
    day % 100,
  );
const DAY_MS = 86_400_000;
/** A change back to before a yearly entry is older news no longer than this. */
const RESTATED_WITHIN_MS = 366 * DAY_MS;

/** Whether the same codes, or realms of the same names, hold both. */
function isSameOwner(before: IStarSystem, after: IStarSystem): boolean {
  const held = ({ factionCodes, faction }: IStarSystem) => {
    const names = faction.split(' / ');
    const realms = factionCodes.flatMap((code, index) =>
      code === 'ABN' || code === 'UND'
        ? []
        : [{ code, name: itemAt(names, index) }],
    );
    // Two codes can be one realm, so each name counts once.
    return [realms.map(({ code }) => code), realms.map(({ name }) => name)].map(
      (list) => [...new Set(list)].sort().join(' / '),
    );
  };
  const [codes, names] = held(before);
  const [newCodes, newNames] = held(after);
  return codes === newCodes || names === newNames;
}

const ABANDONED_COLOR = '#64748b';
/** Below this a colour is lost on the map's dark background. */
const MIN_LUMINANCE = 0.14;

let loaded: IStarMap | undefined;
let loading: Promise<IStarMap> | undefined;

/**
 * Fetches the map once, and with it the tables of what each faction fields:
 * a campaign's battles and markets need both. A failed fetch is tried again on
 * the next call.
 */
export function loadStarMap(): Promise<IStarMap> {
  loading ??= Promise.all([
    import('./seed/star-map.json'),
    loadFactionForces(),
  ]).then(
    ([file]) => {
      loaded = createStarMap(file.default as unknown as IStarMapFile);
      return loaded;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

export function isStarMapLoaded(): boolean {
  return loaded !== undefined;
}

export function starMap(): IStarMap {
  if (!loaded) {
    // A game master's preview can show this; in code, loadStarMap comes first.
    throw new Error('The star map is not loaded yet. Try again in a moment.');
  }
  return loaded;
}

/**
 * What the system a campaign saved as `saved` (a name or an id) is called on
 * `date`. `saved` itself for one the map does not know, and while the map is
 * not loaded.
 */
export function systemNameOn(saved: string, date: Date): string {
  const id = loaded?.resolveId(saved);
  return (id && loaded?.findSystem(id, date)?.name) || saved;
}

/** `color` mixed with white until it shows on a dark map. */
function readable(color: string): string {
  let rgb = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
  const luminance = (): number =>
    rgb.reduce(
      (sum, part, index) =>
        sum + (part / 255) ** 2.2 * itemAt([0.2126, 0.7152, 0.0722], index),
      0,
    );
  while (luminance() < MIN_LUMINANCE) {
    rgb = rgb.map((part) => Math.round(part + (255 - part) * 0.1));
  }
  return `#${rgb.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function techRating(letter: string): TechRating {
  if (letter === 'R') return 'Regressed';
  return letter === 'V' ? 'Advanced' : (letter as PlanetaryRating);
}

/**
 * The facts of `body` that are recorded, and in `unpublished` the facts no book
 * publishes: those with a value here or in `known`, and pressure and taint with
 * or without one. A missing pressure is standard or, for a few worlds, not
 * recorded; a missing taint is breathable air, no air at all or not recorded.
 */
function bodyFacts(
  body: StarMapBody | undefined,
  known: IPlanetFacts,
): IPlanetFacts {
  if (!body) return {};
  const [celsius, water, life, kind, published] = body;
  const facts: IPlanetFacts = {
    ...(celsius !== null && { celsius }),
    ...(water !== null && { water }),
    ...(life !== null && { life: itemAt(PLANET_LIFE, life) }),
    kind: itemAt(PLANET_KINDS, kind),
  };
  const all = { ...known, ...facts };
  const unpublished = PLANET_PUBLISHABLE.filter(
    (fact, bit) =>
      (fact === 'pressure' || fact === 'taint'
        ? !all.airUnrecorded
        : all[fact] !== undefined) && !(published & (1 << bit)),
  );
  return { ...facts, ...(unpublished.length > 0 && { unpublished }) };
}

function createStarMap(file: IStarMapFile): IStarMap {
  const rowById = new Map(file.worlds.map((row) => [row[0], row]));
  const hallsById = new Map(file.halls);
  const hpgById = new Map(
    file.hpg.map(([id, planet, system]) => [id, { planet, system }]),
  );
  const idByName = new Map<string, string>();
  for (const [id, name, sourceName] of file.worlds) {
    if (typeof sourceName === 'string') idByName.set(sourceName, id);
    idByName.set(name, id);
  }
  const totalsById = new Map(file.totals);
  const namesById = new Map(file.names);
  // A later or earlier name never takes another system's own name.
  for (const [id, names] of file.names) {
    for (const name of names) {
      if (typeof name === 'string' && !idByName.has(name))
        idByName.set(name, id);
    }
  }
  const nameOn = ([id, name]: StarMapWorldRow, day: number): string =>
    valueOn<string>(namesById.get(id) ?? [], day) ?? name;
  const colors = file.factions.map(([, , color, kind]) =>
    kind === 'nobody' ? ABANDONED_COLOR : readable(color),
  );
  const isUndiscovered = (owner: number): boolean =>
    itemAt(file.owners, owner).every(
      (index) => itemAt(file.factions, index)[0] === 'UND',
    );

  /** The owners' names and marks, worked out once for each owner and year. */
  type Owner = Pick<
    IStarSystem,
    | 'faction'
    | 'factionCodes'
    | 'color'
    | 'ownerColors'
    | 'isClan'
    | 'isAbandoned'
  > & { readonly capitals: readonly (string | undefined)[] };
  const ownersByYear = new Map<number, Owner[]>();
  const ownerIn = (year: number, owner: number | undefined): Owner => {
    let owners = ownersByYear.get(year);
    if (!owners) {
      owners = file.owners.map((indexes) => {
        const factions = indexes.map((index) => itemAt(file.factions, index));
        return {
          faction: factions
            .map(
              ([, name, , , changes]) =>
                changes.findLast(([since]) => since <= year)?.[1] ?? name,
            )
            .join(' / '),
          factionCodes: factions.map(([code]) => code),
          color: itemAt(colors, itemAt(indexes, 0)),
          ownerColors: indexes.map((index) => itemAt(colors, index)),
          isClan: factions.some(([, , , kind]) => kind === 'clan'),
          isAbandoned: factions.every(([, , , kind]) => kind === 'nobody'),
          capitals: factions.map(
            ([, , , , , capitals]) =>
              capitals.findLast(([since]) => since <= year)?.[1],
          ),
        };
      });
      ownersByYear.set(year, owners);
    }
    return owner === undefined
      ? {
          faction: 'Undiscovered',
          factionCodes: [],
          color: ABANDONED_COLOR,
          ownerColors: [ABANDONED_COLOR],
          isClan: false,
          isAbandoned: true,
          capitals: [],
        }
      : itemAt(owners, owner);
  };
  const yearOf = (day: number): number => Math.floor(day / 10_000);
  const systemOf = (row: StarMapWorldRow, day: number): IStarSystem => {
    const [id, ownName, , x, y, , owners, , population] = row;
    const { capitals, ...owner } = ownerIn(yearOf(day), valueOn(owners, day));
    const name = nameOn(row, day);
    const otherNames = [
      ...new Set([ownName, ...(namesById.get(id) ?? [])]),
    ].filter(
      (other): other is string => typeof other === 'string' && other !== name,
    );
    return {
      id,
      name,
      ...(otherNames.length > 0 && { otherNames }),
      position: { x, y: -y },
      ...owner,
      isCapital: !owner.isAbandoned && capitals.includes(id),
      population: valueOn(population, day),
    };
  };

  /**
   * Whether `systemsOn` answers the same for both days: every system has the
   * same owner, population and name, and no new year changes a realm's name or
   * a capital.
   */
  const isSameMap = (from: number, to: number): boolean =>
    yearOf(from) === yearOf(to) &&
    file.worlds.every(
      ([, , , , , , owners, , population]) =>
        valueOn(owners, from) === valueOn(owners, to) &&
        valueOn(population, from) === valueOn(population, to),
    ) &&
    file.names.every(
      ([, names]) =>
        valueOn<string>(names, from) === valueOn<string>(names, to),
    );

  let shown: { day: number; systems: readonly IStarSystem[] } | undefined;
  return {
    ...createJumpGraph(file, nameOn),
    ...createFactionData(file),
    systemsOn(date) {
      const day = dayOf(date);
      // The same list again: the realms' outlines are kept by it.
      if (shown && shown.day !== day && isSameMap(shown.day, day)) {
        shown = { ...shown, day };
      }
      if (shown?.day !== day) {
        const systems = file.worlds
          .filter(([, , sourceName, , , , owners]) => {
            const owner = valueOn(owners, day);
            return (
              sourceName !== -1 && owner !== undefined && !isUndiscovered(owner)
            );
          })
          .map((row) => systemOf(row, day));
        shown = { day, systems };
      }
      return shown.systems;
    },
    ownerChangesOn(date) {
      const day = dayOf(date);
      if (day % 10_000 === 1231) return [];
      const dayBefore = dayOf(new Date(timeOf(day) - DAY_MS));
      return file.worlds.flatMap((row) => {
        const [, , sourceName, , , , owners] = row;
        // Days at even places, the owner from that day after each.
        const at = owners.findIndex((value, i) => i % 2 === 0 && value === day);
        const owner = owners[at + 1];
        if (at < 0 || sourceName === -1 || owner === undefined) return [];
        const previous = owners[at - 2] ?? 0;
        const restates =
          previous % 10_000 === 1231 &&
          owners[at - 3] === owner &&
          timeOf(day) - timeOf(previous) <= RESTATED_WITHIN_MS;
        if (restates || isUndiscovered(owner)) return [];
        const before = systemOf(row, dayBefore);
        const after = systemOf(row, day);
        return isSameOwner(before, after) ? [] : [{ before, after }];
      });
    },
    ownerChangeBetween(id, from, to) {
      const row = rowById.get(id);
      if (!row) return undefined;
      const before = systemOf(row, dayOf(from));
      const after = systemOf(row, dayOf(to));
      return isSameOwner(before, after) ? undefined : { before, after };
    },
    findSystem(id, date) {
      const row = rowById.get(id);
      return row && systemOf(row, dayOf(date));
    },
    isClanOnly(id, date) {
      const row = rowById.get(id);
      const owner = row && valueOn(row[6], dayOf(date));
      return (
        owner !== undefined &&
        itemAt(file.owners, owner).every(
          (index) => itemAt(file.factions, index)[3] === 'clan',
        )
      );
    },
    hiringHallOn: (id, date) =>
      valueOn(hallsById.get(id) ?? [], dayOf(date)) ?? HiringHallLevel.NONE,
    hpgOn(id, date) {
      const day = dayOf(date);
      const stations = hpgById.get(id);
      const code = valueOn(stations?.planet ?? [], day) ?? 0;
      const planet = itemAt(HPG_CLASSES, Math.floor(code / 2));
      return {
        planet,
        system: stations?.system
          ? itemAt(HPG_CLASSES, valueOn(stations.system, day) ?? 0)
          : planet,
        published: code % 2 === 1,
      };
    },
    resolveId: (idOrName) =>
      rowById.has(idOrName) ? idOrName : idByName.get(idOrName),
    systemPopulationOn(id, date) {
      const people = totalsById.get(id) ?? rowById.get(id)?.[8];
      return people && valueOn(people, dayOf(date));
    },
    planetOn(id, date) {
      const row = rowById.get(id);
      if (!row) return {};
      const rating = valueOn(row[7], dayOf(date));
      const letters = rating === undefined ? undefined : file.ratings[rating];
      // 0 is ordinary air, a pressure of null air nobody recorded. A row ends
      // before it where the source has no planet, so nobody recorded any.
      const [pressure = 'standard', taint, temperature] =
        (row[11] ?? [null]) || [];
      const facts: IPlanetFacts = {
        ...(row[5] ? { gravity: row[5] } : {}),
        ...(pressure === null && { airUnrecorded: true }),
        ...(pressure === null || pressure === 'standard' ? {} : { pressure }),
        ...(taint && { taint }),
        ...(temperature !== undefined && { temperature }),
        ...(letters
          ? {
              ratings: {
                tech: techRating(letters.charAt(0)),
                industry: letters[1] as PlanetaryRating,
                output: letters[2] as PlanetaryRating,
              },
              materials: letters[3] as PlanetaryRating,
              farming: letters[4] as PlanetaryRating,
            }
          : {}),
      };
      return { ...facts, ...bodyFacts(row[12], facts) };
    },
    abandonedSince(id, date) {
      const owners = rowById.get(id)?.[6] ?? [];
      const day = dayOf(date);
      let since: number | undefined;
      for (let i = 0; i < owners.length && itemAt(owners, i) <= day; i += 2) {
        const isAbandonedRun = itemAt(file.owners, itemAt(owners, i + 1)).every(
          (index) => itemAt(file.factions, index)[0] === 'ABN',
        );
        // A second abandoned entry in a row keeps the first one's year.
        since = isAbandonedRun
          ? (since ?? yearOf(itemAt(owners, i)))
          : undefined;
      }
      return since;
    },
  };
}
