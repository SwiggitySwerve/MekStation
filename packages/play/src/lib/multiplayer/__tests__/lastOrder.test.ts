/** What a player is told of the last order after a reload or a lost line. */
import { nowIso, RECONNECT_INITIAL_MS } from '@/types/multiplayer/Protocol';

import { connect, type IClientWebSocket } from '../client';
import { lastOrderStore, type ILastOrder } from '../lastOrder';

jest.useFakeTimers();

const GENERATION = 'a'.repeat(32);
const AFTER_REWIND = 'b'.repeat(32);

interface ISent {
  readonly kind: string;
  readonly intentId?: string;
}

/** One page of the tab: opening another one is a reload. */
function openPage() {
  const sockets: IClientWebSocket[] = [];
  const sent: ISent[] = [];
  const told: ILastOrder[] = [];
  const errors: unknown[] = [];
  const client = connect(
    'ws://localhost/x',
    'm1',
    { playerId: 'p1', token: 'tok' },
    {
      lastOrder: lastOrderStore('m1', 'p1'),
      socketFactory: () => {
        const socket: IClientWebSocket = {
          readyState: 1,
          send: (data) => sent.push(JSON.parse(data) as ISent),
          close: () => undefined,
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
        };
        sockets.push(socket);
        return socket;
      },
    },
  );
  client.on('lastOrder', (last) => told.push(last as ILastOrder));
  client.on('error', (error) => errors.push(error));
  client.on('event', () => undefined);
  const inject = (message: object) =>
    sockets.at(-1)!.onmessage?.({
      data: JSON.stringify({ matchId: 'm1', ts: nowIso(), ...message }),
    });
  return {
    client,
    told,
    errors,
    inject,
    inquiries: () =>
      sent.filter(({ kind }) => kind === 'OrderInquiry').map((m) => m.intentId),
    orders: () => sent.filter(({ kind }) => kind === 'Intent'),
    /** Joins and gets the whole battle. */
    join(streamGeneration = GENERATION, more: object = {}) {
      sockets.at(-1)!.onopen?.({});
      inject({
        kind: 'ReplayStart',
        fromDeliverySequence: 0,
        totalEvents: 1,
        streamGeneration,
        ...more,
      });
      inject({
        kind: 'ReplayChunk',
        deliverySequences: [0],
        events: [{ id: 'e0', type: 'phase_changed' }],
      });
      inject({ kind: 'ReplayEnd', toDeliverySequence: 0 });
    },
    loseLine: () => sockets.at(-1)!.onclose?.({}),
  };
}

const ack = (intentId?: string) => ({ kind: 'IntentAck', intentId });
const refusal = (
  code: string,
  intentId?: string,
  reason = 'It is not your turn.',
) => ({
  kind: 'Error',
  code,
  reason,
  intentId,
});

/** A page that gave an order, which the server may have answered. */
function pageWithOrder(answer?: (intentId?: string) => object) {
  const page = openPage();
  page.join();
  page.client.send({ kind: 'AdvancePhase' });
  const [order] = page.orders();
  if (answer) page.inject(answer(order?.intentId));
  return { ...page, order: order! };
}

beforeEach(() => sessionStorage.clear());

