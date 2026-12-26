/**
 * @jest-environment node
 * @spec docs/OPEN-WORK.md R5 — a handover and its one history note commit together.
 */
import {
  DEVICE_PICKUP_MS,
  DEVICE_REQUEST_MS,
} from '@/lib/multiplayer/homeDoorDevices';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { createDeviceRequests } from '@/lib/server/homeDoorDevices';
import { createDoorGuests } from '@/lib/server/homeDoorGuests';
import { GameEventType } from '@/types/gameplay';

import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { InMemoryHomeGuestBook } from '../homeGuestBook';
import { CommittedMatchMirrorError } from '../matchCommandBatch';
import { getMatchHostRegistry } from '../MatchHostRegistry';
import {
  installWarmReconnectEnvironment,
  endWarmReconnectCase,
} from './warmReconnectEnvironment.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_MATCH_ID as matchId,
} from './warmReconnectMatch.test-helpers';
import { createWarmReconnectFiles } from './warmReconnectStorage.test-helpers';

installWarmReconnectEnvironment();

async function open() {
  const files = await createWarmReconnectFiles();
  const store = files.store();
  _setDefaultMatchStoreForTests(store);
  _setCombatJournalAuthorityModeForTests('enabled');
  const earlier = new InMemoryHomeGuestBook();
  const old = await createDoorGuests({ matchId, book: earlier }).admit('Guest');
  if (!old) throw new Error('Expected a guest');
  const { playerId } = old.guest;
  const { host } = await startRewindableDuel(store, true, playerId);
  jest.spyOn(getMatchHostRegistry(), 'get').mockReturnValue(host);
  const book = store.homeGuests;
  book.keep(matchId, earlier.findPlayer(matchId, playerId)!);
  const guests = createDoorGuests({ matchId, book });
  const oldCurrent = guests.sessionCheck(old.session, playerId);
  let current = true;
  const requests = createDeviceRequests(
    { matchId, roomCode: matchId },
    guests,
    book,
    () => current,
  );
  const ask = async (proof = 'replacement') => {
    const reply = await requests.request({
      kind: 'browser',
      displayName: 'Bea',
      proof,
    });
    if (reply.kind !== 'waiting') throw new Error('Expected a check word');
    const shown = requests.status().requests.find((r) => r.word === reply.word);
    if (!shown) throw new Error('Expected an open request');
    return {
      allow: () =>
        requests.decide({
          action: 'allow',
          playerId,
          requestId: shown.requestId,
        }),
      collect: () => requests.check(reply.ticket, 'browser', proof).kind,
    };
  };
  const notes = async () =>
    (await store.getEvents(matchId)).filter(
      (e) => e.type === GameEventType.PlayerDeviceChanged,
    ).length;
  return {
    ask,
    notes,
    store,
    oldCurrent,
    requests,
    close: () => {
      current = false;
    },
    dispose: async () => {
      await host.whenIdle();
      host.stopServing();
      jest.restoreAllMocks();
      _resetDefaultMatchStore();
      await endWarmReconnectCase(files);
    },
  };
}

let door: Awaited<ReturnType<typeof open>>;
beforeEach(async () => {
  door = await open();
});
afterEach(async () => door.dispose());

it('allows the same request again after an interrupted write without losing the previous seat', async () => {
  const { allow, collect } = await door.ask();
  jest
    .spyOn(door.store, 'appendCommandBatch')
    .mockRejectedValueOnce(new Error('busy'));
  expect((await allow()).ok).toBe(false);
  expect(door.oldCurrent()).toBe(true);
  expect(door.requests.status().devices).toHaveLength(0);
  expect(collect()).toBe('waiting');
  expect(await door.notes()).toBe(0);
  expect((await allow()).ok).toBe(true);
  expect(door.oldCurrent()).toBe(false);
  expect(collect()).toBe('joined');
  expect(collect()).toBe('refused');
  expect(await door.notes()).toBe(1);
});

