/**
 * What a part's technology says for a year. partTechnology.json holds the rules
 * level, years and codes of each catalog item, generated from MegaMek (see its
 * header).
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { AvailabilityRating } from '@/types/campaign/acquisition/acquisitionTypes';
import { CampaignType } from '@/types/campaign/CampaignType';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import { ammoIdOf, partIdFor } from '../partIdentity';
import table from './partTechnology.json';
import { techFactionCodes, type TechUser } from './techFaction';

/** The table's columns; a year of 0 is none. */
type Row = readonly [
  base: string,
  availability: string,
  level: number,
  prototype: number,
  production: number,
  common: number,
  clanPrototype: number,
  clanProduction: number,
  clanCommon: number,
  extinct: number,
  reintroduced: number,
  clanExtinct: number,
  clanReintroduced: number,
  /** Who had the prototype | production | reintroduction. */
  factions?: string,
];

const PARTS = table.parts as unknown as Readonly<Record<string, Row>>;
const AMMUNITION = table.ammunition as unknown as typeof PARTS;

/** A rounds part is looked up by its ammunition, which has its own ids. */
function rowOf(partId: string): Row | undefined {
  const ammo = ammoIdOf(partId);
  if (ammo !== undefined) return AMMUNITION[ammo];
  const part = getEquipmentEntry(partIdFor(partId));
  return part && PARTS[part.id];
}

/** One side's years, 0 for none, and who had the technology first. */
interface ISideYears {
  readonly prototype: number;
  readonly production: number;
  readonly common: number;
  readonly extinct: number;
  readonly reintroduced: number;
}

function sideYears(row: Row, clan: boolean): ISideYears {
  const [prototype, production, common] = (
    clan ? row.slice(6, 9) : row.slice(3, 6)
  ) as number[];
  const [extinct, reintroduced] = (
    clan ? row.slice(11, 13) : row.slice(9, 11)
  ) as number[];
  return {
    prototype: prototype!,
    production: production!,
    common: common!,
    extinct: extinct!,
    reintroduced: reintroduced!,
  };
}

/** After the extinction year and before the reintroduction year `back`. */
const isLost = (
  { extinct, reintroduced }: ISideYears,
  year: number,
  back = reintroduced,
): boolean =>
  extinct > 0 && extinct < year && (reintroduced === 0 || year < back);

/** The least MegaMek lets pass until others have it (TechAdvancement.java:99-102). */
const [AFTER_PROTOTYPE, AFTER_PRODUCTION, AFTER_RETURN] = [8, 10, 10];

/**
 * The years as they are for a user who goes by `codes`: a faction that is not
 * among those that had the prototype, the production or the reintroduction
 * waits. 0 where it never gets it that way. MegaMek 48fcb2f64
 * TechAdvancement.java:535-555, 579-597 and 654-684.
 */
function yearsFor(
  row: Row,
  clan: boolean,
  codes: readonly string[],
): Pick<ISideYears, 'prototype' | 'production' | 'common' | 'reintroduced'> {
  const side = sideYears(row, clan);
  const { common } = side;
  const [first = '', built = '', returned = ''] = (row[13] ?? '').split('|');
  const waits = (list: string): boolean =>
    list !== '' &&
    ![...codes, clan ? 'CLAN' : 'IS'].some((code) =>
      list.split(',').includes(code),
    );
  const before = (year: number, date: number) => year > 0 && year < date;

  let { prototype, production, reintroduced } = side;
  if (prototype && waits(first)) {
    const date = prototype + AFTER_PROTOTYPE;
    prototype =
      before(production, date) || before(common, date) || isLost(side, date)
        ? 0
        : date;
  }
  if (production && waits(built)) {
    const date = production + AFTER_PRODUCTION;
    production = before(common, date + 1) || isLost(side, date) ? 0 : date;
  }
  if (reintroduced && waits(returned))
    reintroduced =
      production > reintroduced
        ? production
        : common > reintroduced
          ? common
          : reintroduced + AFTER_RETURN;
  return { prototype, production, common, reintroduced };
}

/**
 * The first year this campaign's faction can have the part; undefined when the
 * option is off or the table does not say for this side, and then the catalog's
 * year counts. MegaMek 48fcb2f64 TechAdvancement.java:705-715.
 */
export function factionIntroductionYear(
  campaign: TechUser,
  partId: string,
): number | undefined {
  const codes = techFactionCodes(campaign);
  const row = codes && rowOf(partId);
  if (!codes || !row?.[13]) return undefined;
  const clan = campaign.campaignType === CampaignType.CLAN;
  const { prototype, production, common, reintroduced } = yearsFor(
    row,
    clan,
    codes,
  );
  const years = [reintroduced, prototype || production || common].filter(
    (year) => year > 0,
  );
  return years.length > 0 ? Math.min(...years) : undefined;
}

/**
 * Whether a part is out of use in `year`: after its side's extinction year and
 * before its reintroduction. A Clan campaign goes by the Clan years. ComStar
 * never lost what the Inner Sphere later recovered. With introduction years by
 * faction, one that did not bring the part back waits longer. MegaMek 48fcb2f64
 * interfaces/ITechnology.java:225-234; MekHQ e7adc2c6f Campaign.java:4861.
 */
