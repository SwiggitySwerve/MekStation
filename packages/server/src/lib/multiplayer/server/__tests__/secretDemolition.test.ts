/**
 * A hosted match without fog in which `guest` lays demolition charges: the
 * other player learns of them when they explode, and still knows whose turn
 * it is.
 */
import type { IChargeChoice, IGameEvent, UnitOrder } from '@/types/gameplay';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import {
  createViewerHistoryService,
  readMatchHistoryLineage,
} from '@/api-routes/matchHistoryViewerChain';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  GameEventType,
  GamePhase,
  GameSide,
  TerrainType,
} from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { DurableMatchStore } from '../DurableMatchStore';
import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  refusals,
} from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const SAPPERS = 'infantry:foot-platoon-fwlm-sappers-2315+';
/** Where the platoon deploys. */
const DEPOT = { q: -2, r: -5 };

const realFetch = global.fetch;
let battle: CrewBattle;
let clock: number;

/**
 * `guest` has the platoon in the depot, `host` an Atlas. `gm` plays no side: in
 * a match with seats from a watcher's seat, else as a member without a side. The
 * journal holds the battle only with `authority`. `host` names who hosts it.
 */
async function open(
  seated: boolean,
  authority = false,
  host = 'gm',
): Promise<void> {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
  battle = await CrewBattle.open({
    authority,
    versus: true,
    separateGm: true,
    meta: (meta) => ({
      ...meta,
      hostPlayerId: host,
      seats: seated
        ? [
            ...(meta.seats ?? []),
            {
              slotId: 'spectator-1',
              side: 'Alpha',
              seatNumber: 1,
              kind: 'spectator',
              occupant: { playerId: 'gm', displayName: 'gm' },
              ready: true,
            },
          ]
        : undefined,
      unitBootstrap: meta.unitBootstrap?.map((unit) =>
        unit.unitId === 'unit-guest' ? { ...unit, unitRef: SAPPERS } : unit,
      ),
    }),
    terrain: ({ hexes }) => {
      const key = coordToKey(DEPOT);
      hexes.set(key, {
        ...hexes.get(key)!,
        terrain: terrainStringFromFeatures([
          {
            type: TerrainType.Building,
            level: 1,
            buildingId: 'depot',
            constructionFactor: 15,
          },
        ]),
      });
    },
  });
  // Each phase comes a while after the last, inside the server's rate limit.
  clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => clock);
}

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/** The battle as the frames sent to this player's screen tell it. */
function screen(playerId: string) {
  const events = battle.sockets.get(playerId)!.frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { ...(frame.event as IGameEvent), sequence: frame.deliverySequence },
      ];
    return frame.kind === 'ReplayChunk'
      ? frame.events.map((event, index) => ({
          ...(event as IGameEvent),
          sequence: frame.deliverySequences?.[index],
        }))
      : [];
  });
  return buildMirrorSession(events)!;
}

const ordersOn = (playerId: string) =>
  screen(playerId)
    .events.filter(({ type }) => type === GameEventType.UnitOrderGiven)
    .map(({ payload }) => (payload as { order: UnitOrder }).order);

const chargesOn = (playerId: string) => {
  const { units, demolitionCharges = [] } = screen(playerId).currentState;
  return {
    laying: units['unit-guest'].layingCharges !== undefined,
    set: demolitionCharges.length,
  };
};

/** Both screens name the unit the server waits for. */
function expectSameTurn(): void {
  const { phase, turn } = battle.state;
  for (const playerId of ['host', 'guest', 'gm'])
    expect([
      playerId,
      turn,
      phase,
      getActivePhaseUnitId(screen(playerId)),
    ]).toEqual([playerId, turn, phase, battle.activeUnitId]);
}

/** On to the next `phase`, until `unitId` is the one to act in it. */
async function next(phase: GamePhase, unitId: string): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    clock += 10_000;
    const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
    // The winner of the initiative says who moves first.
    if (winner)
      expect(
        refusals(
          await battle.order(winner === GameSide.Player ? 'host' : 'guest', {
            kind: 'AdvancePhase',
            firstMover: GameSide.Player,
          }),
        ),
      ).toEqual([]);
    else await battle.nextPhase('host');
    expectSameTurn();
    if (battle.state.phase === phase) break;
  }
  expect(battle.state.phase).toBe(phase);
  await battle.passUntil(() => battle.activeUnitId === unitId);
}

const nextWeaponPhase = () => next(GamePhase.WeaponAttack, 'unit-guest');

