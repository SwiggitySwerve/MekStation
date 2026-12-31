/**
 * A friend's own MekStation against a real home door: two match databases, one
 * for each computer, and the door on loopback between them.
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import { request } from 'node:http';
import path from 'node:path';

import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import {
  deviceChallenge,
  DEVICE_WAIT_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { BATTLE_STARTED, RETURN_TO_GAME } from '@/lib/multiplayer/homeDoorGame';
import { createHostedTurnDriver } from '@/lib/multiplayer/server/__tests__/hostedRecoveryTurn.test-helpers';
import { storedRecord } from '@/lib/multiplayer/server/__tests__/storedMatchRecord.test-helpers';
import {
  startRewindableDuel,
  warmReconnectMeta,
  WARM_RECONNECT_MATCH_ID as MATCH,
} from '@/lib/multiplayer/server/__tests__/warmReconnectMatch.test-helpers';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { cutMatchRecord } from '@/lib/multiplayer/server/DurableMatchStore.record';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { recoverActiveMatches } from '@/lib/multiplayer/server/MatchRecovery';
import {
  createIdentity,
  unlockIdentity,
  verifyMessage,
} from '@/services/vault/IdentityService';
import { makeTempFolder } from '@/test-utils/tempFolders';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createGameEndedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { logger } from '@/utils/logger';

import { send } from '../../__tests__/homeDoor.test-helpers';
import { createHomeDoor, type IHomeDoor } from '../../homeDoor';
import { AwayGameBook } from '../awayGameBook';
import { createAwayGames, type IAwayGames } from '../awayGames';
import {
  createDoorClient,
  type IDoorClient,
  type IDoorClientOptions,
} from '../doorClient';
import { saveKeptReplay } from '../keptReplay';

jest.mock('@/lib/replay-library/libraryRoot', () => ({
  replayLibraryRoot: () => root,
  shouldPersistToDisk: () => true,
}));

const HOST = '192.168.1.20';
const ASK_MS = 20;
const BUILD = {
  appVersion: '1.0.0',
  rulesFingerprint: null,
  catalogFingerprint: null,
};

let root: string;
let playedFile: string;
let leader: DurableMatchStore;
let friend: DurableMatchStore;
let door: IHomeDoor;
let games: IAwayGames;
let saved: string[];
/** False while the Replay Library cannot be written. */
let libraryWorks: boolean;
/** The library answers once this has settled. */
let libraryBusy: Promise<void>;
/** Replaces the host's record answers; null hands them on. */
let onRecord: IDoorClient['record'] | null;
/** What the host's app answers for its campaign. */
let campaign: object | null;

const file = (): string =>
  path.join(fs.mkdtempSync(path.join(root, 'case-')), 'm.db');

/** Dials the typed home address, which stands for the door on loopback. */
const connect = (options: IDoorClientOptions): IDoorClient => {
  const client = dial(options);
  return {
    ...client,
    record: (...asked) => (onRecord ?? client.record)(...asked),
  };
};

const dial = (options: IDoorClientOptions) =>
  createDoorClient({
    ...options,
    request: (wire, onResponse) =>
      request(
        {
          ...wire,
          host: '127.0.0.1',
          port: openDoor().port,
          headers: {
            ...(wire.headers as Record<string, string>),
            Host: `127.0.0.1:${openDoor().port}`,
          },
        },
        onResponse,
      ),
  });

function openDoor() {
  const status = door.status();
  return status.open ? status : { port: 1, code: '' };
}

const openFor = (campaignId?: string) =>
  door.open({
    address: '127.0.0.1',
    matchId: campaignId ? 'session-1' : MATCH,
    roomCode: 'ABC234',
    campaignId,
  });

const newGames = (
  dialDoor = connect,
  build: Parameters<typeof createAwayGames>[0]['build'] = BUILD,
) =>
  createAwayGames({
    store: friend,
    book: new AwayGameBook(friend.getDatabase()),
    build,
    saveReplay: async (matchId) => {
      await libraryBusy;
      if (libraryWorks) saved.push(matchId);
      return libraryWorks;
    },
    connect: dialDoor,
    askMs: ASK_MS,
  });

/** Moves the battle on; `playerId` takes its second seat. */
const setBattle = (status: 'lobby' | 'active', playerId = 'nobody') =>
  leader
    .getDatabase()
    .prepare(
      `UPDATE mp_matches SET status = ?, meta_json = json_set(meta_json,
         '$.status', ?, '$.seats[1].occupant.playerId', ?) WHERE match_id = ?`,
    )
    .run(status, status, playerId, MATCH);

/** Joins; the first to do so in the lobby takes the seat and it begins. */
async function join(code = openDoor().code) {
  const joined = await games.join({
    address: `${HOST}:3816`,
    code,
    name: 'Robin',
  });
  const { status } = await leader.getMatchMeta(MATCH);
  const [playerId] = guestIds();
  if (joined.ok && joined.value.kind === 'battle' && status === 'lobby')
    setBattle('active', String(playerId));
  return joined;
}

