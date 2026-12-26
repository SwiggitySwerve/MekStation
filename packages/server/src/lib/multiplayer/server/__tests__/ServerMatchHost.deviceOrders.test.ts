import { GameEventType, GameStatus } from '@/types/gameplay';

import {
  agreeing,
  counts,
  issueLostOrder,
  withDuel,
} from './recoveryDuel.test-helpers';
import { installWarmReconnectEnvironment } from './warmReconnectEnvironment.test-helpers';
import { WARM_RECONNECT_GUEST as GUEST } from './warmReconnectMatch.test-helpers';

installWarmReconnectEnvironment();
jest.setTimeout(60000);

it.each([
  { change: 'a seat transfer', transferred: true },
  { change: 'a lost connection alone', transferred: false },
])('checks the waiting concession after $change', async ({ transferred }) => {
  await withDuel(async ({ files, host, openGuest }) => {
    const guest = await openGuest();
    expect(host.isPlayerConnected(GUEST)).toBe(true);
    const store = files.store();
    const before = (await store.getEvents(host.matchId)).length;
    const old = {
      playerId: GUEST,
      displayName: 'Bea',
      publicKey: 'public',
      privateKey: 'private',
      sessionDigest: 'first-device',
    };
    const book = store.homeGuests;
    book.keep(host.matchId, old);
    const sessionCurrent = () =>
      book.find(host.matchId, old.sessionDigest)?.playerId === GUEST;
    expect(sessionCurrent()).toBe(true);
    const order = issueLostOrder(guest, 'Concede');

    // Keep the real match queue occupied until the old connection has gone.
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const blocker = host['queueCommand'](async () => {
      entered.resolve();
      await release.promise;
    });
    await entered.promise;
    const pending = host.handleIntent(
      order,
      guest.latest().connectionKey,
      GUEST,
      'socket',
      sessionCurrent,
    );
    let note: Promise<void> | undefined;
    try {
      guest.drop();
      expect(host.isPlayerConnected(GUEST)).toBe(false);
      if (transferred) {
        book.keep(host.matchId, { ...old, sessionDigest: 'second-device' });
        note = host.recordDeviceChange(GUEST);
      }
      expect(sessionCurrent()).toBe(!transferred);
    } finally {
      release.resolve();
    }
    await blocker;
    const result = await pending;
    await note;
    await host.whenIdle();

    expect(host.getSessionForTests().currentState.status).toBe(
      transferred ? GameStatus.Active : GameStatus.Completed,
    );
    const added = (await store.getEvents(host.matchId)).slice(before);
    expect(added.map((event) => event.type)).toEqual([
      transferred ? GameEventType.PlayerDeviceChanged : GameEventType.GameEnded,
    ]);
    expect(await counts(store, host)).toEqual(agreeing(before + 1));
    expect(await store.getCommandReceipt(host.matchId, order.intentId)).toEqual(
      transferred
        ? null
        : expect.objectContaining({ commandId: order.intentId }),
    );
    if (transferred) {
      expect(result).toEqual([]);
      const replacement = await openGuest();
      expect(host.isPlayerConnected(GUEST)).toBe(true);
      const fresh = issueLostOrder(replacement, 'Concede');
      await host.handleIntent(
        fresh,
        replacement.latest().connectionKey,
        GUEST,
        'socket',
        () => book.find(host.matchId, 'second-device')?.playerId === GUEST,
      );
      expect(host.getSessionForTests().currentState.status).toBe(
        GameStatus.Completed,
      );
      expect(await counts(store, host)).toEqual(agreeing(before + 2));
    }
  });
});
