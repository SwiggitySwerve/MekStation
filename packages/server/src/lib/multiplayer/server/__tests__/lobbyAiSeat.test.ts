/** A computer seat in a hosted lobby plays its own units on the server. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import { battleConditions } from '@/constants/scenario/battleConditions';
import { buildMatchRoster } from '@/lib/multiplayer/matchRoster';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { TerrainPreset } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats, type TeamLayout } from '@/types/multiplayer/Lobby';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { nameMatchUnits } from '../matchUnitAdmission';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { fakeTimeouts } from './coopUnitControl.test-helpers';

const MATCH = 'lobby-ai-seat';
let dir: string;
let store: DurableMatchStore;
let host: ServerMatchHost | undefined;
let nextIntent = 0;

async function openLobby(
  layout: TeamLayout,
  hostSlot: string,
  units = buildDefaultMatchUnitBootstrap(layout, 8),
  config: Partial<IMatchMeta['config']> = {},
): Promise<void> {
  // The catalog is not served under Jest: fly the same Atlas in every seat.
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'AI Seat',
    data: { ...atlas, id: 'ignored', variant: 'AI Seat' },
  });
  if (!created.success || !created.data) throw new Error('no fixture unit');
  const unitRef = created.data.id;
  const now = new Date().toISOString();
  const meta: IMatchMeta = {
    matchId: MATCH,
    hostPlayerId: 'host',
    playerIds: ['host'],
    sideAssignments: [{ playerId: 'host', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 5, ...config },
    layout,
    seats: defaultSeats(layout).map((seat) =>
      seat.slotId === hostSlot
        ? { ...seat, occupant: { playerId: 'host', displayName: 'Host' } }
        : seat,
    ),
    roomCode: 'ABCDEF',
    unitBootstrap: units.map((unit) => ({
      ...unit,
      unitRef,
    })),
  };
  await store.createMatch(meta);
  host = ServerMatchHost.create(
    MATCH,
    store,
    await buildMatchHostBootstrapFromMeta(meta, { diceSeed: 1 }),
  );
  await host.whenOpeningSaved();
  await host.admitSocket(
    { readyState: 1, send: () => undefined, close: () => undefined },
    'host',
  );
}

async function send(
  intent: IIntent['intent'],
  playerId = 'host',
): Promise<readonly IServerMessage[]> {
  nextIntent += 1;
  const messages = await host!.handleIntent(
    {
      kind: 'Intent',
      matchId: MATCH,
      ts: new Date().toISOString(),
      playerId,
      intentId: `intent-${nextIntent}`,
      intent,
    },
    `${playerId}-connection`,
    playerId,
  );
  return messages;
}

async function accept(
  intent: IIntent['intent'],
  playerId = 'host',
): Promise<void> {
  const messages = await send(intent, playerId);
  expect(messages.filter((message) => message.kind === 'Error')).toEqual([]);
}

/** Pass every activation of the named units and advance until turn 2. */
async function playFirstTurn(ownUnits: readonly string[]): Promise<void> {
  for (let step = 0; step < 60; step += 1) {
    const session = host!.getSessionForTests();
    if (session.currentState.turn >= 2) return;
    const winner = pendingInitiativeWinner(session);
    const unitId = getActivePhaseUnitId(session);
    if (winner !== null) {
      await accept({ kind: 'AdvancePhase', firstMover: winner });
    } else if (unitId !== null) {
      // Any other unit still waiting here is a computer seat not playing.
      expect(ownUnits).toContain(unitId);
      await accept({ kind: 'Pass', unitId });
    } else {
      await accept({ kind: 'AdvancePhase' });
    }
  }
  throw new Error('the first turn never ended');
}

/** Seat each guest, launch, then drop every guest so the battle pauses. */
async function launchThenDrop(
  guests: readonly (readonly [playerId: string, slotId: string])[],
  frames: IServerMessage[],
): Promise<void> {
  const sockets: Parameters<ServerMatchHost['detachSocket']>[0][] = [];
  await host!.admitSocket(
    {
      readyState: 1,
      send: (data: string) => frames.push(JSON.parse(data) as IServerMessage),
      close: () => undefined,
    },
    'host',
  );
  for (const [playerId, slotId] of guests) {
    await accept({ kind: 'OccupySeat', slotId }, playerId);
    await accept({ kind: 'SetReady', slotId, ready: true }, playerId);
    const socket = {
      readyState: 1,
      send: () => undefined,
      close: () => undefined,
    };
    await host!.admitSocket(socket, playerId);
    sockets.push(socket);
  }
  await accept({ kind: 'SetReady', slotId: 'alpha-1', ready: true });
  await accept({ kind: 'LaunchMatch' });
  fakeTimeouts();
  for (const socket of sockets) host!.detachSocket(socket);
  for (let step = 0; step < 100; step += 1) {
    if (
      host!.isPausedForReconnect() &&
      host!.getAwaitedSlotsForTests().length === guests.length
    ) {
      // From now on they count as away.
      jest.advanceTimersByTime(20_000);
      jest.useRealTimers();
      await host!.whenIdle();
      return;
    }
    await host!.whenIdle();
  }
  throw new Error('the battle never waited for the dropped players');
}

async function lockedUnits(): Promise<ReadonlySet<string | undefined>> {
  return new Set(
    (await store.getEvents(MATCH))
      .filter((event) => event.type === GameEventType.MovementLocked)
      .map((event) => event.actorId),
  );
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'lobby-ai-'));
  resetSQLiteService();
  resetUnitRepository();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  store = new DurableMatchStore({
    path: path.join(dir, 'matches.db'),
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
  _setDefaultMatchStoreForTests(store);
});