const rows = (store: DurableMatchStore): unknown[] =>
  store
    .getDatabase()
    .prepare(
      'SELECT * FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
    )
    .all(MATCH);

async function until(what: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !what(); i += 1)
    await new Promise((resolve) => setTimeout(resolve, ASK_MS));
  expect(what()).toBe(true);
}

const endEvent = () =>
  createGameEndedEvent(
    MATCH,
    rows(leader).length,
    2,
    GamePhase.Movement,
    GameSide.Player,
    'concede',
  );
const endBattle = async (): Promise<void> => {
  await leader.appendEvent(MATCH, endEvent());
  await leader.closeMatch(MATCH);
};

beforeAll(async () => {
  jest.spyOn(logger, 'warn').mockImplementation(() => {});
  root = makeTempFolder('away-games-');
  playedFile = path.join(root, 'played.db');
  const store = new DurableMatchStore({ path: playedFile });
  // The record is the match log alone; the leader's journal is not in it.
  _setCombatJournalAuthorityModeForTests('off');
  // Only the record is needed: a host left connected outlives this file.
  (await startRewindableDuel(store, false)).host.stopServing();
  const turns = createHostedTurnDriver(MATCH);
  const host = (await recoverActiveMatches(store)).hosts.get(MATCH)!;
  await turns.step(host, 'play');
  await turns.driveTo(host, 'play', GamePhase.Movement, 2);
  host.stopServing();
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
});

beforeEach(async () => {
  for (const level of ['warn', 'info', 'debug'] as const)
    jest.spyOn(logger, level).mockImplementation(() => {});
  const own = file();
  fs.copyFileSync(playedFile, own);
  leader = new DurableMatchStore({ path: own });
  friend = new DurableMatchStore({ path: file() });
  _setDefaultMatchStoreForTests(leader);
  setBattle('lobby');
  saved = [];
  libraryWorks = true;
  libraryBusy = Promise.resolve();
  onRecord = null;
  campaign = record();
  games = newGames();
  door = createHomeDoor({
    port: 0,
    listAddresses: () => [
      { name: 'lo-test', address: '127.0.0.1', netmask: '255.0.0.0' },
    ],
    handleRequest: async (req, res) => {
      expect(req.url).toBe('/api/campaigns/camp-1');
      // As the campaign route: no answer without the reader's rules.
      const reads = req.headers['x-mekstation-lifecycle-rules'];
      res.statusCode = campaign && reads ? 200 : 426;
      res.end(JSON.stringify(campaign));
    },
    acceptSocket: () => undefined,
  });
  await openFor();
});

afterEach(async () => {
  games.stop();
  jest.useRealTimers();
  await door.close();
  _resetDefaultMatchStore();
  leader.close();
  friend.close();
  jest.restoreAllMocks();
});

it('keeps Robin’s return separate from Blair’s game at the same address', async () => {
  const address = HOST + ':3816';
  expect(await join()).toMatchObject({ ok: true });
  const other = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
  await openLobby(other, 'DEF567');
  const code = openDoor().code;
  expect(await games.join({ address, code, name: 'Blair' })).toMatchObject({
    ok: true,
    value: { matchId: other },
  });
  const blair = leader.homeGuests.list(other)[0]!.playerId;
  await leader.updateMatchMeta(other, {
    status: 'active',
    roomCode: null,
    seats: warmReconnectMeta.seats!.map((seat, i) =>
      i === 1
        ? { ...seat, occupant: { playerId: blair, displayName: 'Blair' } }
        : seat,
    ),
  });
  const savedGuest = () =>
    leader
      .getDatabase()
      .prepare(
        'SELECT * FROM mp_home_guests WHERE match_id = ? AND player_id = ?',
      )
      .get(other, blair);
  const held = savedGuest();
  expect(held).toBeDefined();
  const chosen = { address, code, name: 'Robin', returnMatchId: MATCH };
  await expect(games.join(chosen)).resolves.toMatchObject({
    ok: false,
    error: expect.stringMatching(/different game/),
  });
  expect(savedGuest()).toEqual(held);
  expect(games.list().find((row) => row.matchId === other)?.displayName).toBe(
    'Blair',
  );
  await expect(games.wayIn(other)).resolves.toMatchObject({ ok: true });
  await openFor();
  await expect(
    games.join({ ...chosen, code: openDoor().code }),
  ).resolves.toMatchObject({
    ok: true,
    value: { matchId: MATCH, displayName: 'Robin' },
  });
});

/**
 * The friend's copy of a battle that still runs, as an earlier version of the
 * app took it from an earlier version of the host.
 */
const keepEarly = (): void => {
  const { header, entries } = storedRecord(leader, MATCH);
  expect(
    friend.adoptMatchRecord({
      header,
      entries,
      expectedSigner: entries[0]!.signer!,
      keptFrom: `${HOST}:3816`,
      finished: true,
    }),
  ).toMatchObject({ kind: 'accepted' });
};

