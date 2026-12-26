/** What a player is told of the last order after a reload or a lost line. */
import { GamePhase } from '@/types/gameplay';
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
function openPage(token = 'tok') {
  const sockets: IClientWebSocket[] = [];
  const sent: ISent[] = [];
  const told: ILastOrder[] = [];
  const errors: unknown[] = [];
  const client = connect(
    'ws://localhost/x',
    'm1',
    { playerId: 'p1', token },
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

  it('keeps an acknowledged End Phase on a fresh projection of the same history', () => {
    const page = openPage();
    page.join();
    page.client.send({
      kind: 'AdvancePhase',
      from: { turn: 1, phase: GamePhase.Movement },
    });
    const [{ intentId }] = page.orders();
    page.inject(ack(intentId));
    page.client.close();
    const back = openPage();
    back.join(GENERATION, { replacesStream: true });
    expect(back.inquiries()).toEqual([]);
    expect(back.told).toMatchObject([{ answer: { result: 'accepted' } }]);
  });

  it('checks an acknowledged End Phase against the new history on a cold reload', () => {
    const page = openPage();
    page.join();
    page.client.send({
      kind: 'AdvancePhase',
      from: { turn: 1, phase: GamePhase.Movement },
    });
    const [{ intentId }] = page.orders();
    page.inject(ack(intentId));
    page.client.close();
    const back = openPage();
    back.join(AFTER_REWIND);
    expect(back.inquiries()).toEqual([intentId]);
    back.inject({ kind: 'OrderStatus', intentId, result: 'undone' });
    expect(back.told).toMatchObject([{ answer: { result: 'undone' } }]);
  });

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

it('retries only setup and never sends an active decision again', () => {
  const page = openPage();
  page.join();
  for (const intent of [
    { kind: 'TakeOver', slotId: 'a' },
    { kind: 'MarkSeatAi', slotId: 'b' },
    { kind: 'MarkAway', slotId: 'c' },
    { kind: 'EndAway' },
    { kind: 'ForfeitMatch' },
    { kind: 'RewindRequest', targetRevision: 0, reason: 'mistake' },
    { kind: 'SetReady', slotId: 'a', ready: true },
  ] as const)
    page.client.send(intent);
  const original = page.orders();
  expect(original).toHaveLength(7);
  page.loseLine();
  jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
  page.join();
  expect(page.orders().slice(7)).toEqual([original[6]]);
  for (const id of page.inquiries())
    page.inject({ kind: 'OrderStatus', intentId: id, result: 'missed' });
  expect(page.told.map((item) => item.answer?.result)).toEqual(
    Array(6).fill('unconfirmed'),
  );
});

it.each([
  { kind: 'Concede', side: 'player', proposalOnly: true },
  { kind: 'Concede', side: 'player' },
  { kind: 'DeclineConcede', side: 'player' },
] as const)(
  'asks about $kind without repeating a private decision on reconnect',
  (intent) => {
    const page = openPage();
    page.join();
    page.client.send(intent);
    const [original] = page.orders();
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join();
    expect(page.inquiries()).toEqual([original!.intentId]);
    page.inject({
      kind: 'OrderStatus',
      intentId: original!.intentId,
      result: 'missed',
    });
    page.inject({ kind: 'Heartbeat' });
    expect(page.orders()).toEqual([original]);
    expect(page.told).toMatchObject([{ answer: { result: 'unconfirmed' } }]);
    page.client.close();
  },
);

it.each([false, true])(
  'excludes team votes from the public rewind notice (public order %s)',
  (publicOrder) => {
    const page = openPage();
    const replaced = jest.fn();
    page.client.on('streamReplaced', replaced);
    page.join();
    page.client.send({ kind: 'Concede', side: 'player', proposalOnly: true });
    page.client.send({ kind: 'DeclineConcede', side: 'player' });
    if (publicOrder) page.client.send({ kind: 'AdvancePhase' });
    page.join(AFTER_REWIND, { replacesStream: true });
    expect(replaced).toHaveBeenCalledWith(
      expect.objectContaining({
        clearedPendingIntentCount: publicOrder ? 1 : 0,
      }),
    );
    expect(page.inquiries()).toEqual(
      page.orders().map(({ intentId }) => intentId),
    );
    page.client.close();
  },
);

it('does not claim a concession vote was missed without a journal receipt', () => {
  const page = openPage();
  page.join();
  page.client.send({ kind: 'Concede', side: 'player' });
  page.client.close();
  const next = openPage();
  next.join();
  next.inject({
    kind: 'OrderStatus',
    intentId: page.orders()[0]!.intentId,
    result: 'missed',
  });
  expect(next.orders()).toEqual([]);
  expect(next.told).toMatchObject([{ answer: { result: 'unconfirmed' } }]);
});

it('rechecks only the lost inquiry and releases the other result even if the reply never comes', () => {
  const page = pageWithOrder();
  page.client.send({ kind: 'Pass', unitId: 'unit' });
  page.client.close();
  const next = openPage();
  next.join();
  const [one, two] = next.inquiries();
  next.inject({ kind: 'OrderStatus', intentId: two, result: 'accepted' });
  for (let i = 0; i < 12; i++) next.inject({ kind: 'Heartbeat' });
  expect(next.inquiries()).toEqual([one, two, one]);
  expect(next.told.map((item) => item.answer?.result)).toEqual([
    'unconfirmed',
    'accepted',
  ]);
  expect(next.orders()).toEqual([]);
});

it('allows a fresh Pass after a phase change with the first answer still pending', () => {
  const page = openPage();
  page.join();
  const pass = { kind: 'Pass', unitId: 'unit' } as const;
  page.client.send(pass);
  page.client.send(pass);
  expect(page.orders()).toHaveLength(1);
  page.inject({
    kind: 'Event',
    deliverySequence: 1,
    event: {
      id: 'e1',
      sequence: 1,
      type: 'phase_changed',
      payload: { turn: 2 },
    },
  });
  page.client.send(pass);
  expect(page.orders()).toHaveLength(2);
});

it('does not treat the resolution of a previous shot as a refusal of End Phase', () => {
  const page = pageWithOrder();
  const intentId = page.order.intentId;
  page.inject({
    kind: 'Event',
    deliverySequence: 1,
    event: {
      id: 'e1',
      type: 'attack_invalid',
      sequence: 1,
      payload: { intentId, reason: 'OutOfAmmo' },
    },
  });
  page.inject(ack(intentId));
  expect(lastOrderStore('m1', 'p1').read()[0]?.answer).toEqual({
    result: 'accepted',
  });
});

it.each([6, 168])(
  'checks a pending Pass by id after same-player token renewal at %i hours',
  (hours) => {
    const page = openPage();
    page.join();
    page.client.send({ kind: 'Pass', unitId: 'unit' });
    const id = page.orders()[0]!.intentId;
    page.loseLine();
    page.client.close();
    jest.setSystemTime(Date.now() + hours * 3600000);
    const next = openPage('renewed');
    next.join();
    expect(next.inquiries()).toEqual([id]);
    expect(next.orders()).toEqual([]);
    next.inject({ kind: 'OrderStatus', intentId: id, result: 'missed' });
    expect(next.told).toMatchObject([{ answer: { result: 'missed' } }]);
  },
);

it('releases an ordinary unanswered order after the inquiry expires on the same connection history', () => {
  const page = pageWithOrder();
  page.loseLine();
  jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
  page.join();
  expect(page.client.lifecycle().pendingIntentCount).toBe(1);
  page.inject({ kind: 'Heartbeat' });
  page.inject({ kind: 'Heartbeat' });
  expect(page.client.lifecycle().pendingIntentCount).toBe(0);
  expect(page.orders()).toEqual([page.order]);
});

it.each(['accepted', 'lost', 'rewound'] as const)(
  'checks the original publication on reconnect when the reply is %s',
  (outcome) => {
    const page = pageWithOrder();
    const intentId = page.order.intentId;
    page.inject({
      kind: 'Error',
      code: 'STORE_FAILURE',
      intentId,
      recoveryAction: 'retry-committed-order',
    });
    page.loseLine();
    jest.advanceTimersByTime(RECONNECT_INITIAL_MS);
    page.join(outcome === 'rewound' ? AFTER_REWIND : GENERATION);
    expect(page.inquiries()).toEqual([intentId]);
    expect(page.orders()).toEqual([page.order]);
    if (outcome === 'accepted')
      page.inject({ kind: 'OrderStatus', intentId, result: 'accepted' });
    for (let beat = 0; beat < 3; beat++) page.inject({ kind: 'Heartbeat' });
    if (outcome === 'lost') {
      expect(page.client.lifecycle().pendingIntentCount).toBe(1);
      expect(page.orders()).toEqual(Array(4).fill(page.order));
      page.inject(ack(intentId));
      expect(page.told.map((item) => item.answer?.result)).toEqual([
        'unconfirmed',
        'accepted',
      ]);
      page.inject({ kind: 'Heartbeat' });
      expect(page.orders()).toHaveLength(4);
    } else expect(page.orders()).toEqual([page.order]);
    expect(page.client.lifecycle().pendingIntentCount).toBe(0);
  },
);

it.each([false, true])(
  'keeps the acknowledged Pass across a private proposal on reload (answered %s)',
  (answered) => {
    const page = openPage();
    page.join();
    page.client.send({ kind: 'Pass', unitId: 'bravo' });
    const pass = page.orders()[0]!.intentId;
    page.inject(ack(pass));
    page.client.send({ kind: 'Concede', side: 'player', proposalOnly: true });
    const proposal = page.orders()[1]!.intentId;
    if (answered) page.inject(ack(proposal));
    page.client.close();

    const next = openPage();
    next.join();
    expect(next.inquiries()).toEqual([pass, proposal]);
    next.inject({ kind: 'OrderStatus', intentId: pass, result: 'accepted' });
    expect(next.told).toMatchObject([{ order: { intentId: pass } }]);
    next.client.dismissOrder?.(pass!);
    expect(
      lastOrderStore('m1', 'p1')
        .read()
        .map(({ order }) => order.intentId),
    ).toEqual([proposal]);
    expect(next.orders()).toEqual([]);
    next.client.close();
  },
);

it('replaces only settled receipts for the same audience', () => {
  const page = openPage();
  page.join();
  for (const intent of [
    { kind: 'Concede', side: 'player', proposalOnly: true },
    { kind: 'Pass', unitId: 'bravo' },
    { kind: 'Concede', side: 'opponent', proposalOnly: true },
    { kind: 'DeclineConcede', side: 'player' },
    { kind: 'Pass', unitId: 'alpha' },
  ] as const) {
    page.client.send(intent);
    page.inject(ack(page.orders().at(-1)!.intentId));
  }
  const ids = page.orders().map(({ intentId }) => intentId);
  expect(ids).toHaveLength(5);
  page.client.close();
  const next = openPage();
  next.join();
  expect(next.inquiries()).toEqual(ids.slice(2));
  expect(next.orders()).toEqual([]);
  next.client.close();
});
