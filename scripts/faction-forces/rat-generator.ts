/**
 * MegaMek's force generator table (ratgenerator at 48fcb2f64) for one
 * kind of unit, with no roles and no network. "RG" below is RATGenerator.java, "FR"
 * FactionRecord.java, "AR" AvailabilityRating.java, "CR" ChassisRecord.java and
 * "AU" AbstractUnitRecord.java.
 */

import { VEHICLE_WEIGHT_CLASS_LIMITS } from '../../packages/engine/src/utils/construction/vehicle/weightClass';

export interface IRatFaction {
  readonly key: string;
  readonly clan: boolean;
  readonly ratingLevels: readonly string[];
  /** The factions it falls back on, nearest first. */
  readonly parents: readonly string[];
  /** Codes it was also known by, and from which year. */
  readonly aliases?: readonly (readonly [year: number, code: string])[];
  readonly yearsActive?: readonly {
    readonly start?: number;
    readonly end?: number;
  }[];
}

/** One faction's block of an era file. Lists run from the lowest rating up. */
export interface IRatEraFaction {
  readonly pctOmni?: readonly number[];
  readonly pctClan?: readonly number[];
  readonly pctSL?: readonly number[];
  readonly omniMargin?: number;
  readonly techMargin?: number;
  readonly upgradeMargin?: number;
  readonly salvagePct?: number;
  readonly salvage?: Readonly<Record<string, number>>;
  /** Light, medium, heavy, assault. */
  readonly weightDistribution?: readonly number[];
}

export interface IRatModel {
  /** Our unit id. */
  readonly id: string;
  readonly introYear: number;
  readonly tonnage: number;
  /** Clan tech base, or Clan parts on an Inner Sphere base. */
  readonly clanOrMixed: boolean;
  /** Star League or later technology on a unit that is not Clan. */
  readonly starLeague: boolean;
  /**
   * It has its weight in the table and is never drawn: a trailer, or troops too
   * heavy for every vehicle.
   */
  readonly neverDrawn?: boolean;
}

export interface IRatChassis {
  readonly name: string;
  readonly omni?: string;
  /** Availability codes; left out when the era file gives none. */
  readonly availability?: string;
  readonly models: readonly {
    readonly model: IRatModel;
    readonly availability?: string;
    /** The role tags the era file gives it, comma separated. */
    readonly roles?: string;
  }[];
}

export interface IRatEra {
  readonly year: number;
  readonly factions: Readonly<Record<string, IRatEraFaction>>;
  readonly chassis: readonly IRatChassis[];
}

export interface IRatSource {
  readonly factions: readonly IRatFaction[];
  readonly eras: readonly IRatEra[];
}

export interface IRatTable {
  readonly units: readonly (readonly [IRatModel, number])[];
  /** Weights for drawing from another faction's table instead. */
  readonly salvage: readonly (readonly [IRatFaction, number])[];
}

interface IRating {
  readonly faction: string;
  availability: number;
  /** +1 for "+", -1 for "-". */
  adjustment: number;
  readonly startYear: number;
  /** Values by rating name, for "!" codes. */
  readonly byName: ReadonlyMap<string, number>;
  byLevel: ReadonlyMap<number, number>;
}

interface IChassisRecord {
  introYear: number;
  omni: boolean;
  readonly models: Map<string, IRatModel>;
}

type Ratings = Map<string, Map<string, IRating>>;

/** AR:97-170. */
function parseRating(code: string, era: number): IRating {
  const byName = new Map<string, number>();
  const rating: IRating = {
    faction: 'General',
    availability: 0,
    adjustment: 0,
    startYear: era,
    byName,
    byLevel: new Map(),
  };
  if (code.includes('!')) {
    const [faction = '', ...levels] = code.split('!');
    for (const level of levels) {
      const [name = '', value] = level.split(':');
      byName.set(name, Number.parseInt(value ?? '', 10) || 0);
    }
    return { ...rating, faction, availability: Math.max(...byName.values()) };
  }
  const [faction = '', value, start, extra] = code.split(':');
  if (value === undefined || extra !== undefined) return rating;
  return {
    ...rating,
    faction,
    adjustment: (value.endsWith('+') ? 1 : 0) - (value.endsWith('-') ? 1 : 0),
    availability: Number.parseInt(value.replace(/[+-]/g, ''), 10) || 0,
    startYear: start === undefined ? era : Number.parseInt(start, 10),
  };
}