/** The friend's MekStation has asked for the record and got its answer. */
const answered = async (): Promise<void> => {
  const ask = jest.spyOn(leader, 'matchRecordPage');
  await until(() => ask.mock.calls.length > 1);
  ask.mockRestore();
};

it('takes the battle when it is over, saves it and says nothing before', async () => {
  await expect(join()).resolves.toMatchObject({
    ok: true,
    value: { matchId: MATCH, kind: 'battle', displayName: 'Robin' },
  });
  await answered();
  expect(rows(friend)).toEqual([]);
  expect(games.list()[0]).toMatchObject({ state: 'following', notice: null });
  expect(saved).toEqual([]);

  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
  expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
  expect(saved).toEqual([MATCH]);
  expect(games.list()[0]).toMatchObject({ savedBattles: 1, notice: null });
});

it('goes on after a restart without the code', async () => {
  await join();
  await answered();
  games.stop();
  await endBattle();
  games = newGames();
  games.resume();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
});

it('follows the same player without a code when the door reopens', async () => {
  await join();
  const [first] = guestIds();
  await door.close();
  await until(() => games.list()[0]?.state === 'away');
  await openFor();
  await until(() => games.list()[0]?.state === 'following');
  await expect(games.wayIn(MATCH)).resolves.toMatchObject({ ok: true });
  expect(guestIds()).toEqual([first]);
});

it('comes back to a running battle after the host restarts, and no stranger does', async () => {
  await join();
  const [first] = guestIds();
  await door.close();
  const { name } = leader.getDatabase();
  leader.close();
  leader = new DurableMatchStore({ path: name });
  _setDefaultMatchStoreForTests(leader);
  await openFor();
  expect(guestIds()).toEqual([first]);
  await expect(games.wayIn(MATCH)).resolves.toMatchObject({ ok: true });
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));

  const stranger = connect({ host: HOST, port: 3816 });
  await expect(
    stranger.join({ code: openDoor().code, name: 'Eve' }),
  ).resolves.toMatchObject({ reason: 'started', message: BATTLE_STARTED });
  expect(guestIds()).toEqual([first]);
});

const guestIds = (): unknown[] =>
  leader
    .getDatabase()
    .prepare('SELECT player_id FROM mp_home_guests')
    .pluck()
    .all();

/** The host goes back: the entries from `cut` on no longer count. */
function goBackTo(cut: number): void {
  const db = leader.getDatabase();
  cutMatchRecord(db, MATCH, cut);
  db.prepare(
    'DELETE FROM mp_match_events WHERE match_id = ? AND sequence >= ?',
  ).run(MATCH, cut);
}

/** The host as this player's session reaches it. */
const joinedHost = () =>
  dial({
    host: HOST,
    port: 3816,
    sessions: new AwayGameBook(friend.getDatabase())
      .all()
      .map(({ session }) => session),
  });

const HOST_GONE = {
  kind: 'refused',
  reason: 'unreachable',
  message: 'gone',
} as const;

it.each(['not-joined', 'another game', 'unreachable'] as const)(
  'keeps asking slowly after %s and follows the original game a week later',
  async (reason) => {
    await join();
    await answered();
    games.stop();
    const host = joinedHost();
    const info = await host.game();
    if (info.kind !== 'answer') throw new Error(info.message);
    const ask = jest
      .spyOn(host, 'game')
      .mockResolvedValue(
        reason === 'another game'
          ? { ...info, value: { ...info.value, matchId: 'other' } }
          : { ...HOST_GONE, reason },
      );
    const read = jest.spyOn(host, 'record');
    jest.useFakeTimers();
    games = newGames(() => host);
    games.resume();
    await jest.advanceTimersByTimeAsync(0);
    const state = reason === 'unreachable' ? 'away' : 'needs-code';
    expect(games.list()[0]?.state).toBe(state);
    const minute = 60_000;
    const day = 24 * 60 * minute;
    jest.setSystemTime(Date.now() + 7 * day);
    if (reason === 'unreachable') {
      await jest.advanceTimersByTimeAsync(ASK_MS * 2);
    } else {
      await jest.advanceTimersByTimeAsync(minute - 1);
      expect(ask).toHaveBeenCalledTimes(1);
      await jest.advanceTimersByTimeAsync(1);
    }
    expect(ask).toHaveBeenCalledTimes(2);
    expect(read).not.toHaveBeenCalled();
    expect(games.list()[0]?.state).toBe(state);

    ask.mockResolvedValue({ ...info, value: { ...info.value, battles: [] } });
    await jest.advanceTimersToNextTimerAsync();
    expect(games.list()[0]?.state).toBe('following');
    await jest.advanceTimersByTimeAsync(ASK_MS);
    expect(ask).toHaveBeenCalledTimes(4);

    jest.setSystemTime(Date.now() + 53 * day);
    await jest.advanceTimersByTimeAsync(minute);
    expect(ask).toHaveBeenCalledTimes(4);
    expect(games.list()[0]?.state).toBe('needs-code');
    expect(jest.getTimerCount()).toBe(0);
  },
);

it('takes the record anew when the host went back', async () => {
  keepEarly();
  goBackTo(rows(leader).length - 2);
  await join();
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
});