const order = async (unitOrder: UnitOrder, charge?: IChargeChoice) =>
  expect(
    refusals(
      await battle.order('guest', {
        kind: 'UnitOrder',
        unitId: 'unit-guest',
        order: unitOrder,
        charge,
      }),
    ),
  ).toEqual([]);

it.each([
  ['a member without a side', false],
  ['on a watcher seat', true],
])(
  'tells the other player of demolition charges when they explode, the game master being %s',
  async (_, seated) => {
    await open(seated);
    await nextWeaponPhase();
    expect(battle.state.units['unit-guest'].position).toEqual(DEPOT);
    await order('lay-charges');
    expect(chargesOn('host')).toEqual({ laying: false, set: 0 });
    for (const playerId of ['guest', 'gm'])
      expect([playerId, chargesOn(playerId)]).toEqual([
        playerId,
        { laying: true, set: 0 },
      ]);

    await nextWeaponPhase();
    await order('set-charges');
    await nextWeaponPhase();
    const [{ hex, damage }] = battle.state.demolitionCharges!;
    await order('detonate-charges', { hex, damage });
    expect(
      screen('guest')
        .events.filter(({ type }) => type === GameEventType.UnitOrderGiven)
        .at(-1)?.payload,
    ).toMatchObject({ charge: { hex, damage } });
    expect(ordersOn('host')).toEqual([]);
    expect(chargesOn('host')).toEqual({ laying: false, set: 0 });
    for (const playerId of ['guest', 'gm']) {
      expect(ordersOn(playerId)).toEqual([
        'lay-charges',
        'set-charges',
        'detonate-charges',
      ]);
      expect(chargesOn(playerId)).toEqual({ laying: false, set: 1 });
    }
    // The same for a screen that comes back.
    await battle.drop('host');
    await battle.join('host');
    expect(ordersOn('host')).toEqual([]);
    expectSameTurn();

    await nextWeaponPhase();
    for (const playerId of ['host', 'guest', 'gm']) {
      const { events, currentState } = screen(playerId);
      expect(
        events
          .filter(({ type }) => type === GameEventType.HexAttackResolved)
          .map(({ payload }) => payload),
      ).toMatchObject([{ hex: DEPOT, weaponName: 'Demolition Charge' }]);
      expect(
        currentState.terrainOverrides?.[coordToKey(DEPOT)]?.terrain,
      ).not.toContain(TerrainType.Building);
    }
  },
);

it('tells everyone of the charges when the battle ends, and copies its record in full', async () => {
  await open(true);
  await nextWeaponPhase();
  await order('lay-charges');
  await nextWeaponPhase();
  await order('set-charges');
  const recordFor = (store: DurableMatchStore) => {
    const page = battle.store.matchRecordPage(CREW_MATCH, 0);
    if (page.kind !== 'copy') throw new Error(page.message);
    const result = store.adoptMatchRecord({
      header: page.header,
      entries: page.entries,
      expectedSigner: page.entries[0]!.signer!,
      keptFrom: 'home',
      finished: page.finished,
    });
    expect(result).toMatchObject({ kind: 'accepted', stateDiffersAt: null });
    return store.getEvents(CREW_MATCH);
  };
  const isOrder = ({ type }: IGameEvent) =>
    type === GameEventType.UnitOrderGiven;
  const friend = new DurableMatchStore({ path: ':memory:' });
  try {
    expect(battle.store.matchRecordPage(CREW_MATCH, 0).kind).toBe('refused');
    expect(ordersOn('host')).toEqual([]);

    expect(
      refusals(await battle.order('host', { kind: 'Concede', side: 'player' })),
    ).toEqual([]);
    const all = await recordFor(friend);
    expect(all).toEqual(await battle.store.getEvents(CREW_MATCH));
    expect(all.filter(isOrder)).toHaveLength(2);
  } finally {
    friend.close();
  }
  // Told once each, and before the end: that stays the last word.
  for (const playerId of ['host', 'guest', 'gm']) {
    expect([playerId, ordersOn(playerId)]).toEqual([
      playerId,
      ['lay-charges', 'set-charges'],
    ]);
    expect(
      screen(playerId).events.findLast(
        ({ type }) =>
          type === GameEventType.GameEnded ||
          type === GameEventType.UnitOrderGiven,
      )?.type,
    ).toBe(GameEventType.GameEnded);
  }
});

