import type { IOwnerChange, IStarMap } from '@/lib/starmap/starMap';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IStarSystem } from '@/types/starmap/StarSystem';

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
  | { readonly kind: 'passed'; readonly from: string; readonly to: string };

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
  const others = then.filter(
    ({ code, name }) => code !== owner.code && name !== owner.name,
  );
  const from =
    then.length === 1 && then[0]?.code === 'IND'
      ? 'independence'
      : namesOf(others);
  return { kind: 'passed', from, to: owner.name };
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

/** The changes that `key` puts together, in the order of their first. */
function grouped(
  changes: readonly IOwnerChange[],
  key: (what: Change) => string,
): readonly { what: Change; systems: IStarSystem[] }[] {
  const groups = new Map<string, { what: Change; systems: IStarSystem[] }>();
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

/**
 * One line for each pair of owners and each other kind of change, largest
 * first; a new dispute and one that goes on are two kinds. A change of a single
 * world gets a line only where none has more, and that line names it. The
 * worlds without a line are counted in the last.
 */
function farLines(changes: readonly IOwnerChange[]): readonly string[] {
  const groups = grouped(changes, (what) => {
    if (what.kind === 'passed') return predicate(what, 1);
    return what.kind === 'disputed' ? disputed(what.still, 1) : what.kind;
  })
    .map(({ what, systems }) => {
      const count = systems.length;
      // Many worlds are not listed by who disputes or settles them.
      let said = predicate(what, count);
      if (count > 1 && what.kind === 'disputed')
        said = disputed(what.still, count);
      if (count > 1 && what.kind === 'settled') said = 'are settled';
      const who = count > 1 ? `${count} worlds` : itemAt(systems, 0).name;
      return { count, line: `Elsewhere, ${who} ${said}.` };
    })
    .sort((a, b) => b.count - a.count || a.line.localeCompare(b.line));
  const isAnyShared = groups.some(({ count }) => count > 1);
  const shown = groups
    .filter(({ count }) => !isAnyShared || count > 1)
    .slice(0, FAR_LINES);
  const rest =
    changes.length - shown.reduce((sum, { count }) => sum + count, 0);
  const last = `And ${rest} more ${rest === 1 ? 'world changes' : 'worlds change'} hands elsewhere.`;
  return [...shown.map(({ line }) => line), ...(rest ? [last] : [])];
}

/**
 * Which worlds changed hands on `date`, as the company hears of it. This news
 * is MekStation's own: MekHQ e7adc2c6f reports only events with a written
 * message (Systems.java:243-261), never a change of owner.
 *
 * The worlds of open contracts and the company's own come first, a line each.
 * Up to five more within 120 light-years follow, nearest first, one line for
 * each change they share. The others are counted (farLines).
 */
export function warNews(
  map: IStarMap,
  date: Date,
  campaign: Pick<ICampaign, 'currentSystemId' | 'missions'>,
): readonly string[] {
  const changes = map.ownerChangesOn(date);
  if (!changes.length) return [];
  const homeId = map.resolveId(campaign.currentSystemId ?? 'terra') ?? 'terra';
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
  const home = map.findSystem(homeId, date);
  const away = ({ after }: IOwnerChange): number =>
    home
      ? Math.hypot(
          after.position.x - home.position.x,
          after.position.y - home.position.y,
        )
      : Infinity;
  const others = changes.filter((change) => !own.includes(change));
  const near = others
    .filter((change) => away(change) <= NEAR_LY)
    .sort((a, b) => away(a) - away(b) || a.after.id.localeCompare(b.after.id))
    .slice(0, NEAR_WORLDS);
  return [
    ...own.map(
      (change) => `${change.after.name} ${predicate(changeOf(change), 1)}.`,
    ),
    ...nearLines(near),
    ...farLines(others.filter((change) => !near.includes(change))),
  ];
}