it('keeps the old copy until the whole new one is here', async () => {
  keepEarly();
  const kept = rows(friend);
  await join();
  let lost = 0;
  const host = joinedHost();
  onRecord = async (matchId, from) => {
    if (from > 0) return host.record(matchId, from);
    lost += 1;
    return HOST_GONE;
  };
  goBackTo(kept.length - 2);
  await endBattle();
  await until(() => lost > 1);
  expect(rows(friend)).toEqual(kept);
  expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });

  onRecord = null;
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
});

it('notices other entries up to the same length', async () => {
  keepEarly();
  const kept = rows(friend);
  goBackTo(kept.length - 1);
  await join();
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(leader)).toHaveLength(kept.length);
  expect(rows(leader)).not.toEqual(kept);
  expect(rows(friend)).toEqual(rows(leader));
});

it('waits for the end with an older host that sends a running battle', async () => {
  await join();
  const { header, headerDigest, entries } = storedRecord(leader, MATCH);
  let asked = 0;
  onRecord = async () => {
    asked += 1;
    return {
      kind: 'answer',
      value: {
        kind: 'copy',
        header,
        headerDigest,
        entries,
        more: false,
        lastSequence: entries.length - 1,
        finished: false,
      },
    };
  };
  await until(() => asked > 1);
  expect(rows(friend)).toEqual([]);
  expect(games.list()[0]).toMatchObject({ state: 'following', notice: null });

  // It names no last digest either.
  const host = joinedHost();
  onRecord = async (matchId, from) => {
    const reply = await host.record(matchId, from);
    if (reply.kind === 'refused' || reply.value.kind === 'refused')
      return reply;
    const { lastDigest: _, ...value } = reply.value;
    return { ...reply, value };
  };
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
});

it('takes no record of another battle', async () => {
  keepEarly();
  const kept = rows(friend);
  await leader.appendEvent(MATCH, endEvent());
  const { header, headerDigest, entries } = storedRecord(leader, MATCH);
  let asked = 0;
  onRecord = async () => {
    asked += 1;
    return {
      kind: 'answer',
      value: {
        kind: 'copy',
        header: { ...header, matchId: 'another' },
        headerDigest,
        entries,
        more: false,
        lastSequence: 0,
        finished: true,
      },
    };
  };
  await join();
  await until(() => asked > 1);
  expect(rows(friend)).toEqual(kept);
  expect(friend.keptFrom('another')).toBeNull();
});

it('says a battle is saved only once it is in the library', async () => {
  libraryWorks = false;
  await join();
  await endBattle();
  await until(() => games.list()[0]?.notice !== null);
  expect(games.list()[0]).toMatchObject({ savedBattles: 0 });
  expect(games.list()[0]?.state).not.toBe('finished');
  expect(games.list()[0]?.notice).toContain('Replay Library');

  // The copy is complete, so the host is not needed any more.
  await door.close();
  await until(() => games.list()[0]?.state === 'away');
  libraryWorks = true;
  await until(() => games.list()[0]?.state === 'finished');
  expect(games.list()[0]).toMatchObject({ savedBattles: 1, notice: null });
  expect(saved).toEqual([MATCH]);
});

it('takes a damaged copy anew before the battle counts as saved', async () => {
  await join();
  await leader.appendEvent(MATCH, endEvent());
  keepEarly();
  friend
    .getDatabase()
    .prepare(
      `UPDATE mp_match_events SET event_json = json_set(event_json, '$.turn', 9)
        WHERE sequence = 3`,
    )
    .run();
  expect(friend.checkMatchRecord(MATCH)).toMatchObject({ kind: 'broken' });
  await leader.closeMatch(MATCH);
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
});

it('saves a replay that the library opens', async () => {
  keepEarly();
  await expect(saveKeptReplay(friend, MATCH)).resolves.toBe(false);
  await join();
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  await expect(saveKeptReplay(friend, MATCH)).resolves.toBe(true);
  const reports = path.join(root, 'simulation-reports');
  const index = JSON.parse(
    fs.readFileSync(path.join(reports, 'replay-index.json'), 'utf8'),
  ) as { id: string; path: string }[];
  const entry = index.find(({ id }) => id === MATCH);
  const text = fs.readFileSync(path.join(reports, entry!.path), 'utf8');
  expect(loadReplayLibraryNdjson(text, MATCH)).toMatchObject({
    kind: 'loaded',
  });
});

it('keeps no copy from a computer with another key', async () => {
  await join();
  await answered();
  jest.spyOn(leader, 'recordKey').mockReturnValue('another key');
  await endBattle();
  await until(() => games.list()[0]?.notice !== null);
  expect(games.list()[0]?.notice).toContain('Another computer');
  expect(rows(friend)).toEqual([]);
});

it('says when both computers run different rules', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    NEXT_PUBLIC_RULES_FINGERPRINT: 'theirs',
  });
  games = newGames(connect, { ...BUILD, rulesFingerprint: 'mine' });
  await join();
  await until(() => games.list()[0]?.notice !== null);
  expect(games.list()[0]?.notice).toContain('different rules');
});

