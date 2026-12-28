/**
 * Two battles whose visible events are the same, one with a hidden action more.
 * Everything a player, a watcher and a friend's MekStation get is compared as
 * text, also refusals, counts and what a screen gets that comes back.
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IIntent } from '@/types/multiplayer/Protocol';

import {
  createViewerHistoryService,
  readMatchHistoryLineage,
} from '@/api-routes/matchHistoryViewerChain';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GamePhase,
  GameSide,
  MovementType,
  type IHexGrid,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  refusals,
  type ICrewOptions,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';
import { quotingHead } from './viewerHead.test-helpers';

const SQUAD = 'battlearmor:fa-shih-battle-armor-[mg]sqd4';
/** The player who must learn nothing, and a watcher. */
const EYES = ['host', 'eyes'] as const;

const realFetch = global.fetch;
let battle: CrewBattle | undefined;
const START = Date.now();
let clock = START;

beforeEach(() => {
  global.fetch = publicCatalogFetch();
  // Each order comes a while after the last, inside the server's rate limit.
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
});

afterEach(async () => {
  await battle?.dispose();
  battle = undefined;
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/**
 * The text without what differs between any two battles: random ids, numbered
 * as they first appear, and the time of day. A numbering of a viewer's stream
 * has a random mark too. `generations` counts those over the whole battle, so
 * one numbering more than in the other battle still shows.
 */
function comparable(value: unknown, generations: Map<string, number>): string {
  const ids = new Map<string, number>();
  return JSON.stringify(value, null, 1)
    .replace(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/g, (id) => {
      if (!ids.has(id)) ids.set(id, ids.size);
      return `id-${ids.get(id)}`;
    })
    .replace(/("streamGeneration": )"([\da-f]{32})"/g, (_, key, generation) => {
      if (!generations.has(generation))
        generations.set(generation, generations.size + 1);
      return `${key}"generation ${generations.get(generation)}"`;
    })
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/g, 'time');
}

interface IHiddenAction {
  readonly unit?: string;
  readonly fog?: boolean;
  readonly terrain?: (grid: IHexGrid) => void;
  readonly phase: GamePhase;
  /** What `guest` does in the one battle and leaves out in the other. */
  readonly order: (battle: CrewBattle) => IIntent['intent'];
  /** It ends the unit's part of the phase, as a pass does in the other. */
  readonly endsPart?: true;
  /** Nobody learns of it later in the battle either. */
  readonly staysHidden?: true;
}

const watching = (
  seats: IMatchMeta['seats'],
  ...players: readonly string[]
): IMatchMeta['seats'] =>
  players.reduce(
    (all, playerId) =>
      addSpectatorSeat(all, { playerId, displayName: playerId }),
    seats ?? [],
  );

const optionsFor = ({ unit, fog, terrain }: IHiddenAction): ICrewOptions => ({
  versus: true,
  separateGm: true,
  terrain,
  meta: (meta): IMatchMeta => ({
    ...meta,
    config: { ...meta.config, ...(fog ? { fogOfWar: true } : {}) },
    seats: watching(meta.seats, 'gm', 'eyes'),
    unitBootstrap: meta.unitBootstrap?.map((each) =>
      unit && each.unitId === 'unit-guest' ? { ...each, unitRef: unit } : each,
    ),
  }),
});

/** Orders of `host` that are refused, each for another reason. */
const REFUSED: readonly IIntent['intent'][] = [
  { kind: 'Pass', unitId: 'unit-guest' },
  { kind: 'Pass', unitId: 'nobody' },
  { kind: 'Stand', unitId: 'unit-host' },
  { kind: 'UnitOrder', unitId: 'unit-host', order: 'lay-mines' },
  { kind: 'Eject', unitId: 'unit-guest' },
  { kind: 'GmCorrection', correction: {} } as unknown as IIntent['intent'],
];

/** Opens the page of `playerId` anew, with the line on which orders are answered. */
async function open(running: CrewBattle, playerId: string): Promise<void> {
  // A watcher gives up the seat with the page and asks for one again.
  if (playerId === 'eyes') {
    const { seats } = await running.store.getMatchMeta(CREW_MATCH);
    await running.store.updateMatchMeta(CREW_MATCH, {
      seats: watching(seats, playerId),
    });
  }
  const page = crewSocket();
  running.sockets.set(playerId, page);
  expect(
    await running.host.admitSocket(page, playerId, `${playerId}-connection`),
  ).not.toBeNull();
  await running.host.handleSessionJoin(
    page,
    playerId,
    undefined,
    undefined,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
}

/** Orders name what their page has seen, as those of the real page do. */
function quoteHeads({ host, sockets }: CrewBattle): void {
  const handle = host.handleIntent;
  jest
    .spyOn(host, 'handleIntent')
    .mockImplementation((order, key, playerId, source) =>
      handle(
        quotingHead(order, sockets.get(playerId ?? '')?.frames ?? []),
        key,
        playerId,
        source,
      ),
    );
}

async function advance(
  running: CrewBattle,
  first = GameSide.Player,
): Promise<void> {
  clock += 10_000;
  const winner = pendingInitiativeWinner(running.host.getSessionForTests());
  if (!winner) return running.nextPhase('host');
  const player = winner === GameSide.Player ? 'host' : 'guest';
  expect(
    refusals(
      await running.order(player, {
        kind: 'AdvancePhase',
        firstMover: first,
      }),
    ),
  ).toEqual([]);
}

/** All that is told from the action on, moment by moment. */
async function toldOf(
  action: IHiddenAction,
  hidden: boolean,
): Promise<Record<string, string>> {
  resetCanonicalUnitService();
  clock = START;
  battle = await CrewBattle.open(optionsFor(action));
  const running = battle;
  quoteHeads(running);
  while (running.state.phase !== action.phase)
    await advance(running, GameSide.Opponent);
  await running.passUntil(() => running.activeUnitId === 'unit-guest');

  const told: Record<string, string> = {};
  const read = new Map<string, number>();
  const generations = new Map<string, number>();
  const note = (moment: string) => {
    for (const id of EYES) {
      const { frames } = running.sockets.get(id)!;
      told[`${moment}: ${id}`] = comparable(
        frames.slice(read.get(id) ?? 0),
        generations,
      );
      read.set(id, frames.length);
    }
    told[`${moment}: a friend's MekStation`] = comparable(
      [0, 5, 500].map((from) =>
        running.store.matchRecordPage(CREW_MATCH, from),
      ),
      generations,
    );
  };
  const comeBack = async (moment: string) => {
    for (const id of EYES) {
      if (running.sockets.has(id)) await running.drop(id);
      read.set(id, 0);
      await open(running, id);
    }
    note(moment);
  };
  /** The same name for the same order in both battles. */
  const give = async (
    playerId: string,
    intentId: string,
    intent: IIntent['intent'],
  ) => refusals(await running.order(playerId, intent, { intentId }));

  await comeBack('before');
  if (hidden)
    expect(
      await give('guest', 'the-hidden-one', action.order(running)),
    ).toEqual([]);
  if (!hidden || !action.endsPart)
    expect(
      await give('guest', 'the-pass', { kind: 'Pass', unitId: 'unit-guest' }),
    ).toEqual([]);
  note('after the action');

  for (const [index, intent] of REFUSED.entries())
    expect([
      intent.kind,
      await give('host', `refused-${index}`, intent),
    ]).toEqual([intent.kind, [expect.any(String)]]);
  note('refusals');
  await comeBack('back on the page');

  const caller = { playerId: 'host', matchId: CREW_MATCH };
  told['history'] = comparable(
    await createViewerHistoryService()
      .readTimeline('host', CREW_MATCH, { campaignSessionId: CREW_MATCH })
      .catch(String),
    generations,
  );
  told['lineage'] = comparable(
    await readMatchHistoryLineage(caller, 'match'),
    generations,
  );

  if (action.staysHidden) {
    // Long enough for a replay of more than one page.
    while (running.state.turn < 7) await advance(running);
    note('turns later');
    await comeBack('back on the page, turns later');
  }
  await running.restart();
  await comeBack('after a restart');
  return told;
}

/** A ridge between the two sides, higher than anything that stands. */
const ridge = ({ hexes }: IHexGrid): void => {
  for (const [key, hex] of Array.from(hexes))
    if (hex.coord.r === 0) hexes.set(key, { ...hex, elevation: 9 });
};

const attackWith =
  (weapon: string): IHiddenAction['order'] =>
  ({ state }) => ({
    kind: 'Attack',
    attackerId: 'unit-guest',
    targetId: 'unit-host',
    weaponIds: Object.keys(state.units['unit-guest']!.weaponFirepowerById!)
      .filter((id) => id.includes(weapon))
      .slice(0, 1),
  });

it.each<[string, IHiddenAction]>([
  [
    'mines laid out of sight',
    {
      unit: SQUAD,
      terrain: ridge,
      phase: GamePhase.Movement,
      order: () => ({
        kind: 'UnitOrder',
        unitId: 'unit-guest',
        order: 'lay-mines',
      }),
      staysHidden: true,
    },
  ],
  [
    'an attack that is still sealed',
    {
      phase: GamePhase.WeaponAttack,
      order: attackWith('lrm'),
      endsPart: true,
    },
  ],
  [
    'an attack that the rules refuse',
    {
      phase: GamePhase.WeaponAttack,
      order: attackWith('medium-laser'),
    },
  ],
  [
    'a move in a battle with fog of war',
    {
      fog: true,
      terrain: ridge,
      phase: GamePhase.Movement,
      order: ({ state }) => {
        const { position, facing } = state.units['unit-guest']!;
        return {
          kind: 'Move',
          unitId: 'unit-guest',
          to: { q: position.q, r: position.r + 1 },
          facing,
          movementType: MovementType.Walk,
        };
      },
      endsPart: true,
      staysHidden: true,
    },
  ],
])('tells nobody of %s', async (_, action) => {
  const without = await toldOf(action, false);
  await battle!.dispose();
  battle = undefined;
  expect(await toldOf(action, true)).toEqual(without);
});
