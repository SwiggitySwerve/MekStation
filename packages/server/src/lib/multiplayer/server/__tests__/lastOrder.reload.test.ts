/**
 * A player gives an order and loses the page before the answer. The real
 * client and a durable host settle what became of it, and it happens once.
 */
import type { ILastOrder, ILastOrderStore } from '@/lib/multiplayer/lastOrder';
import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IClientMessage } from '@/types/multiplayer/Protocol';

import { adapted, pilot } from '@/engine/__tests__/catalogBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { GameEngine } from '@/engine/GameEngine';
import { connect, type IClientWebSocket } from '@/lib/multiplayer/client';
import { recoverActiveMatches } from '@/lib/multiplayer/server/MatchRecovery';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { GameSide, GameEventType, GamePhase } from '@/types/gameplay';
import { createAmmoConsumedEvent } from '@/utils/gameplay/gameEvents';

import type { ServerMatchHost } from '../ServerMatchHost';

import { buildCommandReceipt } from '../matchCommandBatch';
import { orderReceiptMessage, orderStatus } from '../orderStatus';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import { stepRecoveryTurn } from './interactiveRecoveryTurn.test-helpers';
import {
  counts,
  current,
  MATCH_ID,
  registerViewerHeadMatch,
} from './viewerHeadMatch.test-helpers';
import { commitRewind } from './warmReconnectMatch.test-helpers';

registerViewerHeadMatch();

/** What the tab keeps; the server tests run without a browser. */
function tabStore(): ILastOrderStore {
  let kept: string | null = null;
  return {
    read: () => (kept ? (JSON.parse(kept) as ILastOrder[]) : []),
    write: (last) => {
      kept = last && JSON.stringify(last);
    },
  };
}

/** How long the stored record of the battle is. */
const recorded = async (): Promise<number> =>
  (await current().files.store().getEvents(MATCH_ID)).length;

let pages = 0;

/** A page of the guest's tab, on a line that may break in either direction. */
async function openPage(
  host: ServerMatchHost,
  lastOrder: ILastOrderStore,
  line: {
    losesOrders?: true;
    losesAnswers?: true;
    beforeOrder?: () => Promise<void>;
    holdInquiry?: () => Promise<void>;
  } = {},
) {
  const { playerId } = current().guest;
  const key = `last-order-${++pages}`;
  const told: ILastOrder[] = [];
  let work = Promise.resolve();
  let joined = false;
  const handle = async (message: IClientMessage): Promise<void> => {
    if (message.kind === 'SessionJoin') {
      await host.handleSessionJoin(
        server,
        playerId,
        undefined,
        MATCH_ID,
        message.deliveryCursor,
        message.replayFidelityReaderMaxVersion,
        message.streamGeneration,
      );
      joined = true;
    } else if (message.kind === 'DeliveryAck') {
      await host.handleDeliveryAck(
        playerId,
        message.deliverySequence,
        message.streamGeneration,
      );
    } else if (message.kind === 'OrderInquiry') {
      await line.holdInquiry?.();
      await host.handleOrderInquiry(key, playerId, message.intentId);
    } else if (message.kind === 'Intent' && !line.losesOrders) {
      await line.beforeOrder?.();
      await host.handleIntent(message, key, playerId, 'socket');
    }
  };
  const page: IClientWebSocket = {
    readyState: 1,
    send: (data) => {
      work = work.then(() => handle(JSON.parse(data) as IClientMessage));
    },
    close: () => undefined,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
  };
  const server: IMatchSocket = {
    readyState: 1,
    send: (data: string) => {
      if (!joined || !line.losesAnswers) page.onmessage?.({ data });
    },
    close: () => undefined,
  };
  const client = connect(
    'ws://in-memory/x',
    MATCH_ID,
    { playerId, token: 'tok' },
    { socketFactory: () => page, reconnect: false, lastOrder },
  );
  client.on('event', () => undefined);
  client.on('lastOrder', (last) => told.push(last as ILastOrder));
  expect(await host.admitSocket(server, playerId, key, true)).not.toBeNull();
  page.onopen?.({});
  const settle = async (): Promise<void> => {
    let done;
    do {
      done = work;
      await done;
    } while (done !== work);
  };
  await settle();
  expect(client.isReady()).toBe(true);
  return {
    told,
    settle,
    async endPhase(): Promise<void> {
      const { turn, phase } = host.getSessionForTests().currentState;
      client.send({ kind: 'AdvancePhase', from: { turn, phase } });
      await settle();
    },
    reload(): void {
      client.close();
      host.detachSocket(server);
    },
  };
}