it('follows a campaign to its battles and never ends by itself', async () => {
  await door.close();
  await leader.createMatch({ ...warmReconnectMeta, matchId: 'session-1' });
  await openFor('camp-1');
  await expect(join()).resolves.toMatchObject({
    ok: true,
    value: { matchId: 'session-1', kind: 'campaign' },
  });
  await new Promise((resolve) => setTimeout(resolve, ASK_MS * 4));
  expect(games.list()[0]).toMatchObject({ state: 'following' });
  expect(rows(friend)).toEqual([]);

  // The duel becomes a battle of this session.
  leader
    .getDatabase()
    .prepare(
      `UPDATE mp_matches SET meta_json =
         json_set(meta_json, '$.coopMission', json('{"sessionId":"session-1"}'))
       WHERE match_id = ?`,
    )
    .run(MATCH);
  await endBattle();
  await until(() => saved.length === 1);
  expect(rows(friend)).toEqual(rows(leader));
  expect(games.list()[0]).toMatchObject({
    state: 'following',
    savedBattles: 1,
  });
});

function record(readiness = 'Ready') {
  return {
    campaignId: 'camp-1',
    version: 3,
    body: {
      name: 'The Robins',
      factionId: 'mercenary',
      currentDate: '3025-02-01T00:00:00.000Z',
      finances: { balance: 1200 },
      missions: [['m1', { name: 'Raid', status: 'Active', extra: 1 }]],
      rosterProjection: {
        units: [
          { unitId: 'u1', unitName: 'Archer', pilotId: 'p1', readiness },
          { unitId: 'u2', unitName: 'Locust', readiness: 'Ready' },
        ],
        pilots: [
          { pilotId: 'p1', pilotName: 'Robin', status: 'active', xp: 4 },
        ],
      },
      // Not the shape it should have: the roster's own word is shown.
      unitCombatStates: { u2: 'broken' },
    },
  };
}

it('keeps a campaign to read while the friend is away', async () => {
  await door.close();
  await leader.createMatch({ ...warmReconnectMeta, matchId: 'session-1' });
  await openFor('camp-1');
  await join();
  await until(() => games.list()[0]?.campaignKeptAt !== null);
  campaign = record('Damaged');
  await until(
    () => games.campaign('session-1')?.units[0]?.condition === 'Damaged',
  );
  campaign = null;
  await until(
    () => games.list()[0]?.notice === 'The campaign could not be copied.',
  );
  expect(games.list()[0]?.state).toBe('following');
  await door.close();
  await until(() => games.list()[0]?.state === 'away');

  games.stop();
  games = newGames();
  expect(games.campaign('session-1')).toEqual({
    name: 'The Robins',
    factionId: 'mercenary',
    currentDate: '3025-02-01T00:00:00.000Z',
    keptAt: games.list()[0]?.campaignKeptAt,
    balance: 1200,
    units: [
      { id: 'u1', name: 'Archer', pilot: 'Robin', condition: 'Damaged' },
      { id: 'u2', name: 'Locust', pilot: null, condition: 'Ready' },
    ],
    people: [
      {
        id: 'p1',
        name: 'Robin',
        status: 'active',
        kills: 0,
        missions: 0,
        xp: 4,
      },
    ],
    missions: [{ id: 'm1', name: 'Raid', status: 'Active' }],
  });
  expect(games.campaign(MATCH)).toBeNull();
});

