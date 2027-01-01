/**
 * A match with hidden information, from its creation to the first turn, over
 * the real routes, the real socket binding and a real database. Everything a
 * host who plays, a guest, a watcher and a stranger can read is searched for
 * what the others chose.
 */
import type { NextApiHandler, NextApiRequest, NextApiResponse } from 'next';

import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';

import type { IGameEvent } from '@/types/gameplay';
import type {
  IIntentPayload,
  IOwnPicks,
  IServerMessage,
} from '@/types/multiplayer/Protocol';
import type { IUnitPick } from '@/types/multiplayer/UnitPick';

import { rulesFingerprint } from '@/constants/appVersion';
import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  getDefaultPlayerStore,
  _resetDefaultPlayerStore,
} from '@/lib/multiplayer/server/InMemoryPlayerStore';
import { setHomeDoor, type IHomeDoor } from '@/lib/server/homeDoorRegistry';
import matchLogsRoute from '@/pages/api/matches';
import exportRoute from '@/pages/api/matches/[id]/export';
import headRoute from '@/pages/api/matches/[id]/head';
import previewRoute from '@/pages/api/matches/[id]/private-preview';
import rewindRoute from '@/pages/api/matches/[id]/rewind-commit';
import timelineRoute from '@/pages/api/matches/[id]/timeline';
import closedRecordsRoute from '@/pages/api/multiplayer/closed-records';
import historyRoute from '@/pages/api/multiplayer/history';
import historyMatchRoute from '@/pages/api/multiplayer/history/[id]';
import inviteRoute from '@/pages/api/multiplayer/invites/[roomCode]';
import lobbiesRoute from '@/pages/api/multiplayer/lobbies';
import matchesRoute from '@/pages/api/multiplayer/matches';
import matchRoute from '@/pages/api/multiplayer/matches/[id]';
import battlesRoute from '@/pages/api/multiplayer/matches/[id]/battles';
import damageRoute from '@/pages/api/multiplayer/matches/[id]/damage';
import participantsRoute from '@/pages/api/multiplayer/matches/[id]/participants';
import spectateRoute from '@/pages/api/multiplayer/matches/[id]/spectate';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { resetIdentityRepository } from '@/services/vault/IdentityRepository';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { DurableMatchStore } from '../DurableMatchStore';
import { FogStreamChanges } from '../fogStreamChanges';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
  getDefaultMatchStore,
} from '../getDefaultMatchStore';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { matchRoles } from '../lobby/matchRoles';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { _dropMatchHostRegistrySlot } from '../matchHostRegistrySlot';
import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';
import { headOf, type IViewerHead } from './viewerHead.test-helpers';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: async (req: {
    readonly headers: Readonly<Record<string, string>>;
  }) => ({
    ok: true,
    playerId: req.headers['x-player'],
    publicKey: 'key',
    token: {},
  }),
}));

const HOST = 'pid_host';
const GUEST = 'pid_guest';
const WATCHER = 'pid_watcher';
const STRANGER = 'pid_stranger';

const WARHAMMER: IUnitPick = {
  unitRef: 'warhammer-whm-6r',
  pilotRef: 'Ada Quill',
  gunnery: 3,
  piloting: 4,
};
const GRIFFIN: IUnitPick = {
  unitRef: 'griffin-grf-1n',
  pilotRef: 'Bo Farrow',
  gunnery: 2,
  piloting: 6,
};
const HOSTS_CHOICE = /warhammer|whm-6r|ada quill/i;
const GUESTS_CHOICE = /griffin|grf-1n|bo farrow/i;

class Device extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  closes = 0;
  readonly sent: string[] = [];
  send(text: string): void {
    this.sent.push(text);
  }
  close(): void {
    this.readyState = 3;
    this.closes += 1;
    this.emit('close');
  }
  messages<K extends IServerMessage['kind']>(kind: K) {
    return this.sent
      .map((text) => JSON.parse(text) as IServerMessage)
      .filter(
        (message): message is Extract<IServerMessage, { kind: K }> =>
          message.kind === kind,
      );
  }
}

let directory: string;
let matchId: string;
let roomCode: string;
let order = 0;

const reopen = () =>
  _setDefaultMatchStoreForTests(
    new DurableMatchStore({ path: path.join(directory, 'matches.db') }),
  );

/** The server stops and another one starts on the same database. */
async function restart(): Promise<void> {
  // A stopped process closes no match, so the hosts are only forgotten.
  _dropMatchHostRegistrySlot();
  _resetDefaultMatchStore();
  reopen();
  await bootstrapMultiplayerServer();
}

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'sealed-picks-'));
  resetSQLiteService();
  resetIdentityRepository();
  getSQLiteService({ path: path.join(directory, 'app.db') }).initialize();
  _resetRateLimitBucketsForTests();
  // The unit catalog is fetched; serve it from the repository.
  jest.spyOn(globalThis, 'fetch').mockImplementation(publicCatalogFetch());
  reopen();
});

afterEach(() => {
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  _resetDefaultPlayerStore();
  resetSQLiteService();
  jest.restoreAllMocks();
  rmSync(directory, { recursive: true, force: true });
});

async function ask(
  route: NextApiHandler,
  playerId: string,
  request: Partial<NextApiRequest> = {},
): Promise<{ readonly status: number; readonly text: string }> {
  let status = 200;
  let text = '';
  const res = {
    setHeader: () => res,
    getHeader: () => undefined,
    removeHeader: () => undefined,
    writeHead: (code: number) => {
      status = code;
      return res;
    },
    status: (code: number) => {
      status = code;
      return res;
    },
    json: (body: unknown) => {
      text += JSON.stringify(body);
      return res;
    },
    send: (body: unknown) => {
      text += String(body);
      return res;
    },
    write: (body: unknown) => {
      text += String(body);
      return true;
    },
    end: (body?: unknown) => {
      text += body === undefined ? '' : String(body);
      return res;
    },
    on: () => res,
    once: () => res,
  } as unknown as NextApiResponse;
  await route(
    {
      method: 'GET',
      query: { id: matchId, roomCode },
      headers: { host: 'test.local', 'x-player': playerId },
      socket: { remoteAddress: '127.0.0.1' },
      ...request,
    } as unknown as NextApiRequest,
    res,
  );
  return { status, text };
}

const create = (body: object) =>
  ask(matchesRoute, HOST, {
    method: 'POST',
    body: {
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: true },
      layout: '1v1',
      displayName: 'Hana',
      ...body,
    },
  });

async function createLobby(body: object = {}): Promise<string> {
  const { status, text } = await create(body);
  expect(status).toBe(201);
  ({ matchId, roomCode } = JSON.parse(text) as {
    matchId: string;
    roomCode: string;
  });
  return text;
}