describe('the last order after a reload', () => {
  it('asks only for the status of the unanswered order', () => {
    const { order, client, told } = pageWithOrder();
    client.close();
    const back = openPage();
    back.join();
    expect(back.orders()).toEqual([]);
    expect(back.inquiries()).toEqual([order.intentId]);
    expect(back.told).toEqual([]);
    back.inject(ack(order.intentId));
    expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
    expect(told).toEqual([]);

    // A later rewind may have removed an accepted order. Check its id again.
    back.client.close();
    const again = openPage();
    again.join();
    expect(again.orders()).toEqual([]);
    expect(again.inquiries()).toEqual([order.intentId]);
    again.inject({
      kind: 'OrderStatus',
      intentId: order.intentId,
      result: 'accepted',
    });
    expect(again.told).toMatchObject([{ answer: { result: 'accepted' } }]);
  });

  it('gives the reason of a refusal, also one from before the reload', () => {
    const { client, order } = pageWithOrder((id) =>
      refusal('INVALID_INTENT', id),
    );
    client.close();
    const back = openPage();
    back.join();
    expect(back.orders()).toEqual([]);
    expect(back.told).toMatchObject([
      {
        order: { intentId: order.intentId },
        answer: { result: 'refused', reason: 'It is not your turn.' },
      },
    ]);
  });

  it('says that an order was missed when the battle has gone on without it', () => {
    const { client, order } = pageWithOrder();
    client.close();
    const back = openPage();
    back.join();
    back.inject({
      kind: 'OrderStatus',
      intentId: order.intentId,
      result: 'missed',
    });
    expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
  });

  it.each([undefined, ack])(
    'does not give an order from before a rewind again (answer %p)',
    (answer) => {
      const { client, order } = pageWithOrder(answer);
      client.close();
      const back = openPage();
      back.join(AFTER_REWIND, {
        wentBackTo: { turn: 1, phase: 'movement', at: nowIso() },
      });
      expect(back.orders()).toEqual([]);
      expect(back.told).toEqual([]);
      back.inject({
        kind: 'OrderStatus',
        intentId: order.intentId,
        result: 'undone',
      });
      expect(back.told).toMatchObject([{ answer: { result: 'undone' } }]);
    },
  );

  it('keeps nothing of the lobby', () => {
    const page = openPage();
    page.join();
    page.client.send({ kind: 'SetReady', slotId: 'alpha-1', ready: true });
    page.client.close();
    const back = openPage();
    back.join();
    expect(back.orders()).toEqual([]);
    expect(back.told).toEqual([]);
  });

  it('knows nothing of another player or match', () => {
    pageWithOrder();
    expect(lastOrderStore('m1', 'p1').read()).toHaveLength(1);
    expect(lastOrderStore('m1', 'p2').read()).toHaveLength(0);
    expect(lastOrderStore('m2', 'p1').read()).toHaveLength(0);
  });
});

describe('the last order after a lost connection', () => {
  const lostAndBack = () => {
    const page = pageWithOrder();
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join();
    expect(page.orders()).toEqual([page.order]);
    expect(page.inquiries()).toEqual([page.order.intentId]);
    return page;
  };

  it('tells what the server says of it', () => {
    const page = lostAndBack();
    page.inject(ack(page.order.intentId));
    // A second answer says nothing new.
    page.inject(ack(page.order.intentId));
    expect(page.told).toMatchObject([{ answer: { result: 'accepted' } }]);
  });

  it('does not mistake a duplicate refusal for success', () => {
    const page = lostAndBack();
    page.inject(refusal('DUPLICATE_INTENT', page.order.intentId));
    expect(page.told).toMatchObject([{ answer: { result: 'refused' } }]);
    expect(page.errors).toHaveLength(1);
  });

  it('is quiet about an order answered while the line held', () => {
    const page = pageWithOrder(ack);
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join();
    expect(page.told).toEqual([]);
  });
});

it.each([GENERATION, AFTER_REWIND])(
  'checks both unanswered orders without resending on generation %s',
  (generation) => {
    const page = pageWithOrder();
    page.client.send({ kind: 'Pass', unitId: 'unit' });
    page.client.close();
    const next = openPage();
    next.join(generation);
    expect(next.orders()).toEqual([]);
    expect(next.inquiries()).toEqual(
      page.orders().map((order) => order.intentId),
    );
  },
);
it('sends one pending order for a double click', () => {
  const page = pageWithOrder();
  page.client.send({ kind: 'AdvancePhase' });
  expect(page.orders()).toHaveLength(1);
});

it('does not let an acknowledgement override a stamped invalid attack', () => {
  const page = openPage();
  page.join();
  page.client.send({
    kind: 'Attack',
    attackerId: 'own',
    targetId: 'target',
    weaponIds: ['gun'],
  });
  const intentId = page.orders()[0]!.intentId;
  page.inject({
    kind: 'Event',
    deliverySequence: 1,
    event: {
      id: 'e1',
      type: 'attack_invalid',
      sequence: 1,
      payload: {
        intentId,
        reason: 'OutOfAmmo',
        details: 'private diagnostics',
      },
    },
  });
  page.inject(ack(intentId));
  const answer = lastOrderStore('m1', 'p1').read()[0]?.answer;
  expect(answer).toMatchObject({
    result: 'refused',
    reason: expect.stringMatching(/out of ammo/i),
  });
  expect(JSON.stringify(answer)).not.toContain('private diagnostics');
});

it('keeps the order of issue when a later refusal was answered before the first order', () => {
  const page = pageWithOrder();
  page.client.send({ kind: 'Pass', unitId: 'own' });
  const second = page.orders()[1]!;
  page.inject(refusal('INVALID_INTENT', second.intentId));
  page.client.close();
  const next = openPage();
  next.join();
  next.inject({
    kind: 'OrderStatus',
    intentId: page.order.intentId,
    result: 'missed',
  });
  expect(next.told.map((item) => item.order.intentId)).toEqual([
    page.order.intentId,
    second.intentId,
  ]);
});