/** Something that lasts until the test lets it go. */
function hold() {
  let letGo = (): void => {};
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  return {
    held,
    /** Lets it go and waits until everything it held up has run. */
    release: async (): Promise<void> => {
      letGo();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

describe('a round that was left while it waited', () => {
  it.each([
    ['first copy', 'stop'],
    ['replacement', 'stop'],
    ['replacement', 'rejoin'],
  ])('drops a delayed %s after %s', async (kind, action) => {
    if (kind === 'replacement') {
      keepEarly();
      goBackTo(rows(leader).length - 2);
    }
    const before = rows(friend);
    const { held, release } = hold();
    await join();
    const host = joinedHost();
    let ready = false;
    onRecord = async (matchId, from) => {
      const reply = await host.record(matchId, from);
      if (
        !ready &&
        from === 0 &&
        reply.kind === 'answer' &&
        reply.value.kind === 'copy' &&
        reply.value.finished
      ) {
        ready = true;
        await held;
      }
      return reply;
    };
    await endBattle();
    await until(() => ready);
    if (action === 'stop') {
      games.stop();
      await release();
      expect(rows(friend)).toEqual(before);
      expect(saved).toEqual([]);
    } else {
      // Only the first join's transfer is held. The new one has its own session.
      onRecord = null;
      goBackTo(rows(leader).length - 2);
      setBattle('active', String(guestIds()[0]));
      await expect(join()).resolves.toMatchObject({ ok: true });
      await endBattle();
      await until(() => games.list()[0]?.state === 'finished');
      expect(rows(friend)).toEqual(rows(leader));
      await release();
      expect(rows(friend)).toEqual(rows(leader));
      expect(saved).toEqual([MATCH]);
    }
  });

  it('does not ask for another record if stop happened during the game request', async () => {
    const { held, release } = hold();
    let waiting = false;
    const record = jest.fn();
    games = newGames((options) => {
      const client = connect(options);
      let requests = 0;
      return {
        ...client,
        game: async () => {
          const info = await client.game();
          // The first request is the join. Hold the first round after it.
          if (++requests === 2) {
            waiting = true;
            await held;
          }
          return info;
        },
        record: async () => {
          record();
          return HOST_GONE;
        },
      };
    });
    await join();
    await until(() => waiting);
    games.stop();
    await release();
    expect(record).not.toHaveBeenCalled();
  });

  /** Joins a campaign whose first record is on its way until `release`. */
  async function joinSlowCampaign() {
    await door.close();
    await leader.createMatch({ ...warmReconnectMeta, matchId: 'session-1' });
    await openFor('camp-1');
    const { held, release } = hold();
    let asked = 0;
    games = newGames((options) => {
      const client = connect(options);
      return {
        ...client,
        campaign: async (campaignId) => {
          asked += 1;
          const first = asked === 1;
          const reply = await client.campaign(campaignId);
          if (first) await held;
          return reply;
        },
      };
    });
    await join();
    await until(() => asked === 1);
    return release;
  }
  const condition = () => games.campaign('session-1')?.units[0]?.condition;

  it('leaves the newer copy of the campaign after joining again', async () => {
    const release = await joinSlowCampaign();
    campaign = record('Damaged');
    await expect(join()).resolves.toMatchObject({ ok: true });
    await until(() => condition() === 'Damaged');
    await release();
    expect(condition()).toBe('Damaged');
  });

  it('writes nothing once the server stops', async () => {
    const release = await joinSlowCampaign();
    games.stop();
    await release();
    expect(games.campaign('session-1')).toBeNull();
  });

  it('does not end a battle that the host took back and that was joined again', async () => {
    const { held, release } = hold();
    const save = jest.fn(() => held);
    const begun = rows(leader).length;
    await join();
    libraryBusy = { then: (...on) => save().then(...on) } as Promise<void>;
    await endBattle();
    await until(() => save.mock.calls.length === 1);
    libraryBusy = Promise.resolve();
    goBackTo(begun);
    setBattle('active', String(guestIds()[0]));
    await expect(join()).resolves.toMatchObject({ ok: true });
    await answered();
    await release();
    expect(games.list()[0]?.state).toBe('following');

    // It is still followed after a restart, to its real end.
    games.stop();
    games = newGames();
    games.resume();
    await endBattle();
    await until(() => games.list()[0]?.state === 'finished');
    expect(rows(friend)).toEqual(rows(leader));

    // The end is written down: the next start knows it without the host.
    games.stop();
    games = newGames();
    expect(games.list()[0]?.state).toBe('finished');
  });
});

it('hands a game over to the join after it, and asks only once from then on', async () => {
  const { held, release } = hold();
  const asked: number[] = [];
  games = newGames((options) => {
    const client = connect(options);
    const mine = asked.push(0) - 1;
    return {
      ...client,
      // Joining asks once itself, before the first round.
      game: async () => {
        asked[mine]! += 1;
        const nth = asked[mine];
        const reply = await client.game();
        if (mine === 0 && nth === 2) await held;
        return reply;
      },
    };
  });
  await join();
  await until(() => asked[0] === 2);
  await join();
  await until(() => asked[1]! > 3);
  await release();
  const { length } = asked;
  await until(() => asked[1]! > 6);
  expect([length, asked[0]]).toEqual([2, 2]);
  await endBattle();
  await until(() => games.list()[0]?.state === 'finished');
  expect(rows(friend)).toEqual(rows(leader));
  expect(saved).toEqual([MATCH]);
});

it('sends the browser in once, on a link from another site', async () => {
  await join();
  const way = await games.wayIn(MATCH);
  if (!way.ok) throw new Error(way.error);
  const url = new URL(way.value);
  expect(url.hostname).toBe(HOST);
  const visit = async (headers: Record<string, string> = {}) => {
    const reply = await send(
      openDoor().port,
      'GET',
      url.pathname + url.search,
      { 'Sec-Fetch-Site': 'cross-site', ...headers },
    );
    return { ...reply, cookies: reply.headers['set-cookie'] ?? [] };
  };
  expect(await visit({ Host: 'evil.example' })).toMatchObject({ status: 403 });
  const first = await visit();
  expect(first).toMatchObject({ status: 200 });
  expect(first.body).not.toContain('<script');
  expect(first.cookies[0]).toMatch(/HttpOnly; SameSite=Strict$/);
  // The cookie is the seat this MekStation holds, not a second player's.
  expect(
    friend
      .getDatabase()
      .prepare('SELECT session FROM mp_away_games')
      .pluck()
      .get(),
  ).toBe(first.cookies[0]?.split(';')[0]);
  const second = await visit();
  expect(second).toMatchObject({ status: 403, cookies: [] });
});

it('refuses an address that is not at home and a wrong code', async () => {
  for (const address of ['8.8.8.8', 'localhost:3816', '192.168.1.20:22', ''])
    await expect(
      games.join({ address, code: 'A', name: 'Robin' }),
    ).resolves.toMatchObject({ ok: false });
  await expect(join('AAAAAAAA')).resolves.toEqual({
    ok: false,
    error: expect.stringContaining('not right'),
  });
  expect(games.list()).toEqual([]);
});

describe('a friend asks to join from their own installation', () => {
  const form = { address: HOST, name: 'Robin' };
  const nonce = 'a'.repeat(43);
  const pending = {
    kind: 'waiting',
    ticket: 'b'.repeat(43),
    word: 'Cedar',
  } as const;

  function installation() {
    const client = connect({ host: HOST, port: 3816 });
    const challenge = jest.fn(async () => ({
      kind: 'answer' as const,
      value: { nonce, matchId: MATCH },
    }));
    const request = jest.fn().mockResolvedValue(pending);
    const check = jest.fn().mockResolvedValue(pending);
    games = newGames(() => ({ ...client, challenge, request, check }));
    const grant = () => client.join({ name: form.name, code: openDoor().code });
    return { client, challenge, request, check, grant };
  }

  it('signs the challenge for this address, game and name, then keeps the same copy as a code join', async () => {
    const { request, check, grant } = installation();
    const device = await unlockIdentity(await createIdentity('Robin'));
    const asked = await games.request(form, device);
    if (!asked.ok || !('word' in asked.value))
      throw new Error('Expected a check word');
    const { requestId, word } = asked.value;
    expect(word).toBe('Cedar');
    expect(requestId).not.toBe(pending.ticket);
    expect(asked.value).toEqual({ requestId, word });
    expect(games.list()).toEqual([]);
    const proof = request.mock.calls[0][0];
    expect(proof).toEqual({
      nonce,
      name: form.name,
      publicKey: device.publicKey,
      signature: expect.any(String),
    });
    await expect(
      verifyMessage(
        deviceChallenge(nonce, HOST + ':3816', MATCH, form.name),
        proof.signature,
        device,
      ),
    ).resolves.toBe(true);
    await expect(games.check(requestId)).resolves.toEqual(asked);
    expect(check).toHaveBeenCalledWith(pending.ticket);
    // The host can approve just before the two-minute decision deadline.
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 120_500);
    check.mockImplementationOnce(grant);
    await expect(games.check(requestId)).resolves.toMatchObject({
      ok: true,
      value: { game: { matchId: MATCH, displayName: 'Robin' } },
    });
    clock.mockRestore();
    await expect(games.check(requestId)).resolves.toMatchObject({ ok: false });
    expect((await appLink(MATCH)).searchParams.get('game')).toBe(MATCH);
    setBattle('active', String(guestIds()[0]));
    await endBattle();
    await until(() => games.list()[0]?.state === 'finished');
    expect(rows(friend)).toEqual(rows(leader));
  });

  it('never signs a request for a different host game when returning', async () => {
    const { request } = installation();
    const device = await unlockIdentity(await createIdentity('Robin'));
    await expect(
      games.request({ ...form, returnMatchId: 'another' }, device),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(/different game/),
    });
    expect(request).not.toHaveBeenCalled();
    expect(games.list()).toEqual([]);
  });

  it('admits a remembered device immediately', async () => {
    const { request, check, grant } = installation();
    request.mockImplementationOnce(grant);
    const device = await unlockIdentity(await createIdentity('Robin'));
    await expect(games.request(form, device)).resolves.toMatchObject({
      ok: true,
      value: { game: { matchId: MATCH } },
    });
    expect(check).not.toHaveBeenCalled();
  });

  it('refuses the grant when the host changes the game between the record and identity replies', async () => {
    const { client, request, grant } = installation();
    const identity = client.identity;
    jest.spyOn(client, 'identity').mockImplementation(async () => {
      const reply = await identity();
      if (reply.kind === 'refused') return reply;
      return { ...reply, value: { ...reply.value, matchId: 'another' } };
    });
    request.mockImplementationOnce(grant);
    const device = await unlockIdentity(await createIdentity('Robin'));
    await expect(games.request(form, device)).resolves.toMatchObject({
      ok: false,
    });
    expect(games.list()).toEqual([]);
  });

  it('refuses a different check word instead of silently approving it', async () => {
    const { check } = installation();
    const device = await unlockIdentity(await createIdentity('Robin'));
    const asked = await games.request(form, device);
    if (!asked.ok || !('word' in asked.value))
      throw new Error('Expected a check word');
    check.mockResolvedValueOnce({ ...pending, word: 'Maple' });
    await expect(games.check(asked.value.requestId)).resolves.toMatchObject({
      ok: false,
    });
    await expect(games.check(asked.value.requestId)).resolves.toMatchObject({
      ok: false,
    });
    expect(check).toHaveBeenCalledTimes(1);
    expect(games.list()).toEqual([]);
  });

  it('drops an expired request without sending the ticket again', async () => {
    const { check } = installation();
    const device = await unlockIdentity(await createIdentity('Robin'));
    const asked = await games.request(form, device);
    if (!asked.ok || !('word' in asked.value))
      throw new Error('Expected a check word');
    jest.useFakeTimers({ now: Date.now() + DEVICE_WAIT_MS });
    await expect(games.check(asked.value.requestId)).resolves.toMatchObject({
      ok: false,
      error: expect.stringMatching(
        /couldn’t confirm approval.*Ask to Join.*open lobby/,
      ),
    });
    expect(check).not.toHaveBeenCalled();
  });
});

/** Opens the app's browser destination on the loopback stand-in for HOST. */
const visit = (path: string, body?: URLSearchParams) =>
  fetch('http://127.0.0.1:' + openDoor().port + path, {
    method: body ? 'POST' : 'GET',
    body,
    redirect: 'manual',
  });

async function appLink(matchId: string): Promise<URL> {
  const way = await games.wayIn(matchId);
  if (!way.ok) throw new Error(way.error);
  return new URL(way.value);
}

async function openLobby(matchId: string, roomCode: string) {
  await leader.createMatch({
    ...warmReconnectMeta,
    matchId,
    roomCode,
    status: 'lobby',
  });
  expect(await door.open({ address: '127.0.0.1', matchId, roomCode })).toEqual({
    ok: true,
  });
}

it.each(['before Welcome', 'after Welcome', 'after the retry form opens'])(
  'keeps the app’s chosen game when the host switches %s',
  async (when) => {
    await join();
    const selected = 'd49117e4-8e91-4315-809f-b3c19c1219b1';
    const other = 'd49117e4-8e91-4315-809f-b3c19c1219b0';
    await openLobby(selected, 'GHJ789');
    expect(
      await games.join({
        address: HOST + ':3816',
        code: openDoor().code,
        name: 'Blair',
      }),
    ).toMatchObject({ ok: true, value: { matchId: selected } });
    const url = await appLink(selected);
    const welcome = () => visit(url.pathname + url.search);
    const chosen = '/multiplayer/lobby/GHJ789?game=' + selected;
    let retry: string | undefined;
    if (when !== 'before Welcome') {
      const first = await welcome();
      expect(first.status).toBe(200);
      const page = await first.text();
      expect(page).toContain('href="' + chosen + '"');
      expect(page).toContain('content="0;url=' + chosen + '"');
      if (when === 'after the retry form opens') {
        const expired = await welcome();
        expect(expired.status).toBe(403);
        const form = await expired.text();
        expect(form).toContain('action="' + RETURN_TO_GAME + '"');
        retry = form.match(/name="returnMatchId" value="([^"]+)"/)?.[1];
        expect(retry).toBe(selected);
      }
    }
    await openLobby(other, 'DEF567');
    if (when === 'after Welcome') {
      const refused = await visit(chosen);
      expect(refused.status).toBe(403);
      expect(await refused.text()).toContain('href="/?game=' + selected + '"');
    } else {
      const result = retry
        ? await visit(
            RETURN_TO_GAME,
            new URLSearchParams({
              returnMatchId: retry,
              code: openDoor().code,
              name: 'Blair',
            }),
          )
        : await welcome();
      expect(result.status).toBe(retry ? 412 : 403);
      const page = await result.text();
      expect(page).toContain(
        'href="/?game=' + other + '">Open the Current Game',
      );
      expect(page).not.toContain('<form');
      expect(page).not.toContain('http-equiv="refresh"');
    }
    expect(leader.homeGuests.list(other)).toEqual([]);
    expect(
      games
        .list()
        .map((row) => row.matchId)
        .sort(),
    ).toEqual([MATCH, selected].sort());
  },
);

it('opens an older app link but asks before offering a game when it is spent', async () => {
  await join();
  const url = await appLink(MATCH);
  url.searchParams.delete('game');
  const legacy = () => visit(url.pathname + url.search);
  const first = await legacy();
  expect(first.status).toBe(200);
  expect(await first.text()).toContain(
    'href="/multiplayer/lobby/ABC234?game=' + MATCH + '"',
  );
  const spent = await legacy();
  expect(spent.status).toBe(403);
  const page = await spent.text();
  expect(page).toContain('href="/?game=' + MATCH + '">Open the Current Game');
  expect(page).not.toContain('<form');
});

it('keeps the app’s chosen game while the host is sharing only designs', async () => {
  await join();
  const url = await appLink(MATCH);
  await door.close();
  await door.share(
    {
      unitId: 'archer',
      version: 1,
      name: 'Archer',
      filename: 'Archer.mtf',
      text: 'chassis:Archer\n',
    },
    '127.0.0.1',
  );
  const reply = await visit(url.pathname + url.search);
  expect(reply.status).toBe(403);
  const page = await reply.text();
  expect(page).toContain('href="/?game=' + MATCH + '"');
  expect(page).not.toContain('<form');
});
