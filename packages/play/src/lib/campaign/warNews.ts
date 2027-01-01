import type { IOwnerChange, IStarMap } from '@/lib/starmap/starMap';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { isInTransit } from '@/lib/campaign/isInTransit';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { MISSION_TRANSITIONS } from '@/types/campaign/enums';
import { isContract } from '@/types/campaign/Mission';
import { itemAt } from '@/utils/indexed';

import { factionInSentence } from './contracts/contractSelection';

/** How near the company a world is named, in light-years, and how many. */
const NEAR_LY = 120;
const NEAR_WORLDS = 5;
/** Lines for the worlds far away. */
const FAR_LINES = 5;

/** Whom a line of war news is about: the company, its neighbourhood, or not. */
export interface IWarNewsLine {
  readonly text: string;
  readonly concerns: 'you' | 'near' | 'far';
}

/** A count of worlds, with thousands separated. */
const counted = (count: number): string => count.toLocaleString('en-US');

/** Owners that are many people, by faction code, and what they are called. */
const PEOPLE: Readonly<Record<string, string>> = {
  IND: 'independents',
  PIR: 'pirates',
  MERC: 'mercenaries',
  REB: 'rebels',
};
/** Realms whose name the star map's general rule would word wrongly. */
const SAID: Readonly<Record<string, string>> = {
  "Morgraine's Valkyrate": "Morgraine's Valkyrate",
  'Nueva Castile': 'Nueva Castile',
  'Clan Protectorate': 'the Clan Protectorate',
  'All Clans': 'all Clans',
};
/** Nobody: a world these hold has no owner. */
const NOBODY: readonly string[] = ['ABN', 'UND'];

