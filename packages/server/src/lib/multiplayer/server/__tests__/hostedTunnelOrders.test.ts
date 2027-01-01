/**
 * @jest-environment node
 *
 * The order into a tunnel on a real match: who may give it, what its own side
 * keeps of it, and what becomes of the trip when something else gets in the
 * way. What the others learn is in `hostedTunnelSecret.test.ts`.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IHex } from '@/types/gameplay';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  fogMirrorSession,
  readFogStream,
} from '@/lib/multiplayer/fogMirrorSession';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { MEKSTATION_TUNNELS } from '@/types/battlefield/Tunnel';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { IntentPayloadSchema } from '@/types/multiplayer/Protocol';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { hexDistance } from '@/utils/gameplay/hexMath';

import {
  comparable,
  openPage,
  quoteHeads,
  ridge,
} from './comparedBattles.test-helpers';
import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';
import {
  EAST,
  ENTRANCE,
  FAR,
  FRIEND,
  goBelow,
  layTunnel,
  MOLE,
  NEAR,
  openTunnelMatch,
  place,
  playUntil,
  untilEndOf,
  untilItMoves,
  type ITunnelMatch,
} from './tunnelMatch.test-helpers';

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  global.fetch = publicCatalogFetch();
  // A test sends a whole battle's orders at once.
  jest.spyOn(IntentRateLimiter.prototype, 'tryConsume').mockReturnValue(true);
});

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

async function toTheEntrance(setting?: ITunnelMatch): Promise<void> {
  battle = await openTunnelMatch(setting);
  quoteHeads(battle);
  await untilItMoves(battle);
}

const send = async (exit: unknown = NEAR, by = 'guest', unitId = MOLE) =>
  refusals(await battle.order(by, goBelow(exit, unitId)));

const REFUSED = [expect.stringContaining('INVALID_INTENT')];
const events = (): readonly IGameEvent[] =>
  battle.host.getSessionForTests().events;
const exitsChosen = () =>
  events().filter(({ type }) => type === GameEventType.TunnelExitChosen);
const due = () => battle.state.below?.[MOLE]?.comesUp;

/** The battle as the page of `id` shows it. */
function screenOf(id: string): IGameSession {
  const received = battle.sockets
    .get(id)!
    .frames.flatMap((frame) =>
      frame.kind === 'Event'
        ? [frame.event as IGameEvent]
        : frame.kind === 'ReplayChunk'
          ? (frame.events as readonly IGameEvent[])
          : [],
    )
    // Events come without their number in the record: the screen counts them.
    .map((event, sequence) => ({ ...event, sequence }));
  const stream = readFogStream(received);
  return stream?.kind === 'view'
    ? fogMirrorSession(stream)!
    : hydrateGameSessionFromEvents(CREW_MATCH, stream?.record ?? received);
}

const MODES: readonly [string, ITunnelMatch][] = [
  ['an open battle', {}],
  ['hidden information', { fog: true }],
];