const socketLog = { error: jest.fn(), warn: jest.fn(), log: jest.fn() };

async function connect(playerId: string): Promise<Device> {
  const device = await dial(playerId);
  await settled(() => device.messages('ReplayEnd').length > 0);
  await settled(() => device.messages('LobbyUpdated').length > 0);
  return device;
}

/** Asks to join; the server may answer with the battle or close. */
async function dial(playerId: string): Promise<Device> {
  const device = new Device();
  await bindMultiplayerSocketConnection({
    socket: device as never,
    matchId,
    verifiedPlayerId: playerId,
    logger: socketLog,
  });
  device.emit(
    'message',
    JSON.stringify({
      kind: 'SessionJoin',
      matchId,
      ts: nowIso(),
      playerId,
      token: 'checked-at-the-door',
      replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
      rulesFingerprint: rulesFingerprint(),
    }),
  );
  return device;
}

async function settled(done: () => boolean): Promise<void> {
  for (let tries = 0; !done(); tries += 1) {
    if (tries > 2_000) throw new Error('The server did not answer');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** Sends an order as the page does and returns the refusal, if any. */
async function send(
  device: Device,
  playerId: string,
  intent: IIntentPayload,
  expectedHead?: IViewerHead,
): Promise<string | undefined> {
  const intentId = `order-${(order += 1)}`;
  device.emit(
    'message',
    JSON.stringify({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId,
      intentId,
      intent,
      expectedHead,
    }),
  );
  const answer = () =>
    device.sent
      .map((text) => JSON.parse(text) as Record<string, unknown>)
      .find((message) => message.intentId === intentId);
  await settled(() => answer() !== undefined);
  // The answer may be followed by a private message or a new stream.
  await getMatchHostRegistry().get(matchId)?.sendReplay(new Device(), 1e9);
  const { kind, reason } = answer()!;
  return kind === 'Error' ? String(reason) : undefined;
}

const pick = (
  device: Device,
  playerId: string,
  slotId: string,
  unit: IUnitPick,
) => send(device, playerId, { kind: 'PickUnit', slotId, unit });

const ready = (device: Device, playerId: string, slotId: string) =>
  send(device, playerId, { kind: 'SetReady', slotId, ready: true });

/** A new lobby with the host and the guest connected and seated. */
async function openLobby(): Promise<{ host: Device; guest: Device }> {
  await createLobby();
  const host = await connect(HOST);
  const guest = await connect(GUEST);
  await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
  return { host, guest };
}

/** Both players choose their unit and say they are ready. */
async function chooseAndReady(host: Device, guest: Device): Promise<void> {
  await pick(host, HOST, 'alpha-1', WARHAMMER);
  await pick(guest, GUEST, 'bravo-1', GRIFFIN);
  await ready(host, HOST, 'alpha-1');
  await ready(guest, GUEST, 'bravo-1');
}

const READ_ROUTES: Readonly<Record<string, NextApiHandler>> = {
  match: matchRoute,
  invite: inviteRoute,
  battles: battlesRoute,
  damage: damageRoute,
  participants: participantsRoute,
  history: historyRoute,
  historyMatch: historyMatchRoute,
  export: exportRoute,
  head: headRoute,
  timeline: timelineRoute,
  preview: previewRoute,
  matchLogs: matchLogsRoute,
  closedRecords: closedRecordsRoute,
};

/** Every answer the server gives `playerId` about this match and the others. */
async function everythingReadBy(playerId: string): Promise<string> {
  const answers: string[] = [];
  for (const [name, route] of Object.entries(READ_ROUTES)) {
    const { status, text } = await ask(route, playerId, {
      query: {
        id: matchId,
        roomCode,
        ...(name === 'export' && { streamType: 'match' }),
        ...(name === 'preview' && { ref: 'private-draft' }),
      },
    });
    if (name === 'export' || name === 'preview') {
      if (playerId === STRANGER) expect(status).toBe(403);
      else {
        expect(status).toBe(500);
        expect(JSON.parse(text)).toEqual({
          error: 'fog-projection-unavailable',
        });
      }
    }
    answers.push(`${name} ${status} ${text}`);
  }
  const { text } = await ask(lobbiesRoute, playerId, {
    query: { include: 'spectatable' },
  });
  return [...answers, `lobbies ${text}`].join('\n');
}

const lastOwnPicks = (device: Device): IOwnPicks | undefined =>
  device.messages('OwnPicks').at(-1);

describe('before contact', () => {
  it('tells nobody what another player chose, from the lobby to the battle', async () => {
    const created = await createLobby();
    expect(created).not.toMatch(/atlas|marauder|unitBootstrap/i);

    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });

    expect(await pick(host, HOST, 'alpha-1', WARHAMMER)).toBeUndefined();
    expect(await pick(guest, GUEST, 'bravo-1', GRIFFIN)).toBeUndefined();
    // Each device of a player is told their own choice, and that alone.
    expect(lastOwnPicks(host)?.units).toEqual({ 'alpha-1': WARHAMMER });
    expect(lastOwnPicks(guest)?.units).toEqual({ 'bravo-1': GRIFFIN });

    const secondDevice = await connect(HOST);
    expect(lastOwnPicks(secondDevice)?.units).toEqual({
      'alpha-1': WARHAMMER,
    });

    for (const playerId of [HOST, GUEST, STRANGER]) {
      const read = await everythingReadBy(playerId);
      expect(read).toContain('match ');
      expect(read).not.toMatch(HOSTS_CHOICE);
      expect(read).not.toMatch(GUESTS_CHOICE);
    }

    await ready(host, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    await settled(
      () =>
        guest.messages('Event').length + guest.messages('ReplayChunk').length >
        0,
    );

    await ask(spectateRoute, WATCHER, { method: 'POST' });
    const watcher = await connect(WATCHER);
    const again = await connect(HOST);

    // The battle opened with what each side chose, and each side sees its own.
    const { unitBootstrap, sealedPicks } =
      await getDefaultMatchStore().getMatchMeta(matchId);
    expect(sealedPicks).toBeUndefined();
    expect(unitBootstrap).toEqual([
      expect.objectContaining({ ...WARHAMMER, unitId: 'player-1' }),
      expect.objectContaining({ ...GRIFFIN, unitId: 'opponent-1' }),
    ]);
    for (const device of [host, secondDevice, again]) {
      expect(device.sent.join('\n')).toMatch(HOSTS_CHOICE);
      expect(device.sent.join('\n')).not.toMatch(GUESTS_CHOICE);
    }
    expect(guest.sent.join('\n')).toMatch(GUESTS_CHOICE);
    expect(guest.sent.join('\n')).not.toMatch(HOSTS_CHOICE);
    expect(watcher.sent.join('\n')).not.toMatch(HOSTS_CHOICE);
    expect(watcher.sent.join('\n')).not.toMatch(GUESTS_CHOICE);

    expect(await everythingReadBy(HOST)).not.toMatch(GUESTS_CHOICE);
    expect(await everythingReadBy(GUEST)).not.toMatch(HOSTS_CHOICE);
    for (const playerId of [WATCHER, STRANGER]) {
      const read = await everythingReadBy(playerId);
      expect(read).not.toMatch(HOSTS_CHOICE);
      expect(read).not.toMatch(GUESTS_CHOICE);
    }
  });

  it('names no design when a chosen unit is refused', async () => {
    await createLobby();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });

    const refused = await pick(guest, GUEST, 'bravo-1', {
      unitRef: 'no-such-mech',
    });
    expect(refused).toBe(
      'This unit is not in the catalog. Choose another one.',
    );
    expect(host.sent.join('\n')).not.toContain('no-such-mech');
    expect(host.messages('Error')).toEqual([]);

    // A saved design that is gone by the launch.
    const store = getDefaultMatchStore();
    await store.updateMatchMeta(matchId, {
      sealedPicks: [
        { playerId: HOST, unit: WARHAMMER },
        { playerId: GUEST, unit: { unitRef: 'custom-gone-design' } },
      ],
    });
    await ready(host, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    const launch = await send(host, HOST, { kind: 'LaunchMatch' });
    expect(launch).toBe(
      'The unit of Bravo 1 can no longer be used. That player must choose another one.',
    );
    expect((await store.getMatchMeta(matchId)).status).toBe('lobby');
    expect(await store.getEvents(matchId, 0)).toEqual([]);
  });
});