/** "A", "A and B", "A, B and C". */
function listed(words: readonly string[]): string {
  const last = words.at(-1) ?? '';
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${last}`
    : last;
}

interface IRealm {
  readonly code: string;
  /** As it stands in a sentence. */
  readonly name: string;
}

/** Who holds `system`, under the names of its year. */
function realmsOf(system: IStarSystem): readonly IRealm[] {
  const names = system.faction.split(' / ');
  return system.factionCodes.flatMap((code, index) => {
    if (NOBODY.includes(code)) return [];
    const own = itemAt(names, index);
    // "The Protectorate" brings its article with it.
    const name =
      PEOPLE[code] ??
      SAID[own] ??
      (own.startsWith('The ') ? own : factionInSentence(own));
    return [{ code, name }];
  });
}

/** The realms' names, always in the same order. */
const namesOf = (realms: readonly IRealm[]): string =>
  listed(realms.map(({ name }) => name).sort());

/** What happened to a world, as news. */
type Change =
  | { readonly kind: 'abandoned' | 'independent' }
  /** `still` when more than one owner held it before, too. */
  | {
      readonly kind: 'disputed';
      readonly still: boolean;
      readonly between: string;
    }
  | { readonly kind: 'settled'; readonly by: string }
  | {
      readonly kind: 'passed';
      readonly from: string;
      readonly to: string;
      /** More than one other realm held it before. */
      readonly wasDisputed: boolean;
    };

function changeOf({ before, after }: IOwnerChange): Change {
  const now = realmsOf(after);
  const then = realmsOf(before);
  const [owner] = now;
  if (!owner) return { kind: 'abandoned' };
  if (now.length > 1)
    return { kind: 'disputed', still: then.length > 1, between: namesOf(now) };
  if (owner.code === 'IND') return { kind: 'independent' };
  if (!then.length) return { kind: 'settled', by: owner.name };
  // A realm that held a disputed world does not pass it to itself.
  const others = then.filter(({ code }) => code !== owner.code);
  const from =
    then.length === 1 && then[0]?.code === 'IND'
      ? 'independence'
      : namesOf(others);
  const wasDisputed = others.length > 1;
  return { kind: 'passed', from, to: owner.name, wasDisputed };
}

/** "is disputed", "are still disputed". */
const disputed = (still: boolean, count: number): string =>
  `${count === 1 ? 'is' : 'are'} ${still ? 'still ' : ''}disputed`;

/** What is said after the name, or names, of `count` worlds. */
function predicate(what: Change, count: number): string {
  const one = count === 1;
  switch (what.kind) {
    case 'abandoned':
      return `${one ? 'is' : 'are'} abandoned`;
    case 'independent':
      return `${one ? 'becomes' : 'become'} independent`;
    case 'disputed':
      return `${disputed(what.still, count)} between ${what.between}`;
    case 'settled':
      return `${one ? 'is' : 'are'} settled by ${what.by}`;
    case 'passed':
      return `${one ? 'passes' : 'pass'} from ${what.from} to ${what.to}`;
  }
}

interface IGroup {
  readonly what: Change;
  readonly systems: IStarSystem[];
}

/** The changes that `key` puts together, in the order of their first. */
function grouped(
  changes: readonly IOwnerChange[],
  key: (what: Change) => string,
): readonly IGroup[] {
  const groups = new Map<string, IGroup>();
  for (const change of changes) {
    const what = changeOf(change);
    const at = key(what);
    const group = groups.get(at) ?? { what, systems: [] };
    groups.set(at, group);
    group.systems.push(change.after);
  }
  return Array.from(groups.values());
}

/** One line for the near worlds with the same change. */
const nearLines = (changes: readonly IOwnerChange[]): readonly string[] =>
  grouped(changes, (what) => predicate(what, 1)).map(
    ({ what, systems }) =>
      `Nearby, ${listed(systems.map(({ name }) => name))} ${predicate(what, systems.length)}.`,
  );

/** One line of the worlds far away, before it is worded. */
interface IFarGroup {
  readonly count: number;
  readonly line: string;
}

/** The sentence for one group of far worlds. */
function farGroup({ what, systems }: IGroup): IFarGroup {
  const count = systems.length;
  // Many worlds are not listed by who disputes or settles them.
  let said = predicate(what, count);
  if (count > 1 && what.kind === 'disputed') said = disputed(what.still, count);
  if (count > 1 && what.kind === 'settled') said = 'are settled';
  const who = count > 1 ? `${counted(count)} worlds` : itemAt(systems, 0).name;
  return { count, line: `Elsewhere, ${who} ${said}.` };
}

/**
 * The worlds that pass to one realm, as one line saying how many came from
 * whom, the largest source first; those that more than one realm held are
 * counted together as disputed, last. One source alone keeps its sentence.
 */
function byReceiver(groups: readonly IGroup[]): readonly IFarGroup[] {
  const receivers = new Map<string, IGroup[]>();
  const others: IGroup[] = [];
  for (const group of groups) {
    const { what } = group;
    if (what.kind !== 'passed') others.push(group);
    else receivers.set(what.to, [...(receivers.get(what.to) ?? []), group]);
  }
  const merged = Array.from(receivers, ([to, sources]): IFarGroup => {
    if (sources.length === 1) return farGroup(itemAt(sources, 0));
    const count = sources.reduce((sum, one) => sum + one.systems.length, 0);
    const single = sources
      .flatMap(({ what, systems }) =>
        what.kind === 'passed' && !what.wasDisputed
          ? [{ n: systems.length, name: what.from }]
          : [],
      )
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const disputedCount = single.reduce((sum, { n }) => sum - n, count);
    if (!single.length)
      return {
        count,
        line: `Elsewhere, ${counted(count)} disputed worlds pass to ${to}.`,
      };
    const from = [
      ...single.map(({ n, name }) => `${counted(n)} from ${name}`),
      ...(disputedCount ? [`${counted(disputedCount)} disputed`] : []),
    ];
    return {
      count,
      line: `Elsewhere, ${counted(count)} worlds pass to ${to}: ${listed(from)}.`,
    };
  });
  return [...others.map(farGroup), ...merged];
}

/**
 * The lines for the worlds far away, largest first: one for each realm that
 * gains worlds (byReceiver) and one for each other kind of change; a new
 * dispute and one that goes on are two kinds. A change of a single world gets a
 * line only where none has more, and that line names it. The worlds without a
 * line are counted in the last.
 */
function farLines(changes: readonly IOwnerChange[]): readonly string[] {
  const groups = [
    ...byReceiver(
      grouped(changes, (what) => {
        if (what.kind === 'passed') return predicate(what, 1);
        return what.kind === 'disputed' ? disputed(what.still, 1) : what.kind;
      }),
    ),
  ].sort((a, b) => b.count - a.count || a.line.localeCompare(b.line));
  const isAnyShared = groups.some(({ count }) => count > 1);
  const shown = groups
    .filter(({ count }) => !isAnyShared || count > 1)
    .slice(0, FAR_LINES);
  const rest =
    changes.length - shown.reduce((sum, { count }) => sum + count, 0);
  const last = `And ${counted(rest)} more ${rest === 1 ? 'world changes' : 'worlds change'} hands elsewhere.`;
  return [...shown.map(({ line }) => line), ...(rest ? [last] : [])];
}

/** The company's system, Terra when none is recorded. */
const homeOf = (
  map: IStarMap,
  campaign: Pick<ICampaign, 'currentSystemId'>,
): string => map.resolveId(campaign.currentSystemId ?? 'terra') ?? 'terra';

/** How far, in light-years, the changed world is from system `homeId`. */
function distancesFrom(
  map: IStarMap,
  date: Date,
  homeId: string,
): (change: IOwnerChange) => number {
  const home = map.findSystem(homeId, date);
  return ({ after }) =>
    home
      ? Math.hypot(
          after.position.x - home.position.x,
          after.position.y - home.position.y,
        )
      : Infinity;
}

/** What the company's own world is called: a journey's is where it goes. */
function ownWord(
  { arrivesOn }: Pick<ICampaign, 'arrivesOn'>,
  date: Date,
): 'location' | 'destination' {
  return isInTransit(arrivesOn, date) ? 'destination' : 'location';
}

/**
 * How many worlds change hands on `date`, each counted once: the company's own
 * (`own` says what it is called), the others within 120 light-years of it, and
 * those farther away.
 */
export function worldsChanged(
  map: IStarMap,
  date: Date,
  campaign: Pick<ICampaign, 'arrivesOn' | 'currentSystemId'>,
): {
  readonly own?: 'location' | 'destination';
  readonly near: number;
  readonly distant: number;
} {
  const homeId = homeOf(map, campaign);
  const away = distancesFrom(map, date, homeId);
  const changes = map.ownerChangesOn(date);
  const others = changes.filter(({ after }) => after.id !== homeId);
  const near = others.filter((change) => away(change) <= NEAR_LY).length;
  return {
    ...(others.length < changes.length && { own: ownWord(campaign, date) }),
    near,
    distant: others.length - near,
  };
}

/** What is said after the name of one world of something that is over. */
function pastPredicate(what: Change): string {
  switch (what.kind) {
    case 'abandoned':
      return 'was abandoned';
    case 'independent':
      return 'became independent';
    case 'disputed':
      return what.still
        ? `stayed disputed, now between ${what.between}`
        : `became disputed between ${what.between}`;
    case 'settled':
      return `was settled by ${what.by}`;
    case 'passed':
      return `passed from ${what.from} to ${what.to}`;
  }
}

/**
 * What the company that left on `departed` and reached `systemId` on `arrived`
 * is told of its owner; nothing where the owner is the same on both days.
 */
export function arrivalWarNews(
  map: IStarMap,
  systemId: string,
  departed: Date,
  arrived: Date,
): string | undefined {
  const change = map.ownerChangeBetween(systemId, departed, arrived);
  return (
    change &&
    `While you travelled, ${change.after.name} ${pastPredicate(changeOf(change))}.`
  );
}

/**
 * Which worlds changed hands on `date`, as the company hears of it. This news
 * is MekStation's own: MekHQ e7adc2c6f reports only events with a written
 * message (Systems.java:243-261), never a change of owner.
 *
 * The worlds of open contracts and the company's own come first, a line each,
 * said to be its own. Up to five more within 120 light-years are named next,
 * nearest first, one line for each change they share, and the rest of those are
 * counted. Only worlds farther away are told of as elsewhere (farLines).
 */
export function warNews(
  map: IStarMap,
  date: Date,
  campaign: Pick<ICampaign, 'arrivesOn' | 'currentSystemId' | 'missions'>,
): readonly IWarNewsLine[] {
  const changes = map.ownerChangesOn(date);
  if (!changes.length) return [];
  const homeId = homeOf(map, campaign);
  const byId = new Map(changes.map((change) => [change.after.id, change]));
  const contracted = Array.from(campaign.missions.values()).flatMap((mission) =>
    isContract(mission) &&
    !isContractInert(mission) &&
    MISSION_TRANSITIONS[mission.status].length
      ? [map.resolveId(mission.systemId) ?? '']
      : [],
  );
  const own = [...new Set([...contracted, homeId])].flatMap(
    (id) => byId.get(id) ?? [],
  );
  const away = distancesFrom(map, date, homeId);
  const others = changes.filter((change) => !own.includes(change));
  const near = others
    .filter((change) => away(change) <= NEAR_LY)
    .sort((a, b) => away(a) - away(b) || a.after.id.localeCompare(b.after.id));
  const more = near.length - NEAR_WORLDS;
  const moreNear =
    more > 0
      ? [
          `${counted(more)} more nearby ${more === 1 ? 'world changes' : 'worlds change'} hands.`,
        ]
      : [];
  const said =
    (concerns: IWarNewsLine['concerns']) =>
    (text: string): IWarNewsLine => ({ text, concerns });
  return [
    ...own
      .map((change) => {
        const { id, name } = change.after;
        const whose =
          id === homeId ? ownWord(campaign, date) : 'contract world';
        return `Your ${whose}, ${name}, ${predicate(changeOf(change), 1)}.`;
      })
      .map(said('you')),
    ...[...nearLines(near.slice(0, NEAR_WORLDS)), ...moreNear].map(
      said('near'),
    ),
    ...farLines(others.filter((change) => !near.includes(change))).map(
      said('far'),
    ),
  ];
}