describe('the order', () => {
  it.each(MODES)('is refused to the sender alone, in %s', async (_, mode) => {
    await toTheEntrance(mode);
    const before = events();
    const heard = battle.sockets.get('host')!.frames.length;
    for (const exit of [
      // No entrance, the one it stands in, off the map, and no hex at all.
      { q: 0, r: 0 },
      ENTRANCE,
      { q: 400, r: 0 },
      { q: '2', r: 1 },
      null,
    ])
      expect([exit, await send(exit)]).toEqual([
        exit,
        [expect.stringMatching(/INVALID_INTENT|PROTOCOL/)],
      ]);
    // Of the same side, but it is no infantry and not its turn.
    expect(await send(NEAR, 'guest', FRIEND)).toEqual(REFUSED);
    expect(await send(NEAR, 'gm')).toEqual(REFUSED);
    expect(await send(NEAR, 'eyes')).toEqual(REFUSED);
    expect(battle.sockets.get('host')!.frames).toHaveLength(heard);
    expect(await send(NEAR, 'host')).toEqual(REFUSED);
    expect(events()).toEqual(before);
  });

  it.each([
    ['taken', 12, 0],
    ['refused, it would come up too late', 2, 1],
  ] as const)(
    'tells its player nothing of an unseen enemy at the exit when it is %s',
    async (_, turnLimit, refused) => {
      const answers: string[] = [];
      for (const enemy of [FAR, { q: 9, r: 2 }]) {
        await toTheEntrance({
          fog: true,
          turnLimit,
          options: {
            terrain: (grid) => {
              ridge(grid);
              // High ground all round the exit hides who stands in it.
              const hexes = grid.hexes as Map<string, IHex>;
              for (const [key, hex] of Array.from(hexes))
                if (hexDistance(hex.coord, FAR) === 1)
                  hexes.set(key, { ...hex, elevation: 9 });
              layTunnel(grid);
            },
          },
        });
        await place(battle, { 'unit-host': enemy });
        const seen = battle.sockets.get('guest')!.frames.length;
        const answer = await battle.order('guest', goBelow(FAR), {
          intentId: 'the-trip',
        });
        expect(refusals(answer)).toHaveLength(refused);
        const told = battle.sockets.get('guest')!.frames.slice(seen);
        expect(JSON.stringify(told)).not.toContain('unit-host');
        answers.push(comparable(told));
        await battle.dispose();
        resetCanonicalUnitService();
      }
      expect(answers[0]).toEqual(answers[1]);
    },
  );

  it.each(MODES)('counts once when sent twice, in %s', async (_, mode) => {
    await toTheEntrance(mode);
    const order = () =>
      battle.order('guest', goBelow(NEAR), { intentId: 'twice' });
    expect(refusals(await order())).toEqual([]);
    const after = events();
    // The same page sends it again, then another one with another exit.
    await order();
    expect(await send(EAST)).toEqual(REFUSED);
    expect(events()).toEqual(after);
    expect(due()).toEqual({ exit: NEAR, due: 2 });
  });

  it('comes too late once the unit had its turn', async () => {
    await toTheEntrance();
    expect(refusals(await battle.pass('guest', MOLE))).toEqual([]);
    expect(await send()).toEqual(REFUSED);
    await playUntil(battle, () => battle.state.phase !== 'movement');
    expect(await send()).toEqual(REFUSED);
    expect(exitsChosen()).toEqual([]);
  });

  it('is not kept by half when the server stops between its two events', async () => {
    await toTheEntrance();
    const before = events();
    const db = Reflect.get(battle.store, 'db') as {
      exec(sql: string): void;
    };
    db.exec(`CREATE TEMP TRIGGER stops BEFORE INSERT ON main.mp_match_events
      WHEN NEW.event_json LIKE '%tunnel_exit_chosen%'
      BEGIN SELECT RAISE(ABORT, 'the server stopped'); END`);
    expect(await send()).toEqual([expect.stringContaining('STORE_FAILURE')]);
    expect(await battle.store.getEvents(CREW_MATCH)).toHaveLength(
      before.length,
    );
    await battle.restart();
    for (const id of ['gm', 'host', 'guest']) await openPage(battle, id);
    quoteHeads(battle);
    expect(battle.state.units[MOLE]!.position).toEqual(ENTRANCE);
    expect(battle.state.below).toBeUndefined();
    expect(await send()).toEqual([]);
    expect(due()).toEqual({ exit: NEAR, due: 2 });
  });
});

describe.each(MODES)('its own side, in %s', (_, mode) => {
  it('keeps the exit and the round', async () => {
    await toTheEntrance(mode);
    expect(await send()).toEqual([]);
    const ordered = events().at(-1)!.sequence;
    const trip = { tunnelId: 'north', comesUp: { exit: NEAR, due: 2 } };
    const held = () => screenOf('guest').currentState.below?.[MOLE];
    expect(held()).toMatchObject(trip);

    await battle.drop('guest');
    await openPage(battle, 'guest');
    expect(held()).toMatchObject(trip);

    await battle.restart();
    for (const id of ['gm', 'host', 'guest']) await openPage(battle, id);
    quoteHeads(battle);
    expect(held()).toMatchObject(trip);

    await untilEndOf(battle, 2);
    await battle.rewindTo(ordered);
    await openPage(battle, 'guest');
    expect(held()).toMatchObject(trip);
  });

  it('holds the same battle as the server and the other screen once it is up', async () => {
    await toTheEntrance(mode);
    expect(await send()).toEqual([]);
    await playUntil(battle, () => battle.state.below === undefined);
    const { units, turn, phase } = battle.state;
    expect(units[MOLE]!.position).toEqual(NEAR);
    for (const id of ['guest', 'host']) {
      const live = screenOf(id).currentState;
      expect([id, live.turn, live.phase, live.below]).toEqual([
        id,
        turn,
        phase,
        undefined,
      ]);
      expect(live.units[MOLE]!.position).toEqual(NEAR);
      // Without hidden information every unit, whole.
      if (!mode.fog) expect(live.units).toEqual(units);
      await battle.drop(id);
      await openPage(battle, id);
      expect(screenOf(id).currentState.units).toEqual(live.units);
    }
  });

  it('can give up with the unit below, and then everybody reads the order', async () => {
    await toTheEntrance(mode);
    expect(await send()).toEqual([]);
    const secret = GameEventType.TunnelExitChosen;
    const sentTo = (id: string) =>
      JSON.stringify(battle.sockets.get(id)!.frames);
    // A game master who plays no side reads it, as the hex a reinforcement
    // arrives in.
    expect(sentTo('gm')).toContain(secret);
    expect(sentTo('host')).not.toContain(secret);
    const library = makeTempFolder('tunnel-replay-');
    jest.replaceProperty(process.env, 'NODE_ENV', 'development');
    jest.spyOn(process, 'cwd').mockReturnValue(library);
    expect(
      refusals(
        await battle.order('guest', {
          kind: 'Concede',
          side: GameSide.Opponent,
        }),
      ),
    ).toEqual([]);
    expect(battle.state.status).toBe(GameStatus.Completed);
    expect(battle.state.result?.winner).toBe(GameSide.Player);
    await openPage(battle, 'host');
    expect(
      screenOf('host').events.filter(({ type }) => type === secret),
    ).toMatchObject([{ payload: { unitId: MOLE, exit: NEAR, due: 2 } }]);
    // The replay that is kept of the battle has it too.
    const file = `simulation-reports/pvp/${CREW_MATCH}.jsonl`;
    const replay = loadReplayLibraryNdjson(
      await readFile(path.join(library, file), 'utf8'),
      CREW_MATCH,
    );
    if (replay.kind !== 'loaded') throw new Error('The replay did not load');
    expect(replay.events.filter(({ type }) => type === secret)).toHaveLength(1);
  });

  it('goes on below while its player is gone, and nobody is told of more', async () => {
    await toTheEntrance(mode);
    expect(await send()).toEqual([]);
    fakeTimeouts();
    await battle.lose('guest');
    expect(due()).toEqual({ exit: NEAR, due: 2 });
    await openPage(battle, 'guest');
    await playUntil(battle, () => battle.state.below === undefined);
    expect(battle.state.units[MOLE]!.position).toEqual(NEAR);
  });
});