it('tells a player who was away of the charges when they come back after the end', async () => {
  await open(true, false, 'guest');
  await nextWeaponPhase();
  await order('lay-charges');
  const { frames } = battle.sockets.get('host')!;
  const last = frames.flatMap((frame) =>
    frame.kind === 'Event' ? [frame.deliverySequence ?? -1] : [],
  );
  await battle.drop('host');
  expect(
    refusals(
      await battle.order('guest', { kind: 'Concede', side: 'opponent' }),
    ),
  ).toEqual([]);

  const socket = crewSocket();
  await battle.host.admitSocket(socket, 'host');
  await battle.host.handleSessionJoin(
    socket,
    'host',
    undefined,
    CREW_MATCH,
    Math.max(...last),
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  const missed = socket.frames.flatMap((frame) =>
    frame.kind === 'ReplayChunk' ? (frame.events as IGameEvent[]) : [],
  );
  expect(missed.map(({ type }) => type)).toEqual(
    expect.arrayContaining([
      GameEventType.UnitOrderGiven,
      GameEventType.GameEnded,
    ]),
  );
});

it('still tells the other player of every other order', async () => {
  await open(true);
  await next(GamePhase.Movement, 'unit-host');
  expect(
    refusals(
      await battle.order('host', {
        kind: 'UnitOrder',
        unitId: 'unit-host',
        order: 'shut-down',
      }),
    ),
  ).toEqual([]);
  expect(ordersOn('guest')).toEqual(['shut-down']);
});

/** The export of the battle for one member, as `GET .../export` answers it. */
const exportFor = (playerId: string) =>
  createViewerHistoryService().exportForViewer(playerId, CREW_MATCH, {
    streamType: 'match',
    streamId: CREW_MATCH,
  });

/**
 * The export reads the journal's root branch, where no battle is recorded, so
 * it is empty. This points it at the branch that holds the battle.
 */
function readRecordedBranch(): void {
  const read = SQLiteEventJournal.prototype.readStream;
  jest
    .spyOn(SQLiteEventJournal.prototype, 'readStream')
    .mockImplementation(function (this: SQLiteEventJournal, request) {
      return read.call(this, {
        ...request,
        branchId: MATCH_BASELINE_BRANCH_ID,
      });
    });
}

const exportedEvents = async (playerId: string) =>
  (await exportFor(playerId)).stream.facts.map(
    ({ payload }) =>
      (payload as unknown as { matchEvent: IGameEvent }).matchEvent,
  );

it('exports a running battle only as far as its screen was told', async () => {
  await open(true, true);
  await nextWeaponPhase();
  await order('lay-charges');
  expect((await exportFor('host')).stream.facts).toEqual([]);

  readRecordedBranch();
  const exportedOrders = async (playerId: string) =>
    (await exportedEvents(playerId))
      .filter(({ type }) => type === GameEventType.UnitOrderGiven)
      .map(({ payload }) => (payload as { order: UnitOrder }).order);
  expect(await exportedOrders('host')).toEqual([]);
  expect(await exportedOrders('guest')).toEqual(['lay-charges']);
  expect(await exportedOrders('gm')).toEqual(['lay-charges']);
  for (const playerId of ['host', 'guest', 'gm'])
    expect([
      playerId,
      (await exportedEvents(playerId)).map(({ id }) => id),
    ]).toEqual([playerId, screen(playerId).events.map(({ id }) => id)]);
  const exported = JSON.stringify(await exportFor('host'));
  expect(exported).not.toContain('"sequence":');
  expect(exported).not.toMatch(/"expectedPostStateDigest":"/);

  // Once the battle is over nothing is kept back.
  await battle.store.closeMatch(CREW_MATCH);
  expect(await exportedOrders('host')).toEqual(['lay-charges']);
});

it('tells a player no count of recorded events, which would give an order away', async () => {
  await open(true, true);
  await nextWeaponPhase();
  const lineageOf = (playerId: string) =>
    readMatchHistoryLineage({ playerId, matchId: CREW_MATCH }, 'match');
  const before = await lineageOf('host');
  const recorded = () =>
    getSQLiteService()
      .getDatabase()
      .prepare('SELECT COUNT(*) AS events FROM event_journal_events')
      .get() as { events: number };
  const count = recorded().events;
  expect(before.effectiveHead?.branchId).toBe(MATCH_BASELINE_BRANCH_ID);
  await order('lay-charges');
  expect(recorded().events).toBeGreaterThan(count);
  expect(await lineageOf('host')).toEqual(before);
});
