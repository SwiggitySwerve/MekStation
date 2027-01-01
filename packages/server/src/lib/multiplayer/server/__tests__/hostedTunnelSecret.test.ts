/**
 * @jest-environment node
 *
 * One trip through a tunnel, played twice on a real match with the same dice
 * and two different exits. Everything the other player, a watcher and a
 * friend's MekStation get is compared as text until the unit comes up.
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type { IIntent } from '@/types/multiplayer/Protocol';

import { readMatchHistoryLineage } from '@/api-routes/matchHistoryViewerChain';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType } from '@/types/gameplay';

import type { CrewBattle } from './coopUnitControl.test-helpers';

import {
  comparable,
  openPage,
  quoteHeads,
} from './comparedBattles.test-helpers';
import { CREW_MATCH, refusals } from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';
import {
  EAST,
  EYES,
  FAR,
  goBelow,
  MOLE,
  NEAR,
  openTunnelMatch,
  playUntil,
  untilEndOf,
  untilItMoves,
  type ITunnelMatch,
} from './tunnelMatch.test-helpers';

const realFetch = global.fetch;
let battle: CrewBattle | undefined;

beforeEach(() => {
  global.fetch = publicCatalogFetch();
  // A test sends a whole battle's orders at once.
  jest.spyOn(IntentRateLimiter.prototype, 'tryConsume').mockReturnValue(true);
});

const close = async () => {
  await battle?.dispose();
  battle = undefined;
};

afterEach(async () => {
  await close();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/** What the other player tries while the platoon is out of reach. */
const PROBES: readonly IIntent['intent'][] = [
  { kind: 'Pass', unitId: MOLE },
  { kind: 'Eject', unitId: MOLE },
  goBelow(NEAR),
  goBelow(NEAR, 'nobody'),
  {
    kind: 'Attack',
    attackerId: 'unit-host',
    targetId: MOLE,
    weaponIds: ['medium-laser'],
  } as unknown as IIntent['intent'],
  {
    kind: 'RequestSpot',
    unitId: 'unit-host',
    targetId: MOLE,
  },
];

/**
 * Names drawn at random: the branch a rewind makes, and with it, or with the
 * restart of a battle of six phases, the stream (`matchViewerHead`). Any two
 * battles differ in them.
 */
const withoutRandomNames = (text: string): string =>
  text.replace(
    /("(?:streamGeneration|branchId|fromBranchId|toBranchId)": )"[\da-f]{32}"/g,
    '$1"random"',
  );

/** Notes, moment by moment, all that is told to those who must not know. */
function listenTo(running: CrewBattle) {
  const told: Record<string, string> = {};
  const read = new Map<string, number>();
  const names = { random: false };
  const tell = (moment: string, value: unknown) => {
    const text = comparable(value);
    told[moment] = names.random ? withoutRandomNames(text) : text;
  };
  const note = (moment: string) => {
    for (const id of EYES) {
      const { frames } = running.sockets.get(id)!;
      tell(`${moment}: ${id}`, frames.slice(read.get(id) ?? 0));
      read.set(id, frames.length);
    }
  };
  /** The same for pages that are opened anew, and what they may look up. */
  const comeBack = async (moment: string) => {
    for (const id of EYES) {
      if (running.sockets.has(id)) await running.drop(id);
      read.set(id, 0);
      await openPage(running, id);
    }
    note(moment);
    tell(
      `${moment}: a friend's MekStation`,
      [0, 5, 500].map((from) =>
        running.store.matchRecordPage(CREW_MATCH, from),
      ),
    );
    tell(
      `${moment}: lineage`,
      await readMatchHistoryLineage(
        { playerId: 'host', matchId: CREW_MATCH },
        'match',
      ),
    );
  };
  return { told, names, note, comeBack };
}

/** The battle waits for its players, and goes on once they are back. */
async function playersReturn(running: CrewBattle): Promise<void> {
  for (const id of ['gm', 'guest']) await openPage(running, id);
  quoteHeads(running);
}

/** How many frames and orders came before is no part of what is told. */
const numberless = (text: string): string =>
  text
    .replace(/:view:\d+|order-\d+/g, 'numbered')
    .replace(
      /("(?:deliverySequences?|totalEvents|toDeliverySequence|sequence)": )(?:\d+|\[[^\]]*\])/g,
      '$10',
    );