it('ends the battle with the last other unit of its side, and not before', async () => {
  await toTheEntrance();
  expect(await send()).toEqual([]);
  await playUntil(battle, () => battle.activeUnitId === FRIEND);
  expect(
    refusals(await battle.order('guest', { kind: 'Eject', unitId: FRIEND })),
  ).toEqual([]);
  // A unit in a tunnel still fights for its side.
  expect(battle.state.status).toBe(GameStatus.Active);
  await playUntil(battle, () => battle.state.below === undefined);
  expect(battle.state.units[MOLE]!.position).toEqual(NEAR);
  expect(battle.state.status).toBe(GameStatus.Active);
});

describe('a co-op mission', () => {
  const open = async () => {
    battle = await CrewBattle.open({
      mapRadius: 12,
      unitRefs: { [MOLE]: 'infantry:foot-platoon-rifle' },
      terrain: layTunnel,
      meta: (meta): IMatchMeta => ({
        ...meta,
        config: { ...meta.config, optionalRules: [MEKSTATION_TUNNELS] },
      }),
    });
    await place(battle, { [MOLE]: ENTRANCE });
    quoteHeads(battle);
    fakeTimeouts();
    await battle.untilActive(MOLE);
    await playUntil(battle, () => battle.state.phase === 'movement');
    await battle.untilActive(MOLE);
  };

  it('lets each player send only their own unit, and a stand-in the units they play', async () => {
    await open();
    // All three are on one side; the unit belongs to `guest`.
    expect(await send(NEAR, 'host')).toEqual(REFUSED);
    expect(await send(NEAR, 'ally')).toEqual(REFUSED);
    await battle.lose('guest');
    expect(await send(NEAR, 'ally')).toEqual(REFUSED);
    expect(await send(NEAR, 'host')).toEqual([]);
    expect(due()).toEqual({ exit: NEAR, due: 2 });
  });

  it('hands over a unit that is below', async () => {
    await open();
    expect(await send()).toEqual([]);
    await battle.lose('guest');
    expect(battle.state.below?.[MOLE]?.unit.controllerPlayerId).toBe('host');
    await battle.join('guest');
    await battle.join('host');
    expect(screenOf('host').currentState.below?.[MOLE]?.comesUp).toEqual({
      exit: NEAR,
      due: 2,
    });
  });
});

it('carries an exit and nothing else', () => {
  const reads = (exit: unknown) =>
    IntentPayloadSchema.safeParse(goBelow(exit)).success;
  expect(reads(NEAR)).toBe(true);
  for (const exit of [{ ...NEAR, due: 1 }, { q: 0.5, r: 0 }, { q: 1 }, null])
    expect([exit, reads(exit)]).toEqual([exit, false]);
});

it('opens with an app that does not know tunnels only after a reload', async () => {
  await toTheEntrance();
  const old = crewSocket();
  await battle.host.admitSocket(old, 'host', 'old-page');
  // The newest app before tunnels read records up to this version.
  await battle.host.handleSessionJoin(
    old,
    'host',
    undefined,
    undefined,
    undefined,
    4,
  );
  expect(old.frames).toContainEqual(
    expect.objectContaining({
      kind: 'Error',
      reason: 'reload-required: Reload this tab to open this match.',
    }),
  );
  expect(JSON.stringify(old.frames)).not.toContain('game_created');
});