/** The events a page holds after what it was sent, by delivery number. */
function heldBy(device: Device): ReadonlyMap<number, unknown> {
  const held = new Map<number, unknown>();
  const hold = (event: unknown, number?: number) => {
    expect(held.has(number!)).toBe(false);
    held.set(number!, event);
  };
  for (const text of device.sent) {
    const message = JSON.parse(text) as IServerMessage;
    if (message.kind === 'ReplayStart' && message.replacesStream) held.clear();
    if (message.kind === 'Event') hold(message.event, message.deliverySequence);
    if (message.kind === 'ReplayChunk')
      message.events.forEach((event, index) =>
        hold(event, message.deliverySequences?.[index]),
      );
  }
  return held;
}

const headOfPage = (device: Device) =>
  headOf(device.sent.map((text) => JSON.parse(text) as unknown));

/** Once the host has the battle, the read for the guest's stream fails once. */
function failGuestsOpening(host: Device): () => boolean {
  const store = getDefaultMatchStore();
  const read = store.getEvents.bind(store);
  let failed = false;
  jest.spyOn(store, 'getEvents').mockImplementation(async (...range) => {
    if (!failed && heldBy(host).size > 0) {
      failed = true;
      throw new Error('disk busy');
    }
    return read(...range);
  });
  return () => failed;
}

describe('a slow connection at the launch', () => {
  /** What a page holds is what one opened now is sent, in the same order. */
  async function expectWhole(device: Device, playerId: string) {
    const fresh = heldBy(await connect(playerId));
    const inOrder = (events: ReadonlyMap<number, unknown>) =>
      Array.from(events.keys())
        .sort((a, b) => a - b)
        .map((number) => events.get(number));
    expect(inOrder(heldBy(device))).toEqual(inOrder(fresh));
  }

  it('gives the guest the battle once there is room, and no choice of the host', async () => {
    const { host, guest } = await openLobby();
    await chooseAndReady(host, guest);

    guest.bufferedAmount = MAX_BUFFERED_BYTES + 1;
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    const opening = heldBy(guest).size;
    // The roll for initiative.
    expect(
      await send(host, HOST, { kind: 'AdvancePhase' }, headOfPage(host)),
    ).toBeUndefined();
    expect(heldBy(host).size).toBeGreaterThan(opening);
    expect(heldBy(guest).size).toBe(opening);

    guest.bufferedAmount = 0;
    // Receipts can also be counted on the host's computer.
    socketLog.log.mockClear();
    // The page confirms what it holds.
    guest.emit(
      'message',
      JSON.stringify({
        kind: 'DeliveryAck',
        matchId,
        ts: nowIso(),
        deliverySequence: opening - 1,
        streamGeneration: headOfPage(guest).streamGeneration,
      }),
    );
    await settled(() => heldBy(guest).size > opening);
    await settled(
      () => guest.messages('LobbyUpdated').at(-1)?.status === 'active',
    );
    expect(guest.sent.join('\n')).not.toMatch(HOSTS_CHOICE);
    expect(socketLog.log.mock.calls.join('\n')).not.toContain('DeliveryAck');
    await expectWhole(guest, GUEST);
    await expectWhole(host, HOST);
  });

  it('never gives the guest a later event without the opening when reading it failed', async () => {
    const { host, guest } = await openLobby();
    await chooseAndReady(host, guest);
    const failed = failGuestsOpening(host);
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    expect(failed()).toBe(true);

    // A page whose connection was closed comes back by itself.
    const page = guest.readyState === 1 ? guest : await connect(GUEST);
    // The roll for initiative.
    expect(
      await send(host, HOST, { kind: 'AdvancePhase' }, headOfPage(host)),
    ).toBeUndefined();
    const shown = Array.from(heldBy(page), ([sequence, event]) => ({
      ...(event as object),
      sequence,
    }));
    expect(buildMirrorSessionGated(shown).kind).toBe('view');
    await expectWhole(page, GUEST);
  });
});

