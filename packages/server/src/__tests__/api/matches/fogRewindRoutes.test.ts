/**
 * Going back in a battle with hidden information: the list of points, the
 * preview and the confirmation, through the shipped routes, the stores a server
 * runs on and a live match host with connected devices.
 */
import type { NextApiHandler } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay';
import type { ISideLearned } from '@/types/gameplay/FogRewind';
import type { FogAudience } from '@/types/gameplay/FogView';

import {
  deviceView,
  framesFor,
  hostedFogBattle,
  severalSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import {
  delivered,
  fogMeta,
  frameOf,
  heldBy,
  hostOf,
  join,
  MATCH,
  type IFogSeating,
  type IRecordedSocket,
} from '@/lib/multiplayer/server/__tests__/fogStreams.test-helpers';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { rewindHostRefusal } from '@/lib/multiplayer/server/history/CombatRewindBoundary';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { getMatchHostRegistry } from '@/lib/multiplayer/server/MatchHostRegistry';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import headHandler from '@/pages/api/matches/[id]/head';
import commitHandler from '@/pages/api/matches/[id]/rewind-commit';
import previewHandler from '@/pages/api/matches/[id]/rewind-preview';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType, GameSide } from '@/types/gameplay';

import { type IHolder, mintHolder } from '../campaigns/campaignRouteFixture';

/** Events in one order of the recorded battle, as this test stores it. */
const ORDER = 5;

let dir: string;
let store: DurableMatchStore;
let master: IHolder;
let players: readonly IHolder[];
let eyes: IHolder;
let record: readonly IGameEvent[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'fog-rewind-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'route.db') }).initialize();
  store = new DurableMatchStore({ path: ':memory:' });
  _setDefaultMatchStoreForTests(store);
  _setCombatJournalAuthorityModeForTests('enabled');
  [master, eyes, ...players] = (await Promise.all(
    ['master', 'eyes', 'blue', 'red', 'green'].map((name) => mintHolder(name)),
  )) as [IHolder, IHolder, ...IHolder[]];
});

