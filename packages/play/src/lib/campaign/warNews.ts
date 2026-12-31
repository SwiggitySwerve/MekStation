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
/** Lines for the worlds that are not named. */
const GROUP_LINES = 5;

/** Owners that are many people, by faction code, and what they are called. */
const PEOPLE: Readonly<Record<string, string>> = {
  IND: 'independents',
  PIR: 'pirates',
  MERC: 'mercenaries',
  REB: 'rebels',
};
/** Nobody: a world these hold has no owner. */
const NOBODY: readonly string[] = ['ABN', 'UND'];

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
      PEOPLE[code] ?? (own.startsWith('The ') ? own : factionInSentence(own));
    return [{ code, name }];
  });
}

/** "A", "A and B", "A, B and C", always in the same order. */
function listed(realms: readonly IRealm[]): string {
  const names = realms.map(({ name }) => name).sort();
  const last = names.pop() ?? '';
  return names.length ? `${names.join(', ')} and ${last}` : last;
}

/** `realm` at the start of a sentence, without "the", and its verb. */
function taking({ code, name }: IRealm): string {
  const subject = name.replace(/^the /, '');
  const plural = code in PEOPLE || code === 'FWLR';
  return `${subject.charAt(0).toUpperCase()}${subject.slice(1)} ${plural ? 'take' : 'takes'}`;
}

/** What happened to a world, as news. */
type Change =
  | { readonly kind: 'abandoned' | 'independent' }
  | { readonly kind: 'disputed'; readonly between: string }
  | { readonly kind: 'settled'; readonly by: string }
  /** `from` is empty where the world was independent. */
  | { readonly kind: 'taken'; readonly taker: IRealm; readonly from: string };

function changeOf({ before, after }: IOwnerChange): Change {
  const now = realmsOf(after);
  const then = realmsOf(before);
  const [taker] = now;
  if (!taker) return { kind: 'abandoned' };
  if (now.length > 1) return { kind: 'disputed', between: listed(now) };
  if (taker.code === 'IND') return { kind: 'independent' };
  if (!then.length) return { kind: 'settled', by: taker.name };
  const from = then.every(({ code }) => code === 'IND')
    ? ''
    : listed(then.filter(({ code }) => code !== taker.code));
  return { kind: 'taken', taker, from };
}

/** The line of a world that is named. */
function worldLine(change: IOwnerChange): string {
  const { name } = change.after;
  const what = changeOf(change);
  switch (what.kind) {
    case 'abandoned':
      return `${name} is abandoned.`;
    case 'independent':
      return `${name} becomes independent.`;
    case 'disputed':
      return `${name} is disputed between ${what.between}.`;
    case 'settled':
      return `${name} is settled by ${what.by}.`;
    case 'taken':
      return what.from
        ? `${name}: ${taking(what.taker)} it from ${what.from}.`
        : `${taking(what.taker)} independent ${name}.`;
  }
}

const worlds = (count: number): string =>
  count === 1 ? '1 world' : `${count} worlds`;

/** The line that stands for `count` worlds with the same change. */
function groupLine(what: Change, count: number): string {
  const is = count === 1 ? 'is' : 'are';
  switch (what.kind) {
    case 'abandoned':
    case 'disputed':
    case 'settled':
      return `${worlds(count)} ${is} ${what.kind}.`;
    case 'independent':
      return `${worlds(count)} ${count === 1 ? 'becomes' : 'become'} independent.`;
    case 'taken':
      return what.from
        ? `${taking(what.taker)} ${worlds(count)} from ${what.from}.`
        : `${taking(what.taker)} ${count} independent ${count === 1 ? 'world' : 'worlds'}.`;
  }
}

/** One line for each kind of change, largest first, then the rest in one. */
function groupLines(changes: readonly IOwnerChange[]): readonly string[] {
  const groups = new Map<string, { what: Change; count: number }>();
  for (const change of changes) {
    const what = changeOf(change);
    const key =
      what.kind === 'taken' ? `${what.taker.name}<${what.from}` : what.kind;
    const group = groups.get(key) ?? { what, count: 0 };
    groups.set(key, group);
    group.count += 1;
  }
  const lines = Array.from(groups.values(), ({ what, count }) => ({
    count,
    line: groupLine(what, count),
  })).sort((a, b) => b.count - a.count || a.line.localeCompare(b.line));
  const rest = lines
    .slice(GROUP_LINES)
    .reduce((sum, { count }) => sum + count, 0);
  return [
    ...lines.slice(0, GROUP_LINES).map(({ line }) => line),
    ...(rest
      ? [`And ${rest} more ${rest === 1 ? 'world' : 'worlds'} elsewhere.`]
      : []),
  ];
}

/**
 * Which worlds changed hands on `date`, as the company hears of it. This news
 * is MekStation's own: MekHQ e7adc2c6f reports only events with a written
 * message (Systems.java:243-261), never a change of owner.
 *
 * The worlds of open contracts and the company's own come first, then up to
 * five more within 120 light-years, nearest first. The others are counted: a
 * line for each pair of realms or kind of change, five at most.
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
    ...[...own, ...near].map(worldLine),
    ...groupLines(others.filter((change) => !near.includes(change))),
  ];
}