describe('a server that cannot read which stream a player is owed', () => {
  /** The next `times` checks for `playerId` cannot read the match. */
  function failChecks(playerId: string, times: number): () => number {
    const store = getDefaultMatchStore();
    const read = store.getMatchMeta.bind(store);
    const check = FogStreamChanges.prototype.changed;
    let left = times;
    let failing = false;
    jest
      .spyOn(store, 'getMatchMeta')
      .mockImplementation((id) =>
        failing ? Promise.reject(new Error('disk busy')) : read(id),
      );
    jest
      .spyOn(FogStreamChanges.prototype, 'changed')
      .mockImplementation(function (this: FogStreamChanges, id) {
        // The check reads the match before it waits for anything.
        failing = id === playerId && left > 0;
        if (failing) left -= 1;
        const answer = check.call(this, id);
        failing = false;
        return answer;
      });
    return () => left;
  }

  /** As a page does: joins, and again whenever the server closes. */
  async function arrive(playerId: string, pages: Device[]): Promise<Device> {
    for (let tries = 0; tries < 4; tries += 1) {
      const page = await dial(playerId);
      pages.push(page);
      await settled(
        () => page.readyState !== 1 || page.messages('LobbyUpdated').length > 0,
      );
      if (page.readyState === 1) return page;
    }
    throw new Error('The server never let the page in');
  }

  /** What the page can show after each message that brings it events. */
  function shownBy(device: Device): readonly string[] {
    let held: unknown[] = [];
    const shown: string[] = [];
    for (const text of device.sent) {
      const message = JSON.parse(text) as IServerMessage;
      if (message.kind === 'ReplayStart' && message.replacesStream) held = [];
      if (message.kind === 'ReplayChunk') held = [...held, ...message.events];
      if (message.kind === 'Event') held = [...held, message.event];
      if (message.kind !== 'ReplayEnd' && message.kind !== 'Event') continue;
      if (held.length === 0) continue;
      try {
        // As the client does, by delivery number: here from 0 without a gap.
        const events = held.map((event, sequence) => ({
          ...(event as IGameEvent),
          sequence,
        }));
        shown.push(buildMirrorSessionGated(events).kind);
      } catch (error) {
        shown.push(String(error));
      }
    }
    return shown;
  }

  it.each([
    ['host', 'at the launch and once more', HOST, 2],
    ['guest', 'at the launch and once more', GUEST, 2],
    ['host', 'as they enter the lobby', HOST, 1],
    ['guest', 'as they enter the lobby', GUEST, 1],
  ] as const)(
    'shows the %s the whole battle after failing %s',
    async (_, when, victim, times) => {
      await createLobby();
      const inLobby = when === 'as they enter the lobby';
      const pages: Device[] = [];
      let left = inLobby ? failChecks(victim, times) : () => 0;
      let host = await arrive(HOST, pages);
      let guest = await arrive(GUEST, pages);
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
      await chooseAndReady(host, guest);
      if (!inLobby) left = failChecks(victim, times);
      expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();

      if (host.readyState !== 1) host = await arrive(HOST, pages);
      if (guest.readyState !== 1) guest = await arrive(GUEST, pages);
      // The other player rolls for initiative.
      const [other, otherId] = victim === HOST ? [guest, GUEST] : [host, HOST];
      expect(
        await send(other, otherId, { kind: 'AdvancePhase' }, headOfPage(other)),
      ).toBeUndefined();
      expect(left()).toBe(0);

      const page = victim === HOST ? host : guest;
      expect(page.readyState).toBe(1);
      expect(new Set(shownBy(page))).toEqual(new Set(['view']));
      const fresh = await connect(victim);
      expect(new Set(heldBy(page).values())).toEqual(
        new Set(heldBy(fresh).values()),
      );
      // Only the refused join was closed, once, and nobody lost their place.
      expect(pages.map(({ closes }) => closes).sort()).toEqual(
        inLobby ? [0, 0, 1] : [0, 0],
      );
      expect(await getDefaultMatchStore().getMatchMeta(matchId)).toMatchObject({
        hostPlayerId: HOST,
        playerIds: [HOST, GUEST],
        sideAssignments: [
          { playerId: HOST, side: 'player' },
          { playerId: GUEST, side: 'opponent' },
        ],
      });
    },
  );
});

describe('who chooses', () => {
  it('takes a unit only for the own seat, and Ready only with one', async () => {
    await createLobby();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });

    expect(await ready(host, HOST, 'alpha-1')).toBe('Choose your unit first.');
    for (const [device, playerId, slotId] of [
      [host, HOST, 'bravo-1'],
      [guest, GUEST, 'alpha-1'],
    ] as const)
      expect(await pick(device, playerId, slotId, WARHAMMER)).toBe(
        'You cannot choose the unit of this seat.',
      );
    // A player keeps their choice in another seat; whoever takes the old one
    // does not get it.
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
    await send(host, HOST, {
      kind: 'ReassignSeat',
      slotId: 'bravo-1',
      toSide: 'Alpha',
      toSeat: 1,
    });
    await send(host, HOST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    expect(lastOwnPicks(guest)?.units).toEqual({ 'alpha-1': GRIFFIN });
    expect(lastOwnPicks(host)?.units).toEqual({});
    expect(host.sent.join('\n')).not.toMatch(GUESTS_CHOICE);
  });

  it('refuses a request that brings the units along', async () => {
    const { status, text } = await create({
      unitBootstrap: [
        { unitId: 'a', unitRef: 'atlas-as7-d', side: 'player' },
        { unitId: 'b', unitRef: 'marauder-mad-3r', side: 'opponent' },
      ],
    });
    expect(status).toBe(400);
    expect(text).toContain('chooses their own unit in the lobby');
  });

  it('draws for the computer when its enemy hosts and plays', async () => {
    // Every Battle Value of the catalog takes half a minute to work out; a
    // built server has them stored. Here the weight stands in.
    const catalog = getNodeCanonicalUnitService();
    jest.spyOn(catalog, 'getIndexWithBV').mockImplementation(async (options) =>
      (await catalog.getIndex(options)).map((entry) => ({
        ...entry,
        bv: entry.tonnage,
      })),
    );
    await createLobby();
    const host = await connect(HOST);
    // Chosen without a seat, then a seat taken: the host may not know it.
    await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
    await send(host, HOST, { kind: 'SetAiSlot', slotId: 'bravo-1' });
    expect(await pick(host, HOST, 'bravo-1', GRIFFIN)).toBeUndefined();
    expect(lastOwnPicks(host)?.units).toEqual({ 'bravo-1': GRIFFIN });
    await send(host, HOST, { kind: 'OccupySeat', slotId: 'alpha-1' });
    expect(await pick(host, HOST, 'bravo-1', GRIFFIN)).toBe(
      'You cannot choose the unit of this seat.',
    );
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    await ready(host, HOST, 'alpha-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();

    const enemy = (await getDefaultMatchStore().getMatchMeta(matchId))
      .unitBootstrap?.[1];
    expect(enemy).toMatchObject({ unitId: 'opponent-1', side: 'opponent' });
    expect(enemy?.pilotRef).not.toBe(GRIFFIN.pilotRef);
    const drawn = await catalog.getById(enemy!.unitRef);
    expect(drawn?.tonnage).toBe(70);
    expect(host.sent.join('\n')).not.toContain(drawn!.chassis);
    expect(host.sent.join('\n')).not.toContain(enemy!.unitRef);
    expect(await everythingReadBy(HOST)).not.toContain(enemy!.unitRef);
  });

  it('lets a host without a seat choose for the computer', async () => {
    await createLobby();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    await ready(guest, GUEST, 'bravo-1');
    await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
    await send(host, HOST, { kind: 'SetAiSlot', slotId: 'alpha-1' });
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    // Until the launch a host without a seat may still take one.
    expect(host.sent.join('\n')).not.toMatch(GUESTS_CHOICE);
    expect(await everythingReadBy(HOST)).not.toMatch(GUESTS_CHOICE);

    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    await settled(() => GUESTS_CHOICE.test(host.sent.join('\n')));
    expect(guest.sent.join('\n')).not.toMatch(HOSTS_CHOICE);
    expect(await everythingReadBy(GUEST)).not.toMatch(HOSTS_CHOICE);
  });
});