const hasLevels = (rating: IRating): boolean =>
  Array.from(rating.byName.values()).some((value) => value > 0);

/** AR:464. */
const weightOf = (availability: number): number =>
  Math.pow(2, availability / 2);

/** RG interpolate(): a straight line, a missing end counting as zero. */
function interpolate(
  a: number | undefined,
  b: number | undefined,
  from: number,
  to: number,
  now: number,
): number | undefined {
  if (a === undefined && b === undefined) return undefined;
  const start = a ?? 0;
  if (from === to) return start;
  return start + (((b ?? 0) - start) * (now - from)) / (to - from);
}

const clamp = (value: number, low: number, high: number): number =>
  Math.min(Math.max(value, low), high);

/** AU:74-94 and AR:227-239. */
function calcAvailability(
  rating: IRating,
  level: number,
  levels: number,
  year: number,
  introYear: number,
): number {
  let value = rating.availability;
  if (hasLevels(rating)) {
    if (level >= 0) value = rating.byLevel.get(level) ?? 0;
  } else if (rating.adjustment !== 0 && level >= 0) {
    value -= rating.adjustment > 0 ? levels - 1 - level : level;
  }
  if (year === introYear - 1) value -= 2;
  if (year === introYear) value -= 1;
  return Math.max(value, 0);
}

/**
 * The heaviest of each weight class: ultra-light, light, medium, heavy and
 * assault. No vehicle is ultra-light (EntityWeightClass.java:78-79).
 */
export const MECH_WEIGHTS = [19, 35, 55, 75, 100];
export const VEHICLE_WEIGHTS = [
  0,
  ...VEHICLE_WEIGHT_CLASS_LIMITS.map(([heaviest]) => heaviest),
];
/** No aircraft is ultra-light either, and none is above heavy (:100). */
export const AIRCRAFT_WEIGHTS = [0, 45, 70, 100];
/** Infantry has no weight classes: all of it is in the first. */
export const TROOP_WEIGHTS = [0];

/** Light to assault: what an ordinary force draws from. */
const WEIGHT_CLASSES = [1, 2, 3, 4];

type Shares = Map<IRatModel, number>;
type Tech = 'pctOmni' | 'pctClan' | 'pctSL';