it('keeps the private acknowledgement when two players end the same phase', async () => {
  const { host, gm, store } = current();
  const tab = tabStore();
  const { turn, phase } = host.getSessionForTests().currentState;
  const before = await recorded();
  let once: Awaited<ReturnType<typeof counts>> | undefined;
  const first = await openPage(host, tab, {
    beforeOrder: async () => {
      await gm.submit(
        gm.envelope(
          'first-press',
          { kind: 'AdvancePhase', from: { turn, phase } },
          gm.head(),
        ),
      );
      once = await counts();
    },
  });
  await first.endPhase();
  expect(await recorded()).toBeGreaterThan(before);
  expect(await counts()).toEqual(once);
  const [saved] = tab.read();
  expect(saved.answer?.result).toBe('accepted');
  expect(
    await store.getCommandReceipt(MATCH_ID, saved.order.intentId!),
  ).toBeNull();
  first.reload();
  const back = await openPage(host, tab);
  expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
  expect(await counts()).toEqual(once);
  back.reload();
});

it('corrects a timeout once when the delayed host answers both inquiries', async () => {
  const tab = tabStore();
  const { host } = current();
  const first = await openPage(host, tab, { losesAnswers: true });
  const before = await recorded();
  await first.endPhase();
  const after = await recorded();
  expect(after).toBeGreaterThan(before);
  first.reload();
  const hold = Promise.withResolvers<void>();
  const inquiry = Promise.withResolvers<void>();
  const holdInquiry = jest.fn(() => {
    inquiry.resolve();
    return hold.promise;
  });
  const ready = openPage(host, tab, { holdInquiry });
  await inquiry.promise;
  await jest.advanceTimersByTimeAsync(40001);
  expect(tab.read()[0].answer?.result).toBe('unconfirmed');
  hold.resolve();
  const back = await ready;
  expect(holdInquiry).toHaveBeenCalledTimes(2);
  expect(await recorded()).toBe(after);
  expect(back.told.map((item) => item.answer?.result)).toEqual([
    'unconfirmed',
    'accepted',
  ]);
  expect(tab.read()[0].answer?.result).toBe('accepted');
  back.reload();
});

/** The host after the server started again, with the other player back. */
async function restarted(): Promise<ServerMatchHost> {
  const { files, gm } = current();
  const { hosts } = await recoverActiveMatches(files.reopen());
  const host = hosts.get(MATCH_ID);
  if (!host) throw new Error('The match was not recovered');
  const socket = {
    readyState: 1,
    send: () => undefined,
    close: () => undefined,
  };
  expect(await host.admitSocket(socket, gm.playerId)).not.toBeNull();
  return host;
}

describe.each([false, true])(
  'the last order (server restarted: %s)',
  (restart) => {
    const comeBack = async (tab: ILastOrderStore) => {
      const host = restart ? await restarted() : current().host;
      return openPage(host, tab);
    };

    it('was accepted, and is not carried out again', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesAnswers: true });
      const before = await recorded();
      await page.endPhase();
      const after = await recorded();
      expect(after).toBeGreaterThan(before);
      expect(tab.read()[0]?.answer).toBeUndefined();
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
      expect(await recorded()).toBe(after);
    });

    it('never arrived, and needs a fresh order', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesOrders: true });
      const before = await recorded();
      await page.endPhase();
      expect(await recorded()).toBe(before);
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
      const once = await recorded();
      expect(once).toBe(before);
      back.reload();
      await comeBack(tab);
      expect(await recorded()).toBe(once);
    });

    it('never arrived, and was missed: the battle went on without it', async () => {
      const tab = tabStore();
      const page = await openPage(current().host, tab, { losesOrders: true });
      await page.endPhase();
      const { gm } = current();
      const before = await recorded();
      await gm.submit(gm.envelope('gm-1', { kind: 'AdvancePhase' }, gm.head()));
      const after = await recorded();
      expect(after).toBeGreaterThan(before);
      page.reload();

      const back = await comeBack(tab);
      expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
      expect(await recorded()).toBe(after);
    });
  },
);

it('never carries out a rate-limited order after losing the refusal', async () => {
  const tab = tabStore();
  const page = await openPage(current().host, tab, { losesAnswers: true });
  const before = await recorded();
  const limit = jest
    .spyOn(IntentRateLimiter.prototype, 'tryConsume')
    .mockReturnValueOnce(false);
  try {
    await page.endPhase();
  } finally {
    limit.mockRestore();
  }
  expect(await recorded()).toBe(before);
  page.reload();
  const back = await openPage(current().host, tab);
  expect(await recorded()).toBe(before);
  expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
});

it.each([true, false])(
  'checks whether the rewind retained the order (%s)',
  async (retained) => {
    const tab = tabStore();
    const { host, store, targetRevision } = current();
    const page = await openPage(host, tab, { losesAnswers: true });
    await page.endPhase();
    const after = await recorded();
    page.reload();
    const turns = createHostedTurnDriver(MATCH_ID);
    await turns.driveTo(host, 'later', GamePhase.Movement, 2);
    await commitRewind(store, host, retained ? after : targetRevision);
    const back = await openPage(host, tab);
    expect(back.told).toMatchObject([
      { answer: { result: retained ? 'accepted' : 'undone' } },
    ]);
  },
);