it('cancels a paused append when the listener closes and releases the original seat', async () => {
  const { allow } = await door.ask();
  const append = door.store.appendCommandBatch;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  jest
    .spyOn(door.store, 'appendCommandBatch')
    .mockImplementationOnce(async (...args) => {
      entered.resolve();
      await release.promise;
      return append(...args);
    });
  const saving = allow();
  await entered.promise;
  try {
    expect(door.oldCurrent()).toBe(false);
    door.close();
  } finally {
    release.resolve();
  }
  expect((await saving).ok).toBe(false);
  expect(await door.notes()).toBe(0);
  expect(door.oldCurrent()).toBe(true);
  expect(door.requests.status().devices).toHaveLength(0);
});

it('rolls back both the note and the new device if the seat write fails', async () => {
  const { allow, collect } = await door.ask();
  const db = door.store.getDatabase();
  db.exec(
    "CREATE TEMP TRIGGER fail_move BEFORE UPDATE ON mp_home_guests BEGIN SELECT RAISE(ABORT, 'busy'); END",
  );
  expect((await allow()).ok).toBe(false);
  expect(door.oldCurrent()).toBe(true);
  expect(await door.notes()).toBe(0);
  expect(door.requests.status().devices).toHaveLength(0);
  db.exec('DROP TRIGGER fail_move');
  expect((await allow()).ok).toBe(true);
  expect(collect()).toBe('joined');
  expect(await door.notes()).toBe(1);
});

it('recovers the committed receipt on retry after a mirror interruption', async () => {
  const { allow, collect } = await door.ask();
  const append = door.store.appendCommandBatch;
  const writes = jest
    .spyOn(door.store, 'appendCommandBatch')
    .mockImplementationOnce(async (...args) => {
      await append(...args);
      throw new CommittedMatchMirrorError('interrupted', true);
    });
  expect((await allow()).ok).toBe(false);
  expect((await allow()).ok).toBe(true);
  expect(collect()).toBe('joined');
  expect(await door.notes()).toBe(1);
  expect(writes).toHaveBeenCalledTimes(1);
});

it('gives a late approval time to be collected but never extends an undecided request', async () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const waiting = await door.ask('other');
  const chosen = await door.ask();
  const approval = now + DEVICE_REQUEST_MS - 500;
  clock.mockReturnValue(approval);
  expect((await chosen.allow()).ok).toBe(true);
  clock.mockReturnValue(approval + DEVICE_PICKUP_MS - 1);
  expect(waiting.collect()).toBe('refused');
  expect(chosen.collect()).toBe('joined');
  expect(chosen.collect()).toBe('refused');
});

it('expires an unclaimed grant and permits a new request from the same device without another note', async () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const first = await door.ask();
  expect((await first.allow()).ok).toBe(true);
  clock.mockReturnValue(now + DEVICE_PICKUP_MS);
  expect(first.collect()).toBe('refused');
  const next = await door.ask();
  expect((await next.allow()).ok).toBe(true);
  expect(next.collect()).toBe('joined');
  expect(await door.notes()).toBe(1);
});

it('replaces a lost ticket only for the same device and records another switch for another browser', async () => {
  const first = await door.ask();
  expect((await first.allow()).ok).toBe(true);
  const other = await door.ask('other');
  expect((await other.allow()).ok).toBe(false);
  const replacement = await door.ask();
  expect((await replacement.allow()).ok).toBe(true);
  expect(first.collect()).toBe('refused');
  expect(replacement.collect()).toBe('joined');
  expect(await door.notes()).toBe(1);
  expect((await other.allow()).ok).toBe(true);
  expect(other.collect()).toBe('joined');
  expect(await door.notes()).toBe(2);
});

it('finishes an on-time Allow even when saving crosses the two-minute deadline', async () => {
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const { allow, collect } = await door.ask();
  const append = door.store.appendCommandBatch;
  let waiting = false;
  jest
    .spyOn(door.store, 'appendCommandBatch')
    .mockImplementationOnce(async (...args) => {
      clock.mockReturnValue(now + 120_500);
      waiting = collect() === 'waiting';
      return append(...args);
    });
  clock.mockReturnValue(now + 119_500);
  expect((await allow()).ok).toBe(true);
  expect(waiting).toBe(true);
  expect(collect()).toBe('joined');
  expect(await door.notes()).toBe(1);
});