export function isOutOfUse(
  campaign: TechUser,
  partId: string,
  year: number,
): boolean {
  const row = rowOf(partId);
  if (!row) return false;
  const { campaignType, factionId } = campaign;
  const comStar =
    factionId === 'comstar' || campaignType === CampaignType.COMSTAR;
  if (comStar && sideYears(row, false).reintroduced) return false;
  const clan = campaignType === CampaignType.CLAN;
  const side = sideYears(row, clan);
  const codes = techFactionCodes(campaign);
  return isLost(
    side,
    year,
    codes ? yearsFor(row, clan, codes).reintroduced : side.reintroduced,
  );
}

/** SimpleTechLevel's order, and our setting's up to Experimental. */
const [INTRO, STANDARD, ADVANCED, EXPERIMENTAL, UNOFFICIAL] = [0, 1, 2, 3, 4];

/**
 * The rules level MegaMek gives the part; undefined when the table has no such
 * part. Given a `year`, the level of that year: by the side further along, and
 * unofficial, which no setting allows, before either side has a prototype. A
 * part MegaMek always calls unofficial counts as Experimental, the highest a
 * campaign can set. MegaMek 48fcb2f64 interfaces/ITechnology.java:133-165;
 * MekHQ e7adc2c6f parts/Part.java:666-672.
 */
export function partRulesLevel(
  partId: string,
  year?: number,
): number | undefined {
  const row = rowOf(partId);
  if (!row) return undefined;
  const [, , level, proto, built, common, clanProto, clanBuilt, clanCommon] =
    row;
  if (level === UNOFFICIAL) return EXPERIMENTAL;
  if (year === undefined) return level;
  const reached = (...years: number[]) =>
    years.some((one) => one > 0 && one <= year);
  if (reached(common, clanCommon)) return level === INTRO ? INTRO : STANDARD;
  if (reached(built, clanBuilt)) return ADVANCED;
  return reached(proto, clanProto) ? EXPERIMENTAL : UNOFFICIAL;
}

/** ITechnology.getTechEra: Star League, Succession Wars, Clan, Dark Age. */
const eraOf = (year: number): number =>
  year < 2780 ? 0 : year < 3050 ? 1 : year < 3130 ? 2 : 3;
const [SUCCESSION_WARS, CLAN_ERA] = [1, 2];

/** AvailabilityValue's order; `*` is F*, one harder than F. */
const CODES = 'ABCDEF*X';

/**
 * The letter MegaMek gives the row in `year`, for a Clan user or any other.
 * MegaMek 48fcb2f64 interfaces/ITechnology.java calcEraAvailability and
 * calcYearAvailability, with no faction as MekHQ e7adc2c6f Part.java:2333 asks.
 */
function codeIn(row: Row, year: number, clanUser: boolean): string {
  const [base, byEra, , prototype, , , ...clan] = row;
  const [clanPrototype, clanProduction, clanCommon, extinct, reintroduced] =
    clan;
  const clanIntroduced = clanPrototype || clanProduction || clanCommon;
  const era = eraOf(year);
  const code = byEra[era] as string;
  const harder = CODES[Math.min(CODES.length - 1, CODES.indexOf(code) + 1)];
  const clanTech = base === 'C';
  if (clanUser) {
    // Inner Sphere tech first built after the Star League is unknown to the
    // Clans of the earlier eras.
    const unknown =
      !clanTech &&
      era < CLAN_ERA &&
      prototype >= 2780 &&
      (base !== 'A' || !clanIntroduced || eraOf(clanIntroduced) >= CLAN_ERA);
    return unknown ? 'X' : code;
  }
  if (clanTech) return era < CLAN_ERA ? 'X' : (harder as string);
  // Scarce tech that was lost during the Succession Wars is one step harder.
  const lost =
    era === SUCCESSION_WARS &&
    CODES.indexOf(code) >= CODES.indexOf('E') &&
    extinct > 0 &&
    extinct <= year &&
    (reintroduced === 0 || reintroduced > year);
  return lost ? (harder as string) : code;
}

function codeFor(
  { campaignType }: Pick<ICampaign, 'campaignType'>,
  partId: string,
  year: number,
): string | undefined {
  const row = rowOf(partId);
  return row && codeIn(row, year, campaignType === CampaignType.CLAN);
}

/**
 * How hard the part is to come by for this campaign in `year`; undefined when
 * the table has no such part, and then the player says. F* rolls as X does
 * (MekHQ parts/Availability.java:66-72).
 */
export function partAvailability(
  campaign: Pick<ICampaign, 'campaignType'>,
  partId: string,
  year: number,
): AvailabilityRating | undefined {
  const code = codeFor(campaign, partId, year);
  return (code === '*' ? 'X' : code) as AvailabilityRating | undefined;
}

/**
 * An order rated X cannot be had at all, unless the X stands for F*, which is
 * only very hard to find.
 */
export const isUnobtainable = (
  campaign: Pick<ICampaign, 'campaignType'>,
  partId: string,
  rated: AvailabilityRating,
  year: number,
): boolean =>
  rated === AvailabilityRating.X && codeFor(campaign, partId, year) !== '*';