afterEach(async () => {
  await host?.closeMatch();
  store.close();
  _resetDefaultMatchStore();
  resetUnitRepository();
  resetSQLiteService();
  host = undefined;
  await rm(dir, { recursive: true, force: true });
});

it.each([
  { name: 'enemy side', layout: '1v1', own: 'alpha-1' },
  { name: 'first side', layout: '1v1', own: 'bravo-1' },
  { name: 'team mate and enemies', layout: '2v2', own: 'alpha-2' },
] as const)(
  'plays the computer seats through a whole turn: $name',
  async ({ layout, own }) => {
    await openLobby(layout, own);
    const units = buildDefaultMatchUnitBootstrap(layout, 8);
    const seats = defaultSeats(layout);
    const ownUnit = units[seats.findIndex((seat) => seat.slotId === own)];
    for (const seat of seats) {
      if (seat.slotId !== own)
        await accept({ kind: 'SetAiSlot', slotId: seat.slotId });
    }
    await accept({ kind: 'SetReady', slotId: own, ready: true });
    await accept({ kind: 'LaunchMatch' });

    await playFirstTurn([ownUnit.unitId]);

    expect(await lockedUnits()).toEqual(
      new Set(units.map((unit) => unit.unitId)),
    );
  },
);

it('takes over a dropped player seat in a battle already running', async () => {
  await openLobby('1v1', 'alpha-1');
  await launchThenDrop([['guest', 'bravo-1']], []);
  expect(host!.isPausedForReconnect()).toBe(true);

  await accept({ kind: 'MarkSeatAi', slotId: 'bravo-1' });

  const units = buildDefaultMatchUnitBootstrap('1v1', 8);
  await playFirstTurn([units[0].unitId]);
  expect(await lockedUnits()).toEqual(
    new Set(units.map((unit) => unit.unitId)),
  );
});

it('names only the seats still awaited after one is handed over', async () => {
  const frames: IServerMessage[] = [];
  await openLobby('2v2', 'alpha-1');
  await accept({ kind: 'SetAiSlot', slotId: 'bravo-2' });
  await launchThenDrop(
    [
      ['mate', 'alpha-2'],
      ['rival', 'bravo-1'],
    ],
    frames,
  );

  await accept({ kind: 'MarkSeatAi', slotId: 'alpha-2' });

  const pauses = frames.filter((frame) => frame.kind === 'MatchPaused');
  expect(pauses[pauses.length - 1]).toMatchObject({
    pendingSlots: ['bravo-1'],
  });
});

it('tells a guest the setup and the unit each seat starts with', async () => {
  const roster = nameMatchUnits(
    buildMatchRoster('2v2', { 'alpha-2': { unitRef: 'locust-lct-1v' } }, 8),
  );
  await openLobby('2v2', 'alpha-1', roster, {
    terrain: TerrainPreset.HeavyWoods,
    mapNumber: 7,
    customObjective: 'Reach the bridge',
    optionalRules: ['quirks_off'],
    environmentalConditions: battleConditions({ light: 'night' }),
  });
  const frames: IServerMessage[] = [];
  await host!.admitSocket(
    {
      readyState: 1,
      send: (data) => frames.push(JSON.parse(data) as IServerMessage),
      close: () => undefined,
    },
    'guest',
  );
  await accept({ kind: 'SetAiSlot', slotId: 'bravo-2' });

  const last = frames.filter((frame) => frame.kind === 'LobbyUpdated').pop();
  const setup = last?.kind === 'LobbyUpdated' ? last.match : undefined;
  expect(setup).toEqual({
    mapRadius: 8,
    terrain: TerrainPreset.HeavyWoods,
    mapNumber: 7,
    roles: {
      reveals: [],
      goesBack: [{ playerId: 'host', displayName: 'Host' }],
    },
    goal: 'Custom Objective · 5\u00a0Turns',
    rules: [
      'Heavy Woods Terrain',
      'Reach the bridge',
      'Use Design Quirks: Off',
      'Full Moon, Clear',
    ],
    units: {
      'alpha-1': ['Atlas AS7-D'],
      'alpha-2': ['Locust LCT-1V'],
      'bravo-1': ['Marauder MAD-3R 1'],
      'bravo-2': ['Marauder MAD-3R 2'],
    },
  });
  for (const { id, name } of host!.getSessionForTests().units) {
    const [side, seat] = id.split('-');
    const slotId = `${side === 'player' ? 'alpha' : 'bravo'}-${seat}`;
    expect(setup?.units[slotId]).toEqual([name]);
  }
});

it('names no unit in the lobby of a match with fog of war', async () => {
  await openLobby('1v1', 'alpha-1', undefined, { fogOfWar: true });
  const [update] = await send({ kind: 'SetAiSlot', slotId: 'bravo-1' });
  expect(update).toMatchObject({ kind: 'LobbyUpdated', match: { units: {} } });
});

it('refuses to launch a match no player sits in', async () => {
  await openLobby('1v1', 'alpha-1');
  await accept({ kind: 'SetAiSlot', slotId: 'alpha-1' });
  await accept({ kind: 'SetAiSlot', slotId: 'bravo-1' });

  const refused = await send({ kind: 'LaunchMatch' });

  expect(refused.some((message) => message.kind === 'Error')).toBe(true);
  expect((await store.getMatchMeta(MATCH)).status).toBe('lobby');
});