describe('a restarted server', () => {
  it('keeps the choices of an open lobby', async () => {
    await createLobby();
    const host = await connect(HOST);
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    await restart();

    const back = await connect(HOST);
    const guest = await connect(GUEST);
    expect(lastOwnPicks(back)?.units).toEqual({ 'alpha-1': WARHAMMER });
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    await ready(back, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(back, HOST, { kind: 'LaunchMatch' })).toBeUndefined();

    await restart();
    const resumed = await connect(HOST);
    expect(resumed.sent.join('\n')).toMatch(HOSTS_CHOICE);
    expect(resumed.sent.join('\n')).not.toMatch(GUESTS_CHOICE);
  });

  it('opens a launched battle whose opening was never stored', async () => {
    const { host, guest } = await openLobby();
    await chooseAndReady(host, guest);
    // The process stops between the launch and the first event.
    const store = getDefaultMatchStore();
    jest.spyOn(store, 'appendEvent').mockRejectedValue(new Error('stopped'));
    void send(host, HOST, { kind: 'LaunchMatch' }).catch(() => undefined);
    await settled(() => host.messages('Close').length > 0);
    expect((await store.getMatchMeta(matchId)).status).toBe('active');

    await restart();
    const back = await connect(HOST);
    expect(back.sent.join('\n')).toMatch(HOSTS_CHOICE);
    expect(back.sent.join('\n')).not.toMatch(GUESTS_CHOICE);
    expect(
      (await getDefaultMatchStore().getEvents(matchId, 0)).length,
    ).toBeGreaterThan(1);
  });
});

describe('two units for each player, one player against two', () => {
  const LOCUST: IUnitPick = { unitRef: 'locust-lct-1v', pilotRef: 'Cy Moss' };
  const seatsOf = async () =>
    ((await getDefaultMatchStore().getMatchMeta(matchId)).seats ?? []).map(
      ({ slotId, occupant }) => [slotId, occupant?.playerId ?? null],
    );
  const open = (layout = '2v4') =>
    createLobby({
      config: {
        mapRadius: 8,
        turnLimit: 20,
        fogOfWar: true,
        unitsPerPlayer: 2,
      },
      layout,
    });

  it('seats every player with their units, and nobody with more', async () => {
    await open();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    expect(await seatsOf()).toEqual([
      ['alpha-1', HOST],
      ['alpha-2', HOST],
      ['bravo-1', null],
      ['bravo-2', null],
      ['bravo-3', null],
      ['bravo-4', null],
    ]);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    expect((await seatsOf()).slice(2)).toEqual([
      ['bravo-1', GUEST],
      ['bravo-2', GUEST],
      ['bravo-3', null],
      ['bravo-4', null],
    ]);
    expect(
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-3' }),
    ).toBeDefined();
    // One unit fewer, and the other side is still not theirs.
    await send(guest, GUEST, { kind: 'LeaveSeat', slotId: 'bravo-1' });
    await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-2' });
    expect(
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'alpha-2' }),
    ).toBeDefined();
    expect(
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-4' }),
    ).toBeUndefined();
    expect((await seatsOf()).slice(1)).toEqual([
      ['alpha-2', null],
      ['bravo-1', null],
      ['bravo-2', GUEST],
      ['bravo-3', null],
      ['bravo-4', GUEST],
    ]);
  });

  it('starts with what each seat chose, and tells no other side how many', async () => {
    await open('2v2');
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    const before = host.sent.length;
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    expect(await ready(guest, GUEST, 'bravo-2')).toBe(
      'Choose your unit first.',
    );
    // Not even that something was chosen.
    expect(host.sent.slice(before)).toEqual([]);
    await pick(guest, GUEST, 'bravo-2', LOCUST);
    expect(host.sent.slice(before)).toEqual([]);
    expect(lastOwnPicks(guest)?.units).toEqual({
      'bravo-1': GRIFFIN,
      'bravo-2': LOCUST,
    });

    // Without the first unit the second one stays what it was, and the first
    // is there again with its seat, also after a restart.
    await send(guest, GUEST, { kind: 'LeaveSeat', slotId: 'bravo-1' });
    expect(lastOwnPicks(guest)?.units).toEqual({ 'bravo-2': LOCUST });
    await restart();
    const back = await connect(GUEST);
    const hostBack = await connect(HOST);
    await send(back, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    expect(lastOwnPicks(back)?.units).toEqual({
      'bravo-1': GRIFFIN,
      'bravo-2': LOCUST,
    });

    await pick(hostBack, HOST, 'alpha-1', WARHAMMER);
    await pick(hostBack, HOST, 'alpha-2', WARHAMMER);
    for (const slotId of ['alpha-1', 'alpha-2'])
      await ready(hostBack, HOST, slotId);
    for (const slotId of ['bravo-1', 'bravo-2'])
      await ready(back, GUEST, slotId);
    expect(await send(hostBack, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    const { unitBootstrap } =
      await getDefaultMatchStore().getMatchMeta(matchId);
    expect(unitBootstrap?.map(({ side, unitRef }) => [side, unitRef])).toEqual([
      ['player', WARHAMMER.unitRef],
      ['player', WARHAMMER.unitRef],
      ['opponent', GRIFFIN.unitRef],
      ['opponent', LOCUST.unitRef],
    ]);
  });

  it('never changes the unit of a seat that is ready', async () => {
    await open('4v2');
    const host = await connect(HOST);
    const seat = (kind: 'OccupySeat' | 'LeaveSeat', slotId: string) =>
      send(host, HOST, { kind, slotId });
    await pick(host, HOST, 'alpha-1', GRIFFIN);
    await pick(host, HOST, 'alpha-2', LOCUST);
    await seat('LeaveSeat', 'alpha-1');
    await seat('OccupySeat', 'alpha-3');
    expect(lastOwnPicks(host)?.units['alpha-3']).toEqual(GRIFFIN);
    expect(await ready(host, HOST, 'alpha-3')).toBeUndefined();

    await seat('LeaveSeat', 'alpha-2');
    expect(await seat('OccupySeat', 'alpha-1')).toBeUndefined();
    expect(lastOwnPicks(host)?.units).toEqual({
      'alpha-1': LOCUST,
      'alpha-3': GRIFFIN,
    });
    const { seats } = await getDefaultMatchStore().getMatchMeta(matchId);
    expect(seats?.find(({ slotId }) => slotId === 'alpha-3')?.ready).toBe(true);
  });

  it('moves a player to the other side with every unit, or not at all', async () => {
    await open('4v2');
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    const move = (toSide: string, toSeat: number, slotId: string) =>
      send(host, HOST, { kind: 'ReassignSeat', slotId, toSide, toSeat });
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'alpha-3' });
    await pick(guest, GUEST, 'alpha-4', GRIFFIN);
    expect(await move('Bravo', 1, 'alpha-3')).toBeUndefined();
    expect((await seatsOf()).slice(2)).toEqual([
      ['alpha-3', null],
      ['alpha-4', null],
      ['bravo-1', GUEST],
      ['bravo-2', GUEST],
    ]);
    expect(Object.values(lastOwnPicks(guest)?.units ?? {})).toEqual([GRIFFIN]);
    await send(host, HOST, { kind: 'SetAiSlot', slotId: 'alpha-3' });
    expect(await move('Alpha', 4, 'bravo-1')).toBeDefined();
  });

  it('keeps the choice of a lobby stored before this', async () => {
    await createLobby();
    await getDefaultMatchStore().updateMatchMeta(matchId, {
      sealedPicks: [{ playerId: HOST, unit: WARHAMMER }],
    });
    await restart();
    const host = await connect(HOST);
    expect(lastOwnPicks(host)?.units).toEqual({ 'alpha-1': WARHAMMER });
    await pick(host, HOST, 'alpha-1', LOCUST);
    expect(
      (await getDefaultMatchStore().getMatchMeta(matchId)).sealedPicks,
    ).toHaveLength(1);
    expect(
      await send(host, HOST, { kind: 'OccupySeat', slotId: 'bravo-1' }),
    ).toBeDefined();
  });

  it.each([
    ['more units than a side holds', '2v5', 1],
    ['more units for each player', '4v4', 5],
    ['several units in a free-for-all', 'ffa-3', 2],
  ])('refuses %s', async (_case, layout, unitsPerPlayer) => {
    const { status } = await create({
      config: { mapRadius: 8, turnLimit: 20, fogOfWar: true, unitsPerPlayer },
      layout,
    });
    expect(status).toBe(400);
  });
});