/**
 * What is told without whose turn it is: no change of the side that acts, no
 * frame that holds nothing else, no count of either, and no receipt for an
 * order of one's own, which comes when it is one's turn.
 */
function withoutTurns(text: string): unknown {
  const prune = (value: unknown): unknown => {
    if (Array.isArray(value))
      return value
        .filter(
          (each: { at?: unknown } | null) =>
            !Array.isArray(each?.at) || each.at.at(-1) !== 'activeSide',
        )
        .map(prune)
        .filter((each) => each !== undefined);
    if (typeof value !== 'object' || value === null) return value;
    const { kind, type, payload, event } = value as Record<string, unknown>;
    if (kind === 'IntentAck') return undefined;
    const pruned = Object.fromEntries(
      Object.entries(value).map(([key, each]) => [key, prune(each)]),
    );
    if (type === 'fog_view_updated') {
      const { changes, events } = prune(payload) as Record<string, unknown[]>;
      if (changes!.length + events!.length === 0) return undefined;
    }
    return event !== undefined && pruned.event === undefined
      ? undefined
      : pruned;
  };
  return prune(JSON.parse(numberless(text)));
}

interface ITrip extends ITunnelMatch {
  /** Null: the platoon stands still instead. */
  readonly exit: IHexCoordinate | null;
  /** The last turn whose End phase is reached with the platoon below. */
  readonly lastTurn: number;
}

const lastEvent = ({ host }: CrewBattle): number =>
  host.getSessionForTests().events.at(-1)!.sequence;

async function probe(running: CrewBattle, moment: string) {
  for (const [index, intent] of PROBES.entries()) {
    const answer = await running.order('host', intent, {
      intentId: `${moment}-${index}`,
    });
    // A shot is refused by an event in the record of whoever fired it.
    expect([intent.kind, JSON.stringify(answer)]).toEqual([
      intent.kind,
      expect.stringMatching(/"kind":"Error"|"attack_invalid"/),
    ]);
  }
}

/** All that is told from the trip on, up to just before the unit comes up. */
async function toldOf({ exit, lastTurn, ...setting }: ITrip) {
  resetCanonicalUnitService();
  battle = await openTunnelMatch(setting);
  const running = battle;
  quoteHeads(running);
  await untilItMoves(running);
  const { told, names, note, comeBack } = listenTo(running);
  await comeBack('before');
  const before = lastEvent(running);
  expect(
    refusals(
      await running.order(
        'guest',
        exit ? goBelow(exit) : { kind: 'Pass', unitId: MOLE },
        { intentId: 'the-trip' },
      ),
    ),
  ).toEqual([]);
  note('going in');
  await probe(running, 'going-in');
  note('refusals');
  await comeBack('back on the page');

  await untilEndOf(running, lastTurn);
  note('below');
  if (exit) expect(running.state.below?.[MOLE]?.comesUp?.exit).toEqual(exit);
  await comeBack('back on the page, below');
  await running.restart();
  names.random = setting.sixPhases === true;
  await playersReturn(running);
  await comeBack('after a restart');
  return { running, told, names, note, comeBack, before };
}

/** The same with the game master going back to before, in and after the trip. */
async function toldWithRewinds(trip: ITrip) {
  const { running, told, names, note, comeBack, before } = await toldOf(trip);
  await playUntil(running, () => running.state.below === undefined);
  note('coming up');
  const shown = told['coming up: host']!;
  delete told['coming up: host'];
  delete told['coming up: eyes'];

  // Back to before the trip: the same unit goes in once more.
  names.random = true;
  await running.rewindTo(before);
  expect(running.state.below).toBeUndefined();
  expect(running.state.units[MOLE]).toBeDefined();
  await comeBack('taken back to before the trip');
  expect(refusals(await running.order('guest', goBelow(trip.exit)))).toEqual(
    [],
  );
  const during = lastEvent(running);
  note('going in again');
  await untilEndOf(running, trip.lastTurn);
  note('below again');
  // And back into the trip: the order from before that point still stands.
  await running.rewindTo(during);
  expect(running.state.below?.[MOLE]?.comesUp?.exit).toEqual(trip.exit);
  await comeBack('taken back into the trip');
  await untilEndOf(running, trip.lastTurn);
  note('below after that');
  await playUntil(running, () => running.state.below === undefined);
  expect(running.state.units[MOLE]!.position).toEqual(trip.exit);
  return { told, shown };
}

