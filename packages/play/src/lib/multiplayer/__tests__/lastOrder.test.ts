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
  it('asks for an order without an answer once more, under its own id', () => {
    const { order, client, told } = pageWithOrder();
    client.close();
    const back = openPage();
    back.join();
    expect(back.orders()).toEqual([order]);
    expect(back.told).toEqual([]);
    back.inject(ack(order.intentId));
    expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
    expect(told).toEqual([]);

    // Answered now: the next page asks nothing and still can tell.
    back.client.close();
    const again = openPage();
    again.join();
    expect(again.orders()).toEqual([]);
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
    back.inject(refusal('STALE_BRANCH', order.intentId, 'resync'));
    expect(back.told).toMatchObject([{ answer: { result: 'missed' } }]);
  });

  it.each([undefined, ack])(
    'does not give an order from before a rewind again (answer %p)',
    (answer) => {
      const { client } = pageWithOrder(answer);
      client.close();
      const back = openPage();
      back.join(AFTER_REWIND, {
        wentBackTo: { turn: 1, phase: 'movement', at: nowIso() },
      });
      expect(back.orders()).toEqual([]);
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
    expect(lastOrderStore('m1', 'p1').read()).not.toBeNull();
    expect(lastOrderStore('m1', 'p2').read()).toBeNull();
    expect(lastOrderStore('m2', 'p1').read()).toBeNull();
  });
});

describe('the last order after a lost connection', () => {
  const lostAndBack = () => {
    const page = pageWithOrder();
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join();
    expect(page.orders()).toEqual([page.order, page.order]);
    return page;
  };

  it('tells what the server says of it', () => {
    const page = lostAndBack();
    page.inject(ack(page.order.intentId));
    // A second answer says nothing new.
    page.inject(ack(page.order.intentId));
    expect(page.told).toMatchObject([{ answer: { result: 'accepted' } }]);
  });

  it('takes the word of a server that only knows it had the order', () => {
    const page = lostAndBack();
    page.inject(refusal('DUPLICATE_INTENT', page.order.intentId));
    expect(page.told).toMatchObject([{ answer: { result: 'accepted' } }]);
    expect(page.errors).toEqual([]);
  });

  it('is quiet about an order answered while the line held', () => {
    const page = pageWithOrder(ack);
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join();
    expect(page.told).toEqual([]);
  });
});