describe('who does what, as the lobby says it', () => {
  const OPEN = {
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    unitBootstrap: [
      { unitId: 'player-1', unitRef: WARHAMMER.unitRef, side: 'player' },
      { unitId: 'opponent-1', unitRef: GRIFFIN.unitRef, side: 'opponent' },
    ],
  };
  const rolesOf = (device: Device) =>
    device.messages('LobbyUpdated').findLast(({ match }) => match)?.match
      ?.roles;

  // Asked of the battle itself, so the words and the rules cannot differ.
  it.each([
    ['the app is the referee', {}, false, [], []],
    ['a host without a side is the game master', {}, true, [HOST], [HOST]],
    ['nothing is hidden and the host plays', OPEN, false, [], [HOST]],
    ['nothing is hidden and the host only leads', OPEN, true, [], [HOST]],
  ] as const)(
    'names whom the battle obeys when %s',
    async (_case, body, leaves, reveals, goesBack) => {
      await createLobby(body);
      const host = await connect(HOST);
      const guest = await connect(GUEST);
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
      if (leaves) {
        await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
        await send(host, HOST, { kind: 'SetAiSlot', slotId: 'alpha-1' });
      }
      const said = rolesOf(guest);
      expect(said).toBeDefined();
      expect(rolesOf(host)).toEqual(said);
      const ids = (players: readonly { readonly playerId: string }[] = []) =>
        players.map(({ playerId }) => playerId);
      expect(ids(said?.reveals)).toEqual(reveals);
      expect(ids(said?.goesBack)).toEqual(goesBack);
      expect(said?.result).toBe('rules');
      for (const player of said?.goesBack ?? [])
        expect(player.displayName).toBe('Hana');

      if (body !== OPEN) {
        await pick(host, HOST, 'alpha-1', WARHAMMER);
        await pick(guest, GUEST, 'bravo-1', GRIFFIN);
      }
      if (!leaves) await ready(host, HOST, 'alpha-1');
      await ready(guest, GUEST, 'bravo-1');
      expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
      const db = getSQLiteService().getDatabase();
      const branches = new SQLiteEventHistoryBranchStore(db);
      const stream = matchStreamRef(matchId);
      const targetRevision = readEffectiveStreamHead(
        db,
        branches,
        stream,
      ).revision;
      const players = [
        [host, HOST],
        [guest, GUEST],
      ] as const;
      const revealed: string[] = [];
      for (const [device, id] of players) {
        const refusal = await send(
          device,
          id,
          {
            kind: 'RevealUnit',
            unitId: id === GUEST ? 'player-1' : 'opponent-1',
            detail: 'exact',
            toSide: id === GUEST ? GameSide.Opponent : GameSide.Player,
          },
          headOfPage(device),
        );
        if (refusal === undefined) revealed.push(id);
      }
      expect(revealed).toEqual(ids(said?.reveals));
      if (!revealed.length)
        expect(
          await send(guest, GUEST, { kind: 'AdvancePhase' }, headOfPage(guest)),
        ).toBeUndefined();
      const head = readEffectiveStreamHead(db, branches, stream);
      expect(head.revision).toBeGreaterThan(targetRevision);
      const bodyToCommit = {
        targetRevision,
        expectedBranchId: head.branchId,
        expectedRevision: head.revision,
        expectedDigest: head.digest,
        expectedGeneration:
          branches.readEffectiveHead(stream)!.effectiveGeneration,
      };
      for (const id of [GUEST, HOST]) {
        const { text } = await ask(rewindRoute, id, {
          method: 'POST',
          body: bodyToCommit,
        });
        expect(JSON.parse(text)).toMatchObject({
          kind: ids(said?.goesBack).includes(id) ? 'committed' : 'refused',
        });
      }
      expect(readEffectiveStreamHead(db, branches, stream).revision).toBe(
        goesBack.length ? targetRevision : head.revision,
      );
    },
  );

  it.each([true, false])(
    'requires an answer to a playing host, game master=%s',
    async (master) => {
      await createLobby({
        config: {
          mapRadius: 8,
          turnLimit: 20,
          fogOfWar: true,
          customObjective: 'Hold the gate.',
        },
      });
      const host = await connect(HOST);
      const guest = await connect(GUEST);
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
      if (master) {
        await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
        await send(host, HOST, { kind: 'SetAiSlot', slotId: 'alpha-1' });
      } else {
        await pick(host, HOST, 'alpha-1', WARHAMMER);
        await ready(host, HOST, 'alpha-1');
      }
      await pick(guest, GUEST, 'bravo-1', GRIFFIN);
      await ready(guest, GUEST, 'bravo-1');
      for (const page of [host, guest])
        expect(rolesOf(page)?.result).toBe(master ? 'host' : 'agreement');
      expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
      const ruling = { kind: 'DeclareResult', winner: 'draw' } as const;
      const result = await send(host, HOST, ruling, headOfPage(host));
      const running = getMatchHostRegistry().get(matchId)!;
      if (master) {
        expect(result).toBeUndefined();
      } else {
        expect(result).toBeDefined();
        expect(
          await send(
            host,
            HOST,
            { ...ruling, side: 'player', winner: 'opponent' },
            headOfPage(host),
          ),
        ).toBeDefined();
        const warn = jest
          .spyOn(logger, 'warn')
          .mockImplementation(() => undefined);
        const mark = host.sent.length;
        expect(
          await send(
            guest,
            GUEST,
            { ...ruling, side: 'opponent', winner: 'player' },
            headOfPage(guest),
          ),
        ).toBeDefined();
        expect(host.sent.slice(mark)).toEqual([]);
        expect(warn.mock.calls).toEqual([]);
        const propose = () =>
          send(host, HOST, { ...ruling, side: 'player' }, headOfPage(host));
        const answer = (winner: 'draw' | null) =>
          send(
            guest,
            GUEST,
            { ...ruling, side: 'opponent', winner },
            headOfPage(guest),
          );
        expect(await propose()).toBeUndefined();
        expect(await running.recordIsClosed()).toBe(true);
        expect(await answer(null)).toBeUndefined();
        expect(await running.recordIsClosed()).toBe(true);
        expect(await propose()).toBeUndefined();
        expect(await answer('draw')).toBeUndefined();
      }
      expect(running.getSessionForTests().currentState.result?.winner).toBe(
        'draw',
      );
    },
  );

  it('keeps a refused private vote out of the host log in an open match', async () => {
    await createLobby(OPEN);
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    await ready(host, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const mark = socketLog.log.mock.calls.length;
    expect(
      await send(guest, GUEST, { kind: 'MarkSeatAi', slotId: 'alpha-1' }),
    ).toBeDefined();
    expect(warn).not.toHaveBeenCalled();
    expect(socketLog.log.mock.calls.slice(mark)).toEqual([]);
  });

  async function setPreviousHostName(): Promise<void> {
    const profiles = getDefaultPlayerStore();
    await profiles.getOrCreatePlayer({
      playerId: HOST,
      publicKey: 'key',
      displayName: 'Previous Name',
    });
    await profiles.updateProfile(HOST, { displayName: 'Previous Name' });
  }

  it('keeps the name chosen by a host who started without a seat', async () => {
    await setPreviousHostName();
    await createLobby({ ...OPEN, hostSlots: [] });
    await restart();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    await send(host, HOST, { kind: 'SetAiSlot', slotId: 'alpha-1' });
    await ready(guest, GUEST, 'bravo-1');
    const leader = rolesOf(guest)?.goesBack[0]?.displayName;
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    const meta = await getDefaultMatchStore().getMatchMeta(matchId);
    const gm = meta.seats?.find((seat) => seat.occupant?.playerId === HOST);
    expect([leader, gm?.occupant?.displayName]).toEqual(['Hana', 'Hana']);
  });

  it('keeps the chosen seat name when the host becomes game master, even on restart', async () => {
    await setPreviousHostName();
    await createLobby();
    const host = await connect(HOST);
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    expect(rolesOf(guest)?.secrets?.computerOf.displayName).toBe('Hana');
    expect(
      await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' }),
    ).toBeUndefined();
    expect(rolesOf(guest)?.goesBack[0]?.displayName).toBe('Hana');
    await restart();
    const back = await connect(HOST);
    expect(rolesOf(back)?.goesBack[0]?.displayName).toBe('Hana');
    expect(
      await send(back, HOST, { kind: 'OccupySeat', slotId: 'alpha-1' }),
    ).toBeUndefined();
    expect(rolesOf(back)?.secrets?.computerOf.displayName).toBe('Hana');
  });

  it('keeps a hidden custom objective in the lobby until a person can answer', async () => {
    await createLobby({
      config: {
        mapRadius: 8,
        turnLimit: 20,
        fogOfWar: true,
        customObjective: 'Hold the gate.',
      },
    });
    const host = await connect(HOST);
    await send(host, HOST, { kind: 'SetAiSlot', slotId: 'bravo-1' });
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    await ready(host, HOST, 'alpha-1');
    const refusal = await send(host, HOST, { kind: 'LaunchMatch' });
    expect(refusal).toMatch(
      /custom objective.*player on each side.*game master/i,
    );
    expect(rolesOf(host)?.launchRefusal).toBe(refusal);
    expect(rolesOf(host)?.result).toBeUndefined();
    expect((await getDefaultMatchStore().getMatchMeta(matchId)).status).toBe(
      'lobby',
    );
    await send(host, HOST, { kind: 'SetHumanSlot', slotId: 'bravo-1' });
    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    await ready(guest, GUEST, 'bravo-1');
    expect(rolesOf(host)?.launchRefusal).toBeUndefined();
    expect(rolesOf(host)?.result).toBe('agreement');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
  });

  it.each(['player', 'draw'] as const)(
    'a shared host waits for the other Bravo player to confirm %s',
    async (winner) => {
      await createLobby({
        layout: '1v2',
        hostSlots: ['alpha-1', 'bravo-1'],
        config: { ...OPEN.config, customObjective: 'Hold the gate.' },
        unitBootstrap: [
          ...OPEN.unitBootstrap,
          { unitId: 'opponent-2', unitRef: GRIFFIN.unitRef, side: 'opponent' },
        ],
      });
      const host = await connect(HOST);
      const guest = await connect(GUEST);
      expect(
        await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-2' }),
      ).toBeUndefined();
      await ready(host, HOST, 'alpha-1');
      await ready(host, HOST, 'bravo-1');
      await ready(guest, GUEST, 'bravo-2');
      expect(rolesOf(host)?.result).toBe('agreement');
      expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
      const proposal = {
        kind: 'DeclareResult',
        side: 'player',
        winner,
      } as const;
      const answer = { ...proposal, side: 'opponent' } as const;
      expect(
        await send(host, HOST, proposal, headOfPage(host)),
      ).toBeUndefined();
      expect(await send(host, HOST, answer, headOfPage(host))).toBeDefined();
      const running = getMatchHostRegistry().get(matchId)!;
      expect(running.getSessionForTests().currentState.result).toBeUndefined();
      expect(
        await send(guest, GUEST, answer, headOfPage(guest)),
      ).toBeUndefined();
      expect(running.getSessionForTests().currentState.result?.winner).toBe(
        winner,
      );
    },
  );

  it('uses the name in the seat before the profile name', async () => {
    await createLobby();
    const meta = await getDefaultMatchStore().getMatchMeta(matchId);
    expect(
      matchRoles(
        meta,
        new Map([[HOST, { playerId: HOST, displayName: 'Profile' }]]),
      )?.secrets?.computerOf.displayName,
    ).toBe('Hana');
  });

  it('warns even a guest with MekStation that only the host keeps the running battle', async () => {
    await createLobby();
    const host = await connect(HOST);
    const computer = { playerId: HOST, displayName: 'Hana' };
    expect(rolesOf(host)?.secrets).toEqual({ computerOf: computer });

    const guest = await connect(GUEST);
    await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
    expect(rolesOf(host)?.secrets).toEqual({
      computerOf: computer,
    });
    expect(rolesOf(guest)).toEqual(rolesOf(host));
    expect(rolesOf(host)?.onlyCopyOn).toEqual(computer);

    // The friend has a MekStation of their own.
    setHomeDoor({
      status: () => ({
        open: true,
        guests: [{ playerId: GUEST, ownMekStation: true }],
      }),
    } as unknown as IHomeDoor);
    try {
      await send(guest, GUEST, { kind: 'LeaveSeat', slotId: 'bravo-1' });
      await send(guest, GUEST, { kind: 'OccupySeat', slotId: 'bravo-1' });
      expect(rolesOf(host)?.secrets).toEqual({ computerOf: computer });
      expect(rolesOf(host)?.onlyCopyOn).toEqual(computer);
    } finally {
      setHomeDoor(undefined);
    }

    await send(host, HOST, { kind: 'LeaveSeat', slotId: 'alpha-1' });
    expect(rolesOf(guest)?.secrets).toBeUndefined();
    expect(rolesOf(guest)?.onlyCopyOn).toEqual(computer);
  });
});

describe('the log of the hosting computer', () => {
  // Its chainsaw has no weapon entry. Adapting the design still succeeds.
  const crosscut = 'crosscut-ed-x4-loggermech';

  it('keeps a successful guest pick silent through launch and recovery', async () => {
    const { host, guest } = await openLobby();
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    const before = host.sent.length;
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    expect(
      await pick(guest, GUEST, 'bravo-1', { unitRef: crosscut }),
    ).toBeUndefined();
    expect(lastOwnPicks(guest)?.units['bravo-1']?.unitRef).toBe(crosscut);
    expect(host.sent.slice(before)).toEqual([]);
    const picked = warn.mock.calls.slice();
    warn.mockClear();
    await ready(host, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    const launched = warn.mock.calls.slice();
    warn.mockClear();
    await restart();
    await connect(HOST);
    expect({ picked, launched, reopened: warn.mock.calls }).toEqual({
      picked: [],
      launched: [],
      reopened: [],
    });
  });

  it.each([true, false])(
    'logs equipment diagnostics only for an open roster, fog=%s',
    async (fogOfWar) => {
      getDefaultPlayerStore();
      const warn = jest
        .spyOn(logger, 'warn')
        .mockImplementation(() => undefined);
      await createLobby({
        layout: undefined,
        playerIds: [HOST, GUEST],
        config: { mapRadius: 8, turnLimit: 20, fogOfWar },
        unitBootstrap: [
          { unitId: 'player-1', unitRef: WARHAMMER.unitRef, side: 'player' },
          { unitId: 'opponent-1', unitRef: crosscut, side: 'opponent' },
        ],
      });
      if (fogOfWar) expect(warn).not.toHaveBeenCalled();
      else
        expect(warn).toHaveBeenCalledWith(
          expect.stringMatching(/chainsaw.*crosscut-ed-x4-loggermech/),
        );
    },
  );

  it('names no unit the other side chose, not even one that is refused', async () => {
    const said: string[] = [];
    for (const level of ['info', 'warn', 'error', 'debug'] as const) {
      const note = (...args: readonly unknown[]) =>
        void said.push(args.map((arg) => inspect(arg)).join(' '));
      jest.spyOn(logger, level).mockImplementation(note);
      jest.spyOn(console, level).mockImplementation(note);
    }
    socketLog.log.mockClear();
    const { host, guest } = await openLobby();
    await pick(host, HOST, 'alpha-1', WARHAMMER);
    const before = host.sent.length;
    const logged = said.length;
    const reason = await pick(guest, GUEST, 'bravo-1', {
      unitRef: 'custom-gone-design',
    });
    expect(reason).toContain('Choose another one');
    expect(
      await pick(guest, GUEST, 'bravo-1', { unitRef: 'no-such-unit' }),
    ).toBeDefined();
    expect(host.sent.slice(before)).toEqual([]);
    expect(said.slice(logged)).toEqual([]);
    jest
      .spyOn(getNodeCanonicalUnitService(), 'getIndexEntrySync')
      .mockImplementationOnce(() => {
        throw new Error('Private catalog error for Griffin GRF-1N');
      });
    expect(await pick(guest, GUEST, 'bravo-1', GRIFFIN)).toBeDefined();

    await getDefaultMatchStore().updateMatchMeta(matchId, {
      sealedPicks: [
        { playerId: HOST, unit: WARHAMMER, ownSlotId: 'alpha-1' },
        {
          playerId: GUEST,
          unit: { unitRef: 'custom-gone-design' },
          ownSlotId: 'bravo-1',
        },
      ],
    });
    await ready(host, HOST, 'alpha-1');
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeDefined();
    await pick(guest, GUEST, 'bravo-1', GRIFFIN);
    await ready(guest, GUEST, 'bravo-1');
    expect(await send(host, HOST, { kind: 'LaunchMatch' })).toBeUndefined();
    await send(host, HOST, { kind: 'AdvancePhase' }, headOfPage(host));
    await restart();
    await connect(HOST);

    expect(said.join('\n')).not.toContain('cannot battle');
    expect(said.join('\n')).not.toMatch(/gone-design/);
    expect(said.join('\n')).not.toMatch(GUESTS_CHOICE);
    const heard = socketLog.log.mock.calls.join('\n');
    expect(heard).toContain('session joined');
    expect(heard).not.toContain('inbound Intent');
    expect(heard).not.toContain('intent dispatched');
    expect(said.join('\n')).not.toContain(reason);
  });
});
