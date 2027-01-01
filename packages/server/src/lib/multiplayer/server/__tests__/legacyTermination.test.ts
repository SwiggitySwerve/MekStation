/** A battle started before the journal still has a transactional event store.
 * What holds for the end of a battle with a journal too is asked of both. */
import {
  _resetCombatOutcomeBus,
  subscribeToCombatOutcome,
} from '@/engine/combatOutcomeBus';
import { logger } from '@/utils/logger';

import { recoverActiveMatches } from '../MatchRecovery';
import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';

let battle: CrewBattle;
let outcomes: string[];
let stop: () => void;

async function open(journal: boolean): Promise<void> {
  battle = journal
    ? await CrewBattle.open()
    : await CrewBattle.openWithoutJournal(false);
  fakeTimeouts();
}

beforeEach(() => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
  outcomes = [];
  stop = subscribeToCombatOutcome(({ matchId }) => {
    outcomes.push(matchId);
  });
});

afterEach(async () => {
  _resetCombatOutcomeBus();
  jest.useRealTimers();
  jest.restoreAllMocks();
  await battle.dispose();
});

const saved = () => battle.store.getEvents(CREW_MATCH);
const result = () => battle.store.getCombatOutcomeOutbox(CREW_MATCH);

describe.each([
  { kind: 'Concede', side: 'player' },
  { kind: 'ForfeitMatch' },
] as const)('$kind', (order) => {
  const finish = () => battle.order('host', order, { intentId: 'end' });
  beforeEach(() => open(false));

  it('saves the result with the ending before telling the campaign', async () => {
    const append = battle.store.appendCommandBatch.bind(battle.store);
    const during: number[] = [];
    jest
      .spyOn(battle.store, 'appendCommandBatch')
      .mockImplementation(async (...args) => {
        during.push(outcomes.length);
        const written = await append(...args);
        during.push(outcomes.length);
        return written;
      });
    expect(refusals(await finish())).toEqual([]);
    expect(during).toEqual([0, 0]);
    expect(await battle.ended()).toBe(true);
    expect(await result()).toMatchObject({
      matchId: CREW_MATCH,
      publishedAt: expect.any(String),
    });
    expect(outcomes).toEqual([CREW_MATCH]);
    await battle.host.closeMatch();
    expect(outcomes).toEqual([CREW_MATCH]);
  });

  it('does not tell the campaign or consume the order when the save fails', async () => {
    const before = battle.host.getSessionForTests();
    const events = await saved();
    const cursor = battle.host.highestSeq();
    const full = new Error('no room');
    jest.spyOn(battle.store, 'appendCommandBatch').mockRejectedValueOnce(full);
    const single = jest
      .spyOn(battle.store, 'appendEvent')
      .mockRejectedValueOnce(full);
    expect(refusals(await finish())).toEqual([
      expect.stringContaining('STORE_FAILURE'),
    ]);
    expect(outcomes).toEqual([]);
    expect(battle.host.getSessionForTests()).toEqual(before);
    expect(await saved()).toEqual(events);
    expect(battle.host.highestSeq()).toBe(cursor);
    expect(await result()).toBeNull();
    expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe('active');
    single.mockRestore();
    expect(refusals(await finish())).toEqual([]);
    expect(await battle.ended()).toBe(true);
    expect(outcomes).toEqual([CREW_MATCH]);
  });

  it('delivers the saved result once after a failed send', async () => {
    jest
      .spyOn(battle.store, 'markPublicationsPublished')
      .mockRejectedValueOnce(new Error('busy'));
    await expect(finish()).rejects.toThrow('busy');
    expect(await battle.ended()).toBe(true);
    expect(outcomes).toEqual([]);
    expect((await result())?.publishedAt).toBeNull();
    jest.advanceTimersByTime(250);
    await battle.host.whenIdle();
    expect(outcomes).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toEqual(expect.any(String));
    expect(await battle.store.listPendingPublications(CREW_MATCH)).toEqual([]);
    await battle.host.closeMatch();
    expect(outcomes).toEqual([CREW_MATCH]);
  });

  it('does not repeat a confirmed result on close after recovery', async () => {
    await finish();
    expect((await result())?.publishedAt).toEqual(expect.any(String));
    await battle.restart();
    await battle.host.closeMatch();
    expect(outcomes).toEqual([CREW_MATCH]);
  });

  it.each(['closeMatch', 'markCombatOutcomePublished'] as const)(
    'finishes a saved order when %s is temporarily unavailable',
    async (method) => {
      const socket = battle.sockets.get('host')!;
      const sent = () =>
        socket.frames.filter((frame) => frame.kind === 'Event');
      const before = sent().length;
      const attempt = jest
        .spyOn(battle.store, method)
        .mockRejectedValueOnce(new Error('busy'));
      await expect(finish()).rejects.toThrow('busy');
      expect(await battle.ended()).toBe(true);
      const first = sent();
      expect(first.length).toBeGreaterThan(before);
      const committed = await saved();
      expect((await result())?.publishedAt).toBeNull();
      expect(outcomes).toEqual(method === 'closeMatch' ? [] : [CREW_MATCH]);
      jest.advanceTimersByTime(250);
      await battle.host.whenIdle();
      expect(attempt).toHaveBeenCalledTimes(2);
      expect(await saved()).toEqual(committed);
      expect(sent()).toEqual(first);
      expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe(
        'completed',
      );
      expect(outcomes).toEqual([CREW_MATCH]);
      expect((await result())?.publishedAt).toEqual(expect.any(String));
      await battle.host.closeMatch();
      expect(outcomes).toEqual([CREW_MATCH]);
    },
  );

  it('keeps an unclaimed result for a new host', async () => {
    stop();
    expect(refusals(await finish())).toEqual([]);
    expect((await result())?.publishedAt).toBeNull();
    await battle.restart();
    expect((await result())?.publishedAt).toBeNull();
    stop = subscribeToCombatOutcome(({ matchId }) => {
      outcomes.push(matchId);
    });
    await battle.host.closeMatch();
    expect(outcomes).toEqual([]);
    await battle.restart();
    expect(outcomes).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toEqual(expect.any(String));
    await battle.host.closeMatch();
    expect(outcomes).toEqual([CREW_MATCH]);
  });
});

