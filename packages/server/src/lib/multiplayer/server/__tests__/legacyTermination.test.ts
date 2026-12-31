/** A battle started before the journal still has a transactional event store. */
import { subscribeToCombatOutcome } from '@/engine/combatOutcomeBus';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';

let battle: CrewBattle;
let outcomes: string[];
let stop: () => void;

beforeEach(async () => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
  battle = await CrewBattle.openWithoutJournal(false);
  fakeTimeouts();
  outcomes = [];
  stop = subscribeToCombatOutcome(({ matchId }) => {
    outcomes.push(matchId);
  });
});

afterEach(async () => {
  stop();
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