afterEach(async () => {
  jest.restoreAllMocks();
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
  _resetDefaultMatchStore();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

const SIDES = [
  ['alpha-1', GameSide.Player],
  ['bravo-1', GameSide.Opponent],
  ['charlie-1', GameSide.Third],
] as const;

/** Who is sent which stream, the watcher last. */
let audiences: readonly (readonly [string, FogAudience])[];

/** A running battle led by a host who only watches. */
async function battle(sides: 2 | 3, hidden = true): Promise<IMatchMeta> {
  const matchId = MATCH;
  const recorded = hostedFogBattle(
    matchId,
    sides === 3 ? severalSidedBattle(3) : undefined,
  );
  record = recorded.slice(
    0,
    Math.min(
      200,
      recorded.findIndex(({ type }) => type === GameEventType.GameEnded),
    ),
  );
  const seated = SIDES.slice(0, sides).map(([slotId, side], index) => ({
    slotId,
    side,
    playerId: players[index]!.playerId,
  }));
  const seating: IFogSeating = {
    layout: sides === 2 ? '1v1' : 'ffa-3',
    players: seated,
  };
  const base = fogMeta(seating);
  const meta: IMatchMeta = {
    ...base,
    config: { ...base.config!, fogOfWar: hidden },
    matchId,
    hostPlayerId: master.playerId,
    seats: [master, eyes].reduce(
      (seats, { playerId }) =>
        addSpectatorSeat(seats, { playerId, displayName: playerId }),
      base.seats!,
    ),
  };
  await store.createMatch(meta);
  for (let first = 0; first < record.length; first += ORDER)
    await order(matchId, record.slice(first, first + ORDER), first);
  audiences = [
    ...seated.map(({ playerId, side }) => [playerId, side] as const),
    [eyes.playerId, 'watcher'],
  ];
  return meta;
}

/** Stores one order as the running match does. */
async function order(
  matchId: string,
  events: readonly IGameEvent[],
  expectedRevision: number,
  servedBranchId?: string,
): Promise<void> {
  const committed = await store.appendCommandBatch(matchId, {
    commandId: `order-${expectedRevision}-${events[0]!.id}`,
    actorId: master.playerId,
    expectedRevision,
    events,
    ...(servedBranchId ? { servedBranchId } : {}),
  });
  expect(committed.kind).toBe('committed');
}

async function ask(
  handler: NextApiHandler,
  matchId: string,
  { wire }: IHolder,
  body?: object,
) {
  const { req, res } = createMocks({
    method: body ? 'POST' : 'GET',
    query: { id: matchId },
    headers: { authorization: `Bearer ${wire}` },
    ...(body ? { body } : {}),
  });
  await handler(req, res);
  return { status: res._getStatusCode(), json: res._getJSONData() };
}

/** The body for going back to `targetRevision` from the head the host reads. */
async function requestFor(matchId: string, targetRevision: number) {
  const { json } = await ask(headHandler, matchId, master);
  return {
    targetRevision,
    expectedBranchId: json.branchId,
    expectedRevision: json.revision,
    expectedDigest: json.digest,
    expectedGeneration: json.effectiveGeneration,
  };
}

/** The frames an audience gets of a record, without their numbers. */
const framesOf = (audience: FogAudience, events: readonly IGameEvent[]) =>
  framesFor(audience, events).flatMap((frame) => (frame ? [frame] : []));

/** The units an audience's device has a contact for after a record. */
const contactsOf = (audience: FogAudience, events: readonly IGameEvent[]) =>
  Object.keys(
    (
      deviceView(framesFor(audience, events)).state.fogView as {
        readonly contacts: object;
      }
    ).contacts,
  );

/** What a device holds after the last time its stream was replaced. */
function held({ sent }: IRecordedSocket) {
  const start = sent.findLastIndex(
    (text) => (JSON.parse(text) as { kind: string }).kind === 'ReplayStart',
  );
  return delivered({ sent: sent.slice(start) } as unknown as IRecordedSocket);
}

/** The message that opened the device's present stream. */
const replayStart = ({ sent }: IRecordedSocket): object =>
  sent
    .map((text) => JSON.parse(text) as { readonly kind: string })
    .findLast(({ kind }) => kind === 'ReplayStart')!;

const payloadsOf = (socket: IRecordedSocket) =>
  held(socket).map((item) => {
    const { changes, events } = frameOf(item);
    return { changes, events };
  });

describe.each([2, 3] as const)('a hidden battle of %s sides', (sides) => {
  it('goes back for a host who watches, and each side reads what it knew then', async () => {
    const { matchId } = await battle(sides);
    const host = await hostOf(store);
    jest.spyOn(getMatchHostRegistry(), 'get').mockReturnValue(host);
    const [away, ...present] = audiences;
    const live = new Map<string, IRecordedSocket>();
    for (const [id] of present) {
      const joined = await join(host, id);
      live.set(id, joined);
      await host.handleDeliveryAck(id, heldBy(joined) - 1);
    }

    const points = (await ask(headHandler, matchId, master)).json.rewindPoints;
    const target: number = points[Math.floor(points.length / 3)].revision;
    const kept = record.slice(0, target);
    const body = await requestFor(matchId, target);
    const preview = await ask(previewHandler, matchId, master, body);
    expect(preview).toMatchObject({ status: 200, json: { kind: 'preview' } });
    // The host reads the whole record; the others only if they got a frame.
    expect(preview.json.changedViewerIds).toEqual([
      'gm',
      ...audiences
        .filter(
          ([, side]) =>
            side !== 'watcher' &&
            framesOf(side, record).length > framesOf(side, kept).length,
        )
        .map(([id]) => `player:${id}`),
    ]);
    // Told of each side a player holds: the units its device got since.
    const learned = preview.json.learned as readonly ISideLearned[];
    for (const [, side] of audiences.slice(0, sides)) {
      const then = contactsOf(side, kept);
      const found = contactsOf(side, record).filter((id) => !then.includes(id));
      const { units = [] } = learned.find((each) => each.side === side) ?? {};
      expect(
        units.filter((unit) => !unit.then).map(({ unitId }) => unitId),
      ).toEqual(found);
    }
    expect(learned.some(({ units }) => units.length > 0)).toBe(true);

    const commit = await ask(commitHandler, matchId, master, body);
    expect(commit).toMatchObject({
      status: 200,
      json: { kind: 'committed' },
    });
    expect(commit.json).not.toHaveProperty('rebuildPending');
    expect(commit.json).not.toHaveProperty('learned');

    // Whoever was there, whoever comes back, and after a restart: the same.
    const restarted = await hostOf(store);
    for (const [id, audience] of audiences) {
      const expected = framesOf(audience, kept);
      if (id !== away![0]) expect(payloadsOf(live.get(id)!)).toEqual(expected);
      expect(payloadsOf(await join(host, id))).toEqual(expected);
      expect(payloadsOf(await join(restarted, id))).toEqual(expected);
    }

    // Everybody is told the same, whether their view changed or not.
    const { turn, phase } = points[Math.floor(points.length / 3)];
    const starts = [...live.values()].map((socket) => replayStart(socket));
    for (const start of starts) {
      expect(start).toMatchObject({ wentBackTo: { turn, phase } });
      expect(Object.keys(start)).toEqual(Object.keys(starts[0]!));
    }

    // The battle goes on with another order, which can be taken back too.
    const unitId = sides === 2 ? 'red-1' : 'green-1';
    const reveal: IGameEvent = {
      ...kept.at(-1)!,
      id: 'the-reveal',
      sequence: target,
      type: GameEventType.UnitRevealed,
      payload: { unitId, detail: 'exact', toSide: GameSide.Player },
    };
    await order(matchId, [reveal], target, commit.json.activatedBranchId);
    const again = await requestFor(matchId, target);
    expect(again.expectedRevision).toBeGreaterThan(target);
    const second = await ask(previewHandler, matchId, master, again);
    expect(second.json.learned).toEqual([
      expect.objectContaining({
        side: GameSide.Player,
        units: [expect.objectContaining({ unitId, now: 'exact' })],
      }),
    ]);
    expect(
      (await ask(commitHandler, matchId, master, again)).json,
    ).toMatchObject({ kind: 'committed' });
    for (const [id, audience] of audiences)
      expect(payloadsOf(await join(host, id))).toEqual(
        framesOf(audience, kept),
      );
  }, 60_000);
});

it('goes back in an open battle for a host who watches, and tells everybody', async () => {
  const { matchId } = await battle(2, false);
  const host = await hostOf(store);
  jest.spyOn(getMatchHostRegistry(), 'get').mockReturnValue(host);
  const live: IRecordedSocket[] = [];
  for (const [id] of audiences) live.push(await join(host, id));

  const points = (await ask(headHandler, matchId, master)).json.rewindPoints;
  const { revision, turn, phase } = points[Math.floor(points.length / 3)];
  const body = await requestFor(matchId, revision);
  const preview = await ask(previewHandler, matchId, master, body);
  expect(preview).toMatchObject({ status: 200, json: { kind: 'preview' } });
  for (const other of [eyes, players[0]!])
    expect((await ask(commitHandler, matchId, other, body)).status).toBe(403);
  expect(await ask(commitHandler, matchId, master, body)).toMatchObject({
    status: 200,
    json: { kind: 'committed' },
  });
  for (const socket of live)
    expect(replayStart(socket)).toMatchObject({ wentBackTo: { turn, phase } });
}, 60_000);

describe('who may take back a hidden battle', () => {
  const REFUSED = { kind: 'refused', reason: 'fog-preview-unsupported' };

  /** Asks all three routes; the body is what a true host would send. */
  async function askAll(matchId: string, by: IHolder, body: object) {
    const head = await ask(headHandler, matchId, by);
    const preview = await ask(previewHandler, matchId, by, body);
    const commit = await ask(commitHandler, matchId, by, body);
    return { head, preview, commit };
  }

  it('is nobody but the host, and the refusal tells nothing', async () => {
    const { matchId } = await battle(2);
    const body = await requestFor(matchId, ORDER);
    for (const by of [players[0]!, eyes]) {
      const { head, preview, commit } = await askAll(matchId, by, body);
      expect(head).toEqual({
        status: 403,
        json: { error: 'Authorization refused' },
      });
      for (const { status, json } of [preview, commit]) {
        expect(status).toBe(403);
        expect(json).toEqual({
          kind: 'refused',
          reason: 'gm-role-required',
          detail: expect.not.stringMatching(/red|blue|player:|branch/),
        });
      }
    }
    expect((await requestFor(matchId, ORDER)).expectedRevision).toBe(
      record.length,
    );
  });

  it('is not a host who took a side after the preview', async () => {
    const meta = await battle(2);
    const { matchId } = meta;
    const body = await requestFor(matchId, ORDER);
    expect((await ask(previewHandler, matchId, master, body)).status).toBe(200);

    await store.updateMatchMeta(matchId, {
      seats: fogMeta({
        layout: '1v1',
        players: [
          { slotId: 'alpha-1', side: 'player', playerId: master.playerId },
          {
            slotId: 'bravo-1',
            side: 'opponent',
            playerId: players[1]!.playerId,
          },
        ],
      }).seats,
      sideAssignments: [
        { playerId: master.playerId, side: 'player' },
        { playerId: players[1]!.playerId, side: 'opponent' },
      ],
    });

    const { head, preview, commit } = await askAll(matchId, master, body);
    expect(head).toEqual({
      status: 403,
      json: { error: 'fog-projection-unavailable' },
    });
    for (const { status, json } of [preview, commit]) {
      expect(status).toBe(409);
      expect(json).toMatchObject(REFUSED);
    }
    expect(await store.getEvents(matchId)).toHaveLength(record.length);
  });

  it('is the host of a co-op mission who sends nothing into it', async () => {
    const meta = await battle(2);
    const mission = (deployingPlayerIds: readonly string[]) =>
      ({
        ...meta,
        seats: undefined,
        coopMission: { deployingPlayerIds },
      }) as unknown as IMatchMeta;
    const guest = players[0]!.playerId;
    expect(rewindHostRefusal(mission([guest]), master.playerId)).toBeNull();
    expect(
      rewindHostRefusal(mission([guest, master.playerId]), master.playerId),
    ).toMatchObject(REFUSED);
  });
});