it('reports a rejected shot privately instead of acknowledging the invalid event as success', async () => {
  const { host, gm, store } = current();
  const turns = createHostedTurnDriver(MATCH_ID);
  await turns.driveTo(host, 'fog', GamePhase.WeaponAttack);
  const before = await recorded();
  const answer = await gm.submit(
    gm.envelope(
      'invalid-shot',
      {
        kind: 'Attack',
        attackerId: 'player-1-atlas-as7-d',
        targetId: 'opponent-1-marauder-mad-3r',
        weaponIds: ['no-such-weapon'],
      },
      gm.head(),
    ),
  );
  expect(
    (await store.getEvents(MATCH_ID)).slice(before).map((event) => event.type),
  ).toEqual(['attack_invalid']);
  expect(answer.sent).toContainEqual(
    expect.objectContaining({
      kind: 'Error',
      intentId: 'invalid-shot',
      reason: expect.stringMatching(/weapon/i),
    }),
  );
  expect(answer.sent.some((frame) => frame.kind === 'IntentAck')).toBe(false);
  const { connectionKey, frames } = gm.latest();
  await host.handleOrderInquiry(connectionKey, gm.playerId, 'invalid-shot');
  expect(frames.at(-1)).toMatchObject({
    kind: 'OrderStatus',
    result: 'refused',
    reason: expect.stringMatching(/weapon/i),
  });
  const replayed = await gm.submit(
    gm.envelope(
      'invalid-shot',
      {
        kind: 'Attack',
        attackerId: 'player-1-atlas-as7-d',
        targetId: 'opponent-1-marauder-mad-3r',
        weaponIds: ['no-such-weapon'],
      },
      gm.head(),
    ),
  );
  expect(replayed.sent).toEqual([
    expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
  ]);
  expect(await recorded()).toBe(before + 1);
});

it('cannot distinguish another player’s live or archived order from a missing id', async () => {
  const { guest, gm, host, store, targetRevision } = current();
  const id = 'private-end-phase';
  await gm.submit(gm.envelope(id, { kind: 'AdvancePhase' }, gm.head()));
  const check = async () => {
    const { connectionKey, frames } = guest.latest();
    const before = gm.allFrames().length;
    for (const intentId of [id, 'never-an-order']) {
      await host.handleOrderInquiry(connectionKey, guest.playerId, intentId);
      expect(frames.at(-1)).toEqual({
        kind: 'OrderStatus',
        matchId: MATCH_ID,
        ts: expect.any(String),
        intentId,
        result: 'missed',
      });
    }
    expect(gm.allFrames()).toHaveLength(before);
  };
  await check();
  await commitRewind(store, host, targetRevision);
  await guest.join();
  await check();
});

it('accepts End Phase when a previously declared shot fails during resolution under fog', async () => {
  const atlas = 'battlemechs/2-star-league/standard/Atlas AS7-D';
  const { Player, Opponent } = GameSide;
  const p = adapted(atlas, Player, 'p'),
    o = adapted(atlas, Opponent, 'o');
  const session = new GameEngine({
    seed: 1,
    mapRadius: 8,
    turnLimit: 5,
    sequencedTurns: true,
    hidden: { fogOfWar: true },
  }).createInteractiveSession(
    [p],
    [o],
    [pilot('p', Player), pilot('o', Opponent)],
  );
  const game = () => session.getSession();
  while (game().currentState.phase !== GamePhase.WeaponAttack)
    stepRecoveryTurn(session);
  for (const bin of Object.values(game().currentState.units.p!.ammoState ?? {}))
    recordEvent(session, ({ id, currentState }, seq) =>
      createAmmoConsumedEvent(
        id,
        seq,
        currentState.turn,
        GamePhase.WeaponAttack,
        'p',
        bin.binId,
        bin.weaponType,
        bin.remainingRounds,
        0,
      ),
    );
  session.applyAttack(
    'p',
    'o',
    p.weapons!.filter((w) => /lrm/i.test(w.name)).map((w) => w.id),
  );
  while (session.getActiveUnitId()) stepRecoveryTurn(session);
  const start = game().events.length;
  session.advancePhase();
  const events = game().events.slice(start);
  expect(events.map((event) => event.type)).toEqual(
    expect.arrayContaining([
      GameEventType.AttackInvalid,
      GameEventType.PhaseChanged,
    ]),
  );
  expect(game().currentState.phase).toBe(GamePhase.PhysicalAttack);
  const { store } = current();
  const receipt = buildCommandReceipt(
    MATCH_ID,
    {
      commandId: 'end-phase',
      actorId: 'guest',
      expectedRevision: start,
      events,
      intentFingerprint: 'present',
    },
    new Date().toISOString(),
  );
  jest.spyOn(store, 'getCommandReceipt').mockResolvedValueOnce(receipt);
  jest.spyOn(store, 'getEvents').mockResolvedValueOnce(events);
  const live = orderReceiptMessage(
    MATCH_ID,
    'end-phase',
    events,
    game().config,
  );
  const reload = await orderStatus(
    store,
    game(),
    MATCH_ID,
    'guest',
    'end-phase',
    true,
  );
  expect([live.kind, reload]).toEqual(['IntentAck', { result: 'accepted' }]);
});
