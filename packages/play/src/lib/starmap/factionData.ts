/**
 * What the star map's file says about factions on a date: which exist, what
 * kind they are, and who is at war, allied, a rival, neutral or a guest in
 * another's space. After MekHQ's FactionHints.java and Faction.java
 * (e7adc2c6f). Factions are MegaMek's codes here.
 */
import { itemAt } from '@/utils/indexed';

import type {
  IStarMapFile,
  StarMapDiplomacyRow,
  StarMapFactionFacts,
} from './starMapFile';

import { dayOf } from './starMapFile';

export interface IContainedFaction {
  readonly code: string;
  /** Its share of the host's space; 0 where the source gives none. */
  readonly fraction: number;
  /** Whom it may fight; empty where the source names nobody. */
  readonly opponents: readonly string[];
}

export interface IFactionDiplomacy {
  /** A faction is at war with itself only in a civil war. */
  isAtWar(a: string, b: string, date: Date): boolean;
  /** Directly, or each with one same third faction (FactionHints.java). */
  isAllied(a: string, b: string, date: Date): boolean;
  isRival(a: string, b: string, date: Date): boolean;
  /** Whether `faction` never counts `other` as an enemy. */
  isNeutral(faction: string, other: string, date: Date): boolean;
  containedIn(host: string, date: Date): readonly IContainedFaction[];
  hostsOf(contained: string, date: Date): readonly string[];
}

export interface IFactionData {
  readonly diplomacy: IFactionDiplomacy;
  /** The name in the source, before any change of name. */
  factionName(code: string): string | undefined;
  factionCode(name: string): string | undefined;
  /** Whether the faction exists on `date` and can be a side. */
  isFactionActive(code: string, date: Date): boolean;
  /** Every faction active on `date`, by code. */
  factionsOn(date: Date): readonly string[];
  factionHasTag(code: string, tag: string): boolean;
  usesMercenaries(code: string, date: Date): boolean;
}

/** Owners that are no faction (FactionHints.isEmptyFaction). */
export const NO_FACTION: readonly string[] = ['ABN', 'UND', 'NONE'];
/** The Republic is shut away in these days (MHQConstants.java:603-604). */
const FORTRESS_REPUBLIC = { from: 31351101, to: 31490101 };

interface ISpan {
  readonly from: number;
  readonly to: number;
}

const holdsOn = (spans: readonly ISpan[] | undefined, day: number): boolean =>
  spans?.some(({ from, to }) => day >= from && day <= to) ?? false;

const spanOf = ([, from, to]: StarMapDiplomacyRow): ISpan => ({
  from,
  to: to || Infinity,
});

/** Which pairs stand in one relation, and when. */
class Pairs {
  private readonly spans = new Map<string, Map<string, ISpan[]>>();

  add(a: string, b: string, span: ISpan): void {
    for (const [one, other] of a === b
      ? [[a, a] as const]
      : [[a, b] as const, [b, a] as const]) {
      const partners = this.spans.get(one) ?? new Map<string, ISpan[]>();
      this.spans.set(one, partners);
      partners.set(other, [...(partners.get(other) ?? []), span]);
    }
  }

  has(a: string, b: string, day: number): boolean {
    return holdsOn(this.spans.get(a)?.get(b), day);
  }

  /** Whether some third faction stands in the relation with both. */
  share(a: string, b: string, day: number): boolean {
    return Array.from(this.spans.get(a)?.keys() ?? []).some(
      (third) =>
        third !== a &&
        third !== b &&
        this.has(a, third, day) &&
        this.has(b, third, day),
    );
  }
}

function createDiplomacy(
  rows: readonly StarMapDiplomacyRow[],
): IFactionDiplomacy {
  const relations = {
    war: new Pairs(),
    alliance: new Pairs(),
    rivalry: new Pairs(),
    exception: new Pairs(),
  };
  const neutral = new Set<string>();
  const contained: (ISpan & IContainedFaction & { readonly host: string })[] =
    [];
  for (const row of rows) {
    const [kind, , , codes, fraction = 0, opponents = []] = row;
    if (kind === 'neutral') {
      neutral.add(itemAt(codes, 0));
    } else if (kind === 'contained') {
      contained.push({
        ...spanOf(row),
        host: itemAt(codes, 0),
        code: itemAt(codes, 1),
        fraction,
        opponents,
      });
    } else {
      // An exception pairs the neutral faction with each other one; the
      // rest pair everybody with everybody (FactionHints.addFactionHint).
      const firsts = kind === 'exception' ? 1 : codes.length - 1;
      for (let i = 0; i < firsts; i++) {
        for (let j = i + 1; j < codes.length; j++) {
          relations[kind].add(itemAt(codes, i), itemAt(codes, j), spanOf(row));
        }
      }
    }
  }
  const isAtWar = (a: string, b: string, date: Date): boolean =>
    relations.war.has(a, b, dayOf(date));
  return {
    isAtWar,
    isAllied: (a, b, date) =>
      relations.alliance.has(a, b, dayOf(date)) ||
      relations.alliance.share(a, b, dayOf(date)),
    isRival: (a, b, date) => relations.rivalry.has(a, b, dayOf(date)),
    isNeutral: (faction, other, date) =>
      neutral.has(faction) &&
      !relations.exception.has(faction, other, dayOf(date)) &&
      !isAtWar(faction, other, date),
    containedIn: (host, date) =>
      contained.filter(
        (entry) => entry.host === host && holdsOn([entry], dayOf(date)),
      ),
    hostsOf: (code, date) =>
      contained
        .filter((entry) => entry.code === code && holdsOn([entry], dayOf(date)))
        .map(({ host }) => host),
  };
}

export function createFactionData(file: IStarMapFile): IFactionData {
  const facts = new Map<string, StarMapFactionFacts>(
    file.factionFacts.map((row) => [row[0], row]),
  );
  const names = new Map(file.factions.map(([code, name]) => [code, name]));
  const codes = new Map(file.factions.map(([code, name]) => [name, code]));
  const data: IFactionData = {
    diplomacy: createDiplomacy(file.diplomacy),
    factionName: (code) => names.get(code),
    factionCode: (name) => codes.get(name),
    isFactionActive(code, date) {
      const row = facts.get(code);
      if (!row || NO_FACTION.includes(code)) return false;
      const day = dayOf(date);
      const shutAway =
        code === 'ROS' &&
        day >= FORTRESS_REPUBLIC.from &&
        day < FORTRESS_REPUBLIC.to;
      const [, from, to] = row;
      const year = date.getUTCFullYear();
      return year >= from && year <= (to || Infinity) && !shutAway;
    },
    factionsOn: (date) =>
      Array.from(facts.keys()).filter((code) =>
        data.isFactionActive(code, date),
      ),
    factionHasTag: (code, tag) => facts.get(code)?.[3].includes(tag) ?? false,
    // The latest entry up to the year; hiring where there is none
    // (Faction2.java:755-758).
    usesMercenaries: (code, date) =>
      facts
        .get(code)?.[4]
        .findLast(([year]) => year <= date.getUTCFullYear())?.[1] !== 0,
  };
  return data;
}
