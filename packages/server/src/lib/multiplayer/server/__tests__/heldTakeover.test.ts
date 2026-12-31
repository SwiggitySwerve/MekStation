/**
 * In a hosted match the players who are here agree on who plays for somebody
 * away. If the server saves that handover but cannot send it yet, their answers
 * stand: nobody is told that it failed, and they are settled once it is out.
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IIntent, IServerMessage } from '@/types/multiplayer/Protocol';

import {
  _setApplyCommittedForTests,
  _setCombatJournalAuthorityModeForTests,
  foldCommittedEvents,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { logger } from '@/utils/logger';

import {
  CREW_MATCH,
  CrewBattle,
  crewSocket,
  fakeTimeouts,
  refusals,
} from './coopUnitControl.test-helpers';
import { retried } from './savedOrderRetry.test-helpers';

let battle: CrewBattle;

beforeEach(() => {
  for (const level of ['warn', 'error'] as const)
    jest.spyOn(logger, level).mockImplementation(() => undefined);
});

afterEach(async () => {
  _setApplyCommittedForTests(null);
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

async function open(authority = true, away = ['ally']): Promise<void> {
  battle = await CrewBattle.open({ teams: true, authority });
  if (!authority) {
    // Begun without a journal, then served by a process that keeps one.
    _setCombatJournalAuthorityModeForTests('enabled');
    await battle.restart();
    for (const player of ['host', 'guest', 'ally', 'rival'])
      await battle.join(player);
  }
  fakeTimeouts();
  for (const player of away) await battle.away(player);
}

const outage = () =>
  jest.spyOn(battle.store, 'isCapabilityDbAvailable').mockReturnValue(false);
const held = () =>
  Reflect.get(battle.host, 'pendingJournalCommandId') as string | undefined;
const answer = async (by: string, intent: IIntent['intent']) =>
  refusals(await battle.order(by, intent));
const toComputer = (slotId: string) =>
  ({ kind: 'MarkSeatAi', slotId }) as const;
const storedVotes = async () =>
  (await battle.store.getMatchMeta(CREW_MATCH)).away?.votes ?? [];
const lastOf = <K extends IServerMessage['kind']>(player: string, kind: K) =>
  battle.sockets
    .get(player)!
    .frames.filter(
      (frame): frame is Extract<IServerMessage, { kind: K }> =>
        frame.kind === kind,
    )
    .at(-1);

/** The players on the field who were sent the handover, and how often. */
const told = (eventId: string) =>
  ['host', 'guest', 'rival'].map(
    (player) =>
      battle.sockets
        .get(player)!
        .frames.filter(
          (frame) =>
            frame.kind === 'Event' &&
            (frame.event as { readonly id: string }).id === eventId,
        ).length,
  );

async function expectSettled(commander: string): Promise<void> {
  const [change, ...more] = await battle.controlEvents();
  expect(more).toEqual([]);
  expect(battle.commander('unit-ally')).toBe(commander);
  expect(told(change.id)).toEqual([1, 1, 1]);
  expect(await storedVotes()).toEqual([]);
  expect(lastOf('guest', 'LobbyUpdated')?.away).toBeUndefined();
  expect(battle.host.isPausedForReconnect()).toBe(false);
}

it.each([
  ['the computer', true, toComputer('alpha-2'), 'computer'],
  ['a teammate', true, { kind: 'TakeOver', slotId: 'alpha-2' }, 'host'],
  [
    'the computer, begun without a journal',
    false,
    toComputer('alpha-2'),
    'computer',
  ],
] as const)(
  'confirms the answer and settles it later for %s',
  async (_name, authority, intent, commander) => {
    await open(authority);
    const sender = crewSocket();
    await battle.host.admitSocket(sender, 'host', 'host-connection');
    const offline = outage();
    expect(await answer('host', intent)).toEqual([]);
    expect(sender.kinds()).toContain('IntentAck');
    expect(sender.kinds()).not.toContain('Error');

    // Saved, but not in effect: the seat is still awaited, the answer open.
    const [change] = await battle.controlEvents();
    expect(held()).toBeDefined();
    expect(battle.commander('unit-ally')).toBe('ally');
    expect(battle.host.isPausedForReconnect()).toBe(true);
    expect(lastOf('guest', 'LobbyUpdated')?.away?.votes).toEqual([
      { slotId: 'alpha-2', by: 'host', standIn: commander },
    ]);
    for (const { frames } of [sender, ...Array.from(battle.sockets.values())]) {
      expect(JSON.stringify(frames)).not.toContain(change.id);
      expect(JSON.stringify(frames)).not.toContain(held());
    }

    offline.mockRestore();
    await retried(battle);
    await expectSettled(commander);
  },
);

it('settles it when an order sends the handover before the server tries', async () => {
  await open();
  const offline = outage();
  await answer('host', toComputer('alpha-2'));
  offline.mockRestore();
  await battle.nextPhase('host');
  await expectSettled('computer');
});

it('takes the same answer again while the handover is held', async () => {
  await open();
  const offline = outage();
  expect(await answer('host', toComputer('alpha-2'))).toEqual([]);
  expect(await answer('host', toComputer('alpha-2'))).toEqual([]);
  offline.mockRestore();
  await battle.host.whenIdle();
  jest.advanceTimersByTime(10_000);
  await battle.host.whenIdle();
  await expectSettled('computer');
});