export function createRatGenerator(
  source: IRatSource,
  classWeights: readonly number[] = MECH_WEIGHTS,
) {
  /** 0 ultra-light, 1 light, 2 medium, 3 heavy, 4 assault, 5 superheavy. */
  const weightClassOf = (tonnage: number): number =>
    classWeights.filter((most) => tonnage > most).length;
  const byKey = new Map(source.factions.map((f) => [f.key, f]));

  /** FR:301-315: a faction with fewer than two ratings uses a parent's. */
  function ratingSystem(faction: IRatFaction): readonly string[] {
    if (faction.ratingLevels.length < 2) {
      for (const parent of faction.parents) {
        const record = byKey.get(parent);
        if (!record) continue;
        const system = ratingSystem(record);
        const own = faction.ratingLevels[0];
        if (system.length > 1 && (own === undefined || system.includes(own))) {
          return system;
        }
      }
    }
    return faction.ratingLevels;
  }

  // RG loadFactions: a faction with no rating system has no record.
  for (const faction of source.factions.filter(
    (f) => ratingSystem(f).length === 0,
  )) {
    byKey.delete(faction.key);
  }
  const aliases = new Map<string, string>();
  for (const faction of Array.from(byKey.values())) {
    for (const [, code] of faction.aliases ?? []) {
      if (!byKey.has(code) && !aliases.has(code))
        aliases.set(code, faction.key);
    }
  }
  const getFaction = (code: string): IRatFaction | undefined =>
    byKey.get(code) ?? byKey.get(aliases.get(code) ?? '');

  const years = source.eras.map((era) => era.year).sort((a, b) => a - b);
  const params = new Map<number, Map<string, IRatEraFaction>>();
  const chassisRecords = new Map<string, IChassisRecord>();
  const chassisRatings = new Map<number, Ratings>();
  const modelRatings = new Map<number, Ratings>();

  /** AR:258-282. */
  function resolveLevels(rating: IRating, faction?: IRatFaction): void {
    if (!faction || !hasLevels(rating)) return;
    const system = ratingSystem(faction);
    const byLevel = new Map<number, number>();
    let level = -1;
    for (const [name, value] of Array.from(rating.byName)) {
      if (system.length > 1) level = system.indexOf(name);
      byLevel.set(level, value);
    }
    rating.byLevel = byLevel;
  }

  /** RG parseChassisNode: a code of an unknown faction is dropped. */
  function parseRatings(codes: string, era: number): Map<string, IRating> {
    const ratings = new Map<string, IRating>();
    for (const code of codes.trim().split(',')) {
      const rating = parseRating(code, era);
      const faction = getFaction(rating.faction);
      if (!faction && !code.startsWith('General')) continue;
      resolveLevels(rating, faction);
      ratings.set(rating.faction, rating);
    }
    return ratings;
  }

  /**
   * Models an ordinary force never draws (MissionRole.java
   * adjustAvailabilityByRole, no roles asked for): support and civilian ones,
   * and those that are only artillery.
   */
  const nonCombat = new Set<string>();
  const seen = new Set<string>();
  function noteRoles(id: string, roles: string): void {
    // ModelRecord's roles come from the first era that names it.
    if (seen.has(id)) return;
    seen.add(id);
    const tags = roles
      .split(',')
      .map((tag) => tag.trim().toLowerCase().replace(/_/g, ' '))
      .filter(Boolean);
    if (
      tags.includes('support') ||
      tags.includes('civilian') ||
      (tags.length === 1 &&
        ['artillery', 'missile artillery'].includes(tags[0] ?? ''))
    ) {
      nonCombat.add(id);
    }
  }

  for (const era of [...source.eras].sort((a, b) => a.year - b.year)) {
    const factions = new Map<string, IRatEraFaction>();
    // RG loadEraFactionParameters: later blocks of one faction add to earlier.
    for (const [code, block] of Object.entries(era.factions)) {
      const faction = getFaction(code);
      if (!faction) continue;
      factions.set(faction.key, { ...factions.get(faction.key), ...block });
    }
    params.set(era.year, factions);
    const ofChassis: Ratings = new Map();
    const ofModels: Ratings = new Map();
    for (const chassis of era.chassis) {
      const key = `${chassis.name}|${chassis.omni ?? ''}`;
      const record = chassisRecords.get(key) ?? {
        introYear: 0,
        omni: chassis.omni !== undefined,
        models: new Map<string, IRatModel>(),
      };
      chassisRecords.set(key, record);
      if (chassis.availability !== undefined) {
        ofChassis.set(key, parseRatings(chassis.availability, era.year));
      }
      for (const { model, availability, roles } of chassis.models) {
        noteRoles(model.id, roles ?? '');
        record.models.set(model.id, model);
        // CR:62-66.
        if (record.introYear === 0 || model.introYear < record.introYear) {
          record.introYear = model.introYear;
        }
        if (availability !== undefined) {
          ofModels.set(model.id, parseRatings(availability, era.year));
        }
      }
    }
    chassisRatings.set(era.year, ofChassis);
    modelRatings.set(era.year, ofModels);
  }

  const eraParams = (
    faction: IRatFaction,
    era: number,
  ): IRatEraFaction | undefined => params.get(era)?.get(faction.key);

  /** FR getLineageCodesForYear. */
  function lineage(faction: IRatFaction, year: number): readonly string[] {
    const own = [...(faction.aliases ?? [])].sort((a, b) => a[0] - b[0]);
    if (own.length === 0) return [faction.key];
    const active = own.filter(([from]) => from <= year).pop()?.[1];
    return [
      active ?? faction.key,
      faction.key,
      ...own.map(([, code]) => code),
    ].filter((code, index, all) => all.indexOf(code) === index);
  }

  /** RG mergeFactionAvailability: the mean of the parents' weights. */
  function merge(
    faction: IRatFaction,
    list: readonly IRating[],
  ): IRating | undefined {
    const first = list[0];
    if (!first) return undefined;
    let weight = 0;
    let adjustment = 0;
    for (const rating of list) {
      weight += weightOf(rating.availability);
      adjustment += rating.adjustment;
    }
    const merged: IRating = {
      ...first,
      faction: faction.key,
      availability: Math.trunc(
        (2 * Math.log(weight / list.length)) / Math.log(2),
      ),
      adjustment: adjustment === 0 ? first.adjustment : Math.sign(adjustment),
    };
    resolveLevels(merged, faction);
    return merged;
  }

  /**
   * RG findChassisAvailabilityRecord and findModelAvailabilityRecord: the
   * faction's own code, else its parent's or the mean of its parents'; "General"
   * for one with no parent. With `year`, a code that has not started is passed
   * over at every step, as the Java does for a chassis; a model's start year is
   * the caller's to check.
   */
  function lookUp(
    ratings: ReadonlyMap<string, IRating>,
    faction: IRatFaction | undefined,
    lineageYear: number,
    year?: number,
  ): IRating | undefined {
    // Every equipment rating asks for the same ones.
    const known =
      lookedUp.get(ratings) ?? new Map<string, IRating | undefined>();
    lookedUp.set(ratings, known);
    const key = `${faction?.key} ${lineageYear} ${year}`;
    if (!known.has(key))
      known.set(key, lookUpAnew(ratings, faction, lineageYear, year));
    return known.get(key);
  }
  const lookedUp = new Map<
    ReadonlyMap<string, IRating>,
    Map<string, IRating | undefined>
  >();

  function lookUpAnew(
    ratings: ReadonlyMap<string, IRating>,
    faction: IRatFaction | undefined,
    lineageYear: number,
    year?: number,
  ): IRating | undefined {
    let found: IRating | undefined;
    if (faction) {
      for (const code of lineage(faction, lineageYear)) {
        found ??= ratings.get(code);
      }
    }
    if (!found) {
      const parents = faction?.parents ?? [];
      const of = (code: string): IRating | undefined =>
        lookUp(ratings, getFaction(code), lineageYear, year);
      if (parents.length === 1) found = of(parents[0] ?? '');
      else if (faction && parents.length > 1) {
        found = merge(
          faction,
          parents.map(of).filter((r): r is IRating => r !== undefined),
        );
      } else found = ratings.get('General');
    }
    return found && (year === undefined || year >= found.startYear)
      ? found
      : undefined;
  }

  /** FR:486-626: a faction without the figure takes its parents' mean. */
  function findPct(
    faction: IRatFaction,
    tech: Tech,
    era: number,
    level: number,
  ): number | undefined {
    const list = eraParams(faction, era)?.[tech];
    const index = faction.ratingLevels.length === 1 ? 0 : level;
    const own = list?.[index] ?? (list?.length === 1 ? list[0] : undefined);
    if (own !== undefined) return own;
    const found = faction.parents.flatMap((code) => {
      const parent = getFaction(code);
      const value = parent && findPct(parent, tech, era, level);
      return value === undefined ? [] : [value];
    });
    if (found.length === 0) return undefined;
    return Math.trunc(found.reduce((a, b) => a + b, 0) / found.length);
  }

  /** FR:430-449: no list of its own means the parents' lists added up. */
  function salvageOf(
    faction: IRatFaction,
    era: number,
  ): ReadonlyMap<string, number> {
    const own = Object.entries(eraParams(faction, era)?.salvage ?? {});
    if (own.length > 0) return new Map(own);
    const sum = new Map<string, number>();
    for (const code of faction.parents) {
      const parent = getFaction(code);
      if (!parent) continue;
      for (const [from, weight] of Array.from(salvageOf(parent, era))) {
        sum.set(from, (sum.get(from) ?? 0) + weight);
      }
    }
    return sum;
  }

  /** FR:705-731. */
  function weightDistribution(
    faction: IRatFaction,
    era: number,
  ): readonly number[] {
    const own = eraParams(faction, era)?.weightDistribution;
    if (own) return own;
    let sum: number[] = [];
    for (const code of faction.parents) {
      const parent = getFaction(code);
      if (!parent) continue;
      const theirs = weightDistribution(parent, era);
      sum =
        sum.length === 0
          ? [...theirs]
          : sum.map((value, i) => value + (theirs[i] ?? 0));
    }
    return sum;
  }

  /**
   * RG adjustForRating: brings the shares of OmniMeks, Star League and Clan
   * designs to the faction's percentages for its equipment rating. Changes
   * `shares`.
   */
  function adjustForRating(
    faction: IRatFaction,
    year: number,
    level: number,
    shares: Shares,
    salvage: ReadonlyMap<IRatFaction, number>,
    omni: ReadonlySet<IRatModel>,
    current: number,
    next: number,
  ): void {
    const between = (
      a: number | undefined,
      b: number | undefined,
    ): number | undefined => interpolate(a, b, current, next, year);
    const pct = (tech: Tech): number | undefined =>
      between(
        findPct(faction, tech, current, level),
        findPct(faction, tech, next, level),
      );
    const margin = (
      name: 'omniMargin' | 'techMargin' | 'upgradeMargin',
    ): number =>
      between(
        eraParams(faction, current)?.[name] ?? 0,
        eraParams(faction, next)?.[name] ?? 0,
      ) ?? 0;
    /** Moves `value` by `by` toward the share the table already has. */
    const widen = (value: number, share: number, by: number): number => {
      if (share < value - by) return value - by;
      if (share > value + by) return value + by;
      return value;
    };
    const sumOf = (is: (model: IRatModel) => boolean): number => {
      let sum = 0;
      for (const [model, weight] of Array.from(shares)) {
        if (is(model)) sum += weight;
      }
      return sum;
    };
    const isOmni = (m: IRatModel): boolean => omni.has(m);
    const isClan = (m: IRatModel): boolean => m.clanOrMixed;
    const isStarLeague = (m: IRatModel): boolean => m.starLeague;
    const isLow = (m: IRatModel): boolean => !m.clanOrMixed && !m.starLeague;
    const total = (): number => sumOf(() => true);
    // The Java's running totals, kept as it keeps them: the Clan total is zero
    // until a rebalance has run, and a mixed design counts as Star League only
    // before the first one.
    let clanSum = 0;
    let slSum = sumOf(isStarLeague);
    let omniSum = sumOf(isOmni);
    /**
     * Gives the designs `inGroup` `difference` more of the table's weight and
     * takes it from the others, each in proportion. `restWeight` is the group's
     * weight less the table's, so it is negative.
     */
    function move(
      inGroup: (model: IRatModel) => boolean,
      difference: number,
      wanted: number,
      groupWeight: number,
      restWeight: number,
    ): void {
      for (const [model, weight] of Array.from(shares)) {
        let value = 0;
        if (inGroup(model)) {
          if (wanted > 0) value = weight + (weight * difference) / groupWeight;
        } else if (wanted < 100) {
          value = weight + (weight * difference) / restWeight;
        }
        shares.set(model, value);
      }
      clanSum = sumOf(isClan);
      slSum = sumOf((m) => isStarLeague(m) && !isClan(m));
      omniSum = sumOf(isOmni);
    }

    let omniPct = pct('pctOmni');
    let clanPct = pct('pctClan');
    let slPct = pct('pctSL');
    let other: number | undefined;

    if (omniPct !== undefined) {
      const omniMargin = margin('omniMargin');
      if (omniMargin > 0) {
        omniPct = widen(omniPct, (100 * omniSum) / total(), omniMargin);
      }
      const difference = omniPct - (100 * omniSum) / total();
      if (Math.abs(difference) > 2.5 && omniSum > 0 && omniPct >= 0) {
        move(isOmni, difference, omniPct, omniSum, omniSum - total());
      }
    }

    if (slPct !== undefined || clanPct !== undefined) {
      other = 100 - (slPct ?? 0) - (clanPct ?? 0);
      const techMargin = margin('techMargin');
      if (techMargin > 0) {
        if (clanPct !== undefined) {
          clanPct = widen(clanPct, (100 * clanSum) / total(), techMargin);
        }
        if (slPct !== undefined) {
          slPct = widen(slPct, (100 * slSum) / total(), techMargin);
        }
      }
      const upgradeMargin = margin('upgradeMargin');
      if (upgradeMargin > 0) {
        const share = (100 * (total() - clanSum - slSum)) / total();
        other = widen(other, share, upgradeMargin);
        if (upgradeMargin <= techMargin) {
          if (!clanPct) slPct = 100 - other;
          else if (!slPct) clanPct = 100 - other;
          else {
            slPct = ((100 - other) * slPct) / (slPct + clanPct);
            clanPct = 100 - other - slPct;
          }
        }
      }
    }

    if (slPct !== undefined) {
      const difference = slPct - (100 * slSum) / total();
      if (Math.abs(difference) > 2.5 && slSum > 0) {
        move(isStarLeague, difference, slPct, slSum, slSum - total());
      }
    }

    if (clanPct !== undefined) {
      const all = total();
      let salvaged = 0;
      if (!faction.clan) {
        for (const [from, weight] of Array.from(salvage)) {
          if (from.clan) salvaged += weight;
        }
      }
      const counted = Math.min(all, clanSum + salvaged);
      const difference = clanPct - (100 * counted) / all;
      if (Math.abs(difference) > 2.5 && clanSum > 0) {
        move(isClan, difference, clanPct, clanSum, counted - all);
      }
    }

    // No room left for low technology: it goes, and the rest makes it up.
    if (
      slPct !== undefined &&
      clanPct !== undefined &&
      other !== undefined &&
      (other === 0 || slPct + clanPct >= 100)
    ) {
      const all = total();
      const low = sumOf(isLow);
      const difference = other - (100 * low) / all;
      for (const [model, weight] of Array.from(shares)) {
        shares.set(
          model,
          isLow(model) && weight > 0
            ? 0
            : weight + (weight * difference) / (low - all),
        );
      }
    }
  }

  /**
   * RG generateTable (:654): what `faction` draws in `year` at the equipment
   * rating named `rating`. `user` is the faction drawing from the table, which
   * picks the OmniMek configurations.
   */
  function generateTable(
    faction: IRatFaction,
    year: number,
    rating: string | undefined,
    user: IRatFaction = faction,
  ): IRatTable {
    const none: IRatTable = { units: [], salvage: [] };
    const current = years.filter((y) => y <= year).pop() ?? years[0];
    if (current === undefined) return none;
    const next = years.includes(year)
      ? current
      : (years.find((y) => y > year) ?? current);

    const system = ratingSystem(faction);
    let level = -1;
    if (rating === undefined && faction.ratingLevels.length === 1) {
      level = system.indexOf(faction.ratingLevels[0] ?? '');
    }
    if (rating !== undefined && system.length > 1)
      level = system.indexOf(rating);

    const shares: Shares = new Map();
    const omni = new Set<IRatModel>();
    let chassisTotal = 0;
    const modelsNow = modelRatings.get(current);
    const modelsNext = modelRatings.get(next);
    for (const [key, ofFaction] of Array.from(
      chassisRatings.get(current) ?? [],
    )) {
      const chassis = chassisRecords.get(key);
      // A prototype shows up one year before its introduction.
      if (!chassis || chassis.introYear > year + 1) continue;
      const found = lookUp(ofFaction, faction, year, year);
      // Zero means "not fielded", even where a parent fields it.
      if (!found || found.availability <= 0) continue;

      let adjusted: number;
      if (year !== current && year !== next) {
        const later = chassisRatings.get(next)?.get(key);
        const nextFound = later && lookUp(later, faction, next, next);
        const start = clamp(chassis.introYear, current, year);
        adjusted = calcAvailability(
          found,
          level,
          system.length,
          start,
          chassis.introYear,
        );
        const after = nextFound
          ? calcAvailability(
              nextFound,
              level,
              system.length,
              next,
              chassis.introYear,
            )
          : 0;
        if (adjusted !== after) {
          adjusted = interpolate(adjusted, after, start, next, year) ?? 0;
        }
      } else {
        adjusted = calcAvailability(
          found,
          level,
          system.length,
          year,
          chassis.introYear,
        );
      }
      if (adjusted <= 0) continue;

      // CR:145-229. The model's parents are looked up by the era, not the year.
      const weights = new Map<IRatModel, number>();
      let modelTotal = 0;
      const drawer = chassis.omni ? user : faction;
      for (const model of Array.from(chassis.models.values())) {
        if (
          model.introYear > year + 1 ||
          nonCombat.has(model.id) ||
          !WEIGHT_CLASSES.includes(weightClassOf(model.tonnage))
        ) {
          continue;
        }
        const ofModel = modelsNow?.get(model.id);
        const own = ofModel && lookUp(ofModel, drawer, current);
        if (!own || own.availability <= 0 || year < own.startYear) continue;
        let value: number;
        if (year > current && current !== next) {
          const ofNext = modelsNext?.get(model.id);
          let later = ofNext && lookUp(ofNext, drawer, next);
          if (later && next < later.startYear) later = undefined;
          const start = clamp(model.introYear, current, year);
          value = calcAvailability(
            own,
            level,
            system.length,
            start,
            model.introYear,
          );
          const after = later
            ? calcAvailability(
                later,
                level,
                system.length,
                next,
                model.introYear,
              )
            : 0;
          if (value !== after) {
            value += ((after - value) * (year - start)) / (next - start);
          }
        } else {
          value = calcAvailability(
            own,
            level,
            system.length,
            year,
            model.introYear,
          );
        }
        if (value <= 0) continue;
        weights.set(model, weightOf(value));
        modelTotal += weightOf(value);
      }
      if (modelTotal <= 0) continue;
      const chassisWeight = weightOf(adjusted);
      for (const [model, weight] of Array.from(weights)) {
        shares.set(model, (chassisWeight * weight) / modelTotal);
        if (chassis.omni) omni.add(model);
      }
      chassisTotal += chassisWeight;
    }
    if (shares.size === 0 || chassisTotal === 0) return none;
    for (const [model, weight] of Array.from(shares)) {
      shares.set(model, (100 * weight) / chassisTotal);
    }

    const sumShares = (): number => {
      let sum = 0;
      for (const weight of Array.from(shares.values())) sum += weight;
      return sum;
    };

    // The faction's weight classes take its distribution.
    const distribution = weightDistribution(faction, current);
    const wanted = WEIGHT_CLASSES.reduce(
      (sum, c) => sum + (distribution[c - 1] ?? 0),
      0,
    );
    if (wanted > 0) {
      const tableTotal = sumShares();
      const groups = new Map<number, IRatModel[]>();
      for (const model of Array.from(shares.keys())) {
        const group = weightClassOf(model.tonnage) - 1;
        groups.set(group, [...(groups.get(group) ?? []), model]);
      }
      for (const [group, models] of Array.from(groups)) {
        const sum = models.reduce((a, m) => a + (shares.get(m) ?? 0), 0);
        if (sum <= 0) continue;
        const factor =
          (tableTotal * (distribution[group] ?? 0)) / (sum * wanted);
        for (const model of models) {
          shares.set(model, (shares.get(model) ?? 0) * factor);
        }
      }
    }

    const salvage = new Map<IRatFaction, number>();
    const pctSalvage = eraParams(faction, current)?.salvagePct;
    if (pctSalvage !== undefined) {
      const now = salvageOf(faction, current);
      const later = salvageOf(faction, next);
      const entries = new Map<string, number>();
      for (const [code, weight] of Array.from(now)) {
        entries.set(
          code,
          current === year
            ? weight
            : (interpolate(weight, later.get(code), current, next, year) ?? 0),
        );
      }
      if (next !== current) {
        for (const [code, weight] of Array.from(later)) {
          if (!entries.has(code)) {
            entries.set(code, interpolate(0, weight, current, next, year) ?? 0);
          }
        }
      }
      const tableTotal = sumShares();
      let overall = (tableTotal * pctSalvage) / 100;
      if (pctSalvage >= 100) {
        overall = tableTotal;
        shares.clear();
      }
      const all = Array.from(entries.values()).reduce((a, b) => a + b, 0);
      for (const [code, weight] of Array.from(entries)) {
        const from = byKey.get(code);
        if (from) salvage.set(from, (overall * weight) / all);
      }
    }

    if (level >= 0) {
      adjustForRating(
        faction,
        year,
        level,
        shares,
        salvage,
        omni,
        current,
        next,
      );
    }

    // Whole weights between 0.5 and 1000, as the table's rows are.
    const positive = [...salvage.values(), ...shares.values()].filter(
      (value) => value > 0,
    );
    const low = Math.min(...positive);
    const high = Math.max(...positive);
    let scale = 1;
    if (low < 0.5 || high > 1000) {
      scale = 0.5 / low;
      if (high * scale > 1000) scale = 1000 / high;
    }
    const whole = <T>(map: ReadonlyMap<T, number>): [T, number][] =>
      Array.from(map, ([key, value]): [T, number] => [
        key,
        Math.floor(value * scale + 0.5),
      ]).filter(([, value]) => value > 0);
    return { units: whole(shares), salvage: whole(salvage) };
  }

  return { getFaction, ratingSystem, generateTable, years };
}

export type RatGenerator = ReturnType<typeof createRatGenerator>;