const forfeit = (intentId: string) =>
  battle.order('host', { kind: 'ForfeitMatch' }, { intentId });
const retryIsDue = async () => {
  jest.advanceTimersByTime(10_000);
  await battle.host.whenIdle();
};

describe.each([
  ['with a journal', true],
  ['without a journal', false],
])('a battle %s', (_name, journal) => {
  beforeEach(() => open(journal));

  it.each(['host', 'guest'])(
    'refuses a forfeit under the id of an order of the %s and plays on',
    async (player) => {
      const unitId = `unit-${player}`;
      await battle.untilActive(unitId);
      const pass = { kind: 'Pass', unitId } as const;
      expect(
        refusals(await battle.order(player, pass, { intentId: 'used' })),
      ).toEqual([]);
      await battle.drop('ally');
      await battle.awayTimeCounts();
      expect(battle.host.isPausedForReconnect()).toBe(true);
      const awaited = battle.host.getAwaitedSlotsForTests();
      const events = await saved();

      expect(refusals(await forfeit('used'))).toEqual([
        'INVALID_INTENT: That order is not possible now.',
      ]);

      expect(battle.host.isClosed()).toBe(false);
      expect((await battle.store.getMatchMeta(CREW_MATCH)).status).toBe(
        'active',
      );
      expect(await saved()).toEqual(events);
      expect(battle.host.isPausedForReconnect()).toBe(true);
      expect(battle.host.getAwaitedSlotsForTests()).toEqual(awaited);
      // The reconnect time still runs: when it is over, somebody takes over.
      await battle.graceExpires();
      expect(battle.commander('unit-ally')).not.toBe('ally');
      expect(refusals(await forfeit('unused'))).toEqual([]);
      expect(outcomes).toEqual([CREW_MATCH]);
    },
  );

  it('answers an exact repeat of a forfeit with its receipt', async () => {
    const answers = jest.fn();
    Reflect.get(battle.host, 'intentConnections').set('host-connection', {
      readyState: 1,
      send: (data: string) => answers(JSON.parse(data)),
      close: () => undefined,
    });
    expect(refusals(await forfeit('end'))).toEqual([]);
    const receipt = expect.objectContaining({
      kind: 'IntentAck',
      intentId: 'end',
    });
    expect(answers.mock.calls).toEqual([[receipt]]);
    const events = await saved();

    expect(refusals(await forfeit('end'))).toEqual([]);

    expect(answers.mock.calls).toEqual([[receipt], [receipt]]);
    expect(await saved()).toEqual(events);
    expect(outcomes).toEqual([CREW_MATCH]);
    // Nobody but the host learns whether an order with that id exists.
    expect(
      refusals(
        await battle.order(
          'guest',
          { kind: 'ForfeitMatch' },
          { intentId: 'end' },
        ),
      ),
    ).toEqual(['AUTH_REJECTED: Intent is not authorized.']);
  });

  it('takes a forfeit from a page that lags behind the battle', async () => {
    const answer = await battle.host.handleIntent(
      {
        kind: 'Intent',
        matchId: CREW_MATCH,
        ts: new Date().toISOString(),
        playerId: 'host',
        intentId: 'end',
        expectedHead: { streamGeneration: 'an-older-view', deliveryCursor: 0 },
        intent: { kind: 'ForfeitMatch' },
      },
      'host-connection',
      'host',
    );
    expect(refusals(answer)).toEqual([]);
    expect(await battle.ended()).toBe(true);
  });

  it('offers a result again to the campaign that failed, and to no other', async () => {
    let busy = 2;
    const second: string[] = [];
    subscribeToCombatOutcome(({ matchId }) => {
      if ((busy -= 1) >= 0) throw new Error('campaign busy');
      second.push(matchId);
    });
    await battle.drop('ally');
    await battle.awayTimeCounts();

    expect(refusals(await forfeit('end'))).toEqual([]);

    // The order stands: what the campaign does is no matter of its sender.
    expect(battle.host.isPausedForReconnect()).toBe(false);
    expect(outcomes).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toBeNull();
    await retryIsDue();
    expect(busy).toBe(0);
    expect((await result())?.publishedAt).toBeNull();
    await retryIsDue();
    expect(second).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toEqual(expect.any(String));
    await retryIsDue();
    await battle.host.closeMatch();
    expect(outcomes).toEqual([CREW_MATCH]);
    expect(second).toEqual([CREW_MATCH]);
  });

  it('offers a result again after a restart that met a failing campaign', async () => {
    stop();
    await forfeit('end');
    let busy = true;
    stop = subscribeToCombatOutcome(({ matchId }) => {
      if (busy) throw new Error('campaign busy');
      outcomes.push(matchId);
    });
    await battle.restart();
    expect((await result())?.publishedAt).toBeNull();
    busy = false;
    await retryIsDue();
    expect(outcomes).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toEqual(expect.any(String));
  });

  it('offers the result of an ended battle once with every server start', async () => {
    stop();
    await forfeit('end');
    await battle.host.closeMatch();
    let busy = true;
    stop = subscribeToCombatOutcome(({ matchId }) => {
      if (busy) throw new Error('campaign busy');
      outcomes.push(matchId);
    });
    // No host opens for it, so nothing asks again before the next start.
    expect((await recoverActiveMatches(battle.store)).hosts.size).toBe(0);
    busy = false;
    await retryIsDue();
    expect(outcomes).toEqual([]);
    expect((await result())?.publishedAt).toBeNull();
    await recoverActiveMatches(battle.store);
    expect(outcomes).toEqual([CREW_MATCH]);
    expect((await result())?.publishedAt).toEqual(expect.any(String));
  });

  it('does not ask again while no campaign listens', async () => {
    stop();
    expect(refusals(await forfeit('end'))).toEqual([]);
    const read = jest.spyOn(battle.store, 'getCombatOutcomeOutbox');
    for (let i = 0; i < 3; i += 1) await retryIsDue();
    expect(read).not.toHaveBeenCalled();
    expect((await result())?.publishedAt).toBeNull();
  });
});