it('settles it once another order that was held is out', async () => {
  await open();
  const offline = outage();
  await expect(battle.host.recordDeviceChange('guest')).rejects.toThrow();
  expect(held()).toBeDefined();
  expect(await answer('host', toComputer('alpha-2'))).toEqual([]);
  expect(await battle.controlEvents()).toEqual([]);
  offline.mockRestore();
  await retried(battle);
  await expectSettled('computer');
});

it('counts the answers again when they could not be cleared', async () => {
  await open();
  const offline = outage();
  await answer('host', toComputer('alpha-2'));
  const write = battle.store.updateMatchMetaIf.bind(battle.store);
  let failed = 0;
  jest
    .spyOn(battle.store, 'updateMatchMetaIf')
    .mockImplementation(async (matchId, expected, patch) => {
      if ('away' in patch && failed++ === 0)
        throw new Error('the disk is full');
      return write(matchId, expected, patch);
    });
  offline.mockRestore();
  await retried(battle);
  expect(failed).toBeGreaterThan(0);
  await battle.nextPhase('host');
  await expectSettled('computer');
});

it('confirms the answer when the handover is in effect but not yet sent', async () => {
  await open();
  jest
    .spyOn(battle.store, 'markPublicationsPublished')
    .mockRejectedValueOnce(new Error('the disk is full'));
  expect(await answer('host', toComputer('alpha-2'))).toEqual([]);
  expect(battle.commander('unit-ally')).toBe('computer');
  await retried(battle);
  await expectSettled('computer');
});

it('settles the next seat when the handover before it is still to be sent', async () => {
  await open(true, ['guest', 'rival']);
  await answer('host', toComputer('bravo-1'));
  await answer('host', toComputer('bravo-2'));
  const mark = jest
    .spyOn(battle.store, 'markPublicationsPublished')
    .mockRejectedValue(new Error('the disk is full'));
  expect(await answer('ally', toComputer('bravo-1'))).toEqual([]);
  expect(await answer('ally', toComputer('bravo-2'))).toEqual([]);
  expect(battle.commander('unit-guest')).toBe('computer');
  expect(battle.commander('unit-rival')).not.toBe('computer');
  mark.mockRestore();
  jest.advanceTimersByTime(10_000);
  await battle.host.whenIdle();
  expect(battle.commander('unit-rival')).toBe('computer');
  expect(await battle.controlEvents()).toHaveLength(2);
  expect(await storedVotes()).toEqual([]);
  expect(battle.host.isPausedForReconnect()).toBe(false);
});

it('still reports a handover that was not saved', async () => {
  await open();
  const append = jest
    .spyOn(battle.store, 'appendCommandBatch')
    .mockRejectedValue(new Error('the disk is full'));
  expect(await answer('host', toComputer('alpha-2'))).toEqual([
    'STORE_FAILURE: Unable to save the command.',
  ]);
  append.mockRestore();
  expect(held()).toBeUndefined();
  expect(await battle.controlEvents()).toEqual([]);
  expect(await storedVotes()).toHaveLength(1);
});

it('settles it also when the state had come out different', async () => {
  await open();
  _setApplyCommittedForTests((session, events, deps) => {
    const state = foldCommittedEvents(session, events, deps).getSession();
    const wrong = {
      ...state,
      currentState: { ...state.currentState, turn: 99 },
    };
    return { getSession: () => wrong } as unknown as InteractiveSession;
  });
  expect(await answer('host', toComputer('alpha-2'))).toEqual([]);
  _setApplyCommittedForTests(null);
  expect(held()).toBeDefined();
  await retried(battle);
  await expectSettled('computer');
});

it('keeps an answer about another seat', async () => {
  await open(true, ['guest', 'rival']);
  await answer('host', toComputer('bravo-2'));
  await answer('host', toComputer('bravo-1'));
  const offline = outage();
  expect(await answer('ally', toComputer('bravo-1'))).toEqual([]);
  offline.mockRestore();
  await retried(battle);
  expect(battle.commander('unit-guest')).toBe('computer');
  expect(await storedVotes()).toEqual([
    { slotId: 'bravo-2', by: 'host', standIn: 'computer' },
  ]);
  expect(lastOf('host', 'MatchPaused')?.pendingSlots).toEqual(['bravo-2']);
  expect(battle.host.isPausedForReconnect()).toBe(true);
});

it('gives the units back when the player returned meanwhile', async () => {
  await open();
  const offline = outage();
  await answer('host', toComputer('alpha-2'));
  await battle.join('ally');
  offline.mockRestore();
  await battle.host.whenIdle();
  jest.advanceTimersByTime(10_000);
  await battle.host.whenIdle();
  expect(await storedVotes()).toEqual([]);
  await battle.nextPhase('host');
  await battle.nextPhase('host');
  expect(battle.commander('unit-ally')).toBe('ally');
  expect(await battle.controlEvents()).toHaveLength(2);
});

it('settles it after a restart', async () => {
  await open();
  const offline = outage();
  await answer('host', toComputer('alpha-2'));
  offline.mockRestore();
  await battle.restart();
  for (const player of ['host', 'guest', 'rival']) await battle.join(player);
  await battle.awayTimeCounts();
  expect(battle.commander('unit-ally')).toBe('computer');
  expect(await battle.controlEvents()).toHaveLength(1);
  expect(await storedVotes()).toEqual([]);
});