const AUDIENCES: readonly [string, ITunnelMatch][] = [
  ['in an open battle', {}],
  ['in an open battle of six phases', { sixPhases: true }],
  ['with hidden information, in sight', { fog: true }],
  [
    'with hidden information and six phases, in sight',
    { fog: true, sixPhases: true },
  ],
  ['with hidden information, out of sight', { fog: true, unseen: true }],
];

describe.each(AUDIENCES)('a trip %s', (_, setting) => {
  it('tells nobody which of two exits it leads to', async () => {
    const near = await toldWithRewinds({ ...setting, exit: NEAR, lastTurn: 2 });
    await close();
    const east = await toldWithRewinds({ ...setting, exit: EAST, lastTurn: 2 });
    expect(east.told).toEqual(near.told);
    for (const text of Object.values(near.told))
      expect(text).not.toMatch(/tunnel_exit_chosen|"comesUp"|"due"/);
    // The comparison does see a difference once there is one to see.
    if (!setting.unseen) expect(east.shown).not.toEqual(near.shown);
  });

  it('tells nobody whether it takes two turns or three', async () => {
    const near = await toldOf({ ...setting, exit: NEAR, lastTurn: 2 });
    await close();
    const far = await toldOf({ ...setting, exit: FAR, lastTurn: 2 });
    expect(far.told).toEqual(near.told);
  });
});

it.each([true, false])(
  'tells nobody that an exit is full (hidden information %s)',
  async (fog) => {
    // The one waits at a full exit, the other is still on a longer way.
    const waits = await toldOf({ fog, crowdAt: NEAR, exit: NEAR, lastTurn: 3 });
    await close();
    const walks = await toldOf({ fog, crowdAt: NEAR, exit: FAR, lastTurn: 3 });
    expect(waits.told).toEqual(walks.told);
  },
);

describe('a trip that nobody saw', () => {
  const setting = { fog: true, unseen: true, lastTurn: 2 };

  it('sends nothing at all when the unit goes in', async () => {
    const trip = await toldOf({ ...setting, exit: NEAR });
    await close();
    const still = await toldOf({ ...setting, exit: null });
    for (const moment of ['before', 'going in', 'refusals'])
      for (const id of EYES)
        expect([moment, id, trip.told[`${moment}: ${id}`]]).toEqual([
          moment,
          id,
          still.told[`${moment}: ${id}`],
        ]);
    for (const [moment, text] of Object.entries(trip.told)) {
      expect([moment, text]).toEqual([
        moment,
        expect.not.stringMatching(
          new RegExp(`${GameEventType.UnitWentBelow}|${MOLE}"`),
        ),
      ]);
      // Later the other player can count that one unit fewer takes its turn.
      // Nothing else differs, live, on a new page or after a restart.
      expect([moment, withoutTurns(text)]).toEqual([
        moment,
        withoutTurns(still.told[moment]!),
      ]);
    }
  });

  it('looks like a reinforcement that is still on its way', async () => {
    /** All that is told in the second turn, in which the unit is not there. */
    const secondTurn = async (running: CrewBattle) => {
      await playUntil(running, () => running.state.turn === 2);
      const { comeBack, note, told } = listenTo(running);
      await comeBack('before');
      await untilEndOf(running, 2);
      note('second turn');
      return EYES.map((id) => numberless(told[`second turn: ${id}`]!));
    };
    battle = await openTunnelMatch(setting);
    quoteHeads(battle);
    await untilItMoves(battle);
    expect(refusals(await battle.order('guest', goBelow(NEAR)))).toEqual([]);
    const below = await secondTurn(battle);
    await close();
    resetCanonicalUnitService();
    battle = await openTunnelMatch({
      ...setting,
      options: { arrivals: { [MOLE]: 3 } },
    });
    quoteHeads(battle);
    expect(battle.state.reinforcements?.[MOLE]).toBeDefined();
    expect(await secondTurn(battle)).toEqual(below);
  });
});
