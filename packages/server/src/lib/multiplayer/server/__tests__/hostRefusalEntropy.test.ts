import type { IIntent } from '@/types/multiplayer/Protocol';

import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import * as engine from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IGameEvent } from '@/types/gameplay';
import { logger } from '@/utils/logger';

import { ServerMatchHostCapture } from '../ServerMatchHostCapture';
import {
  AT,
  SEED,
  appendUnreadable,
  refusalHost,
} from './hostRefusal.test-helpers';

jest.mock('@/lib/multiplayer/server/ServerMatchHostEngineDispatch', () => {
  const actual = jest.requireActual<
    typeof import('@/lib/multiplayer/server/ServerMatchHostEngineDispatch')
  >('@/lib/multiplayer/server/ServerMatchHostEngineDispatch');
  return { ...actual, dispatchToEngine: jest.fn(actual.dispatchToEngine) };
});

function command(matchId: string, intentId: string): IIntent {
  return {
    kind: 'Intent',
    matchId,
    playerId: 'p1',
    intentId,
    ts: AT,
    intent: { kind: 'AdvancePhase' },
  };
}

function rolls(events: readonly IGameEvent[]): number[] {
  return events.flatMap((event) => {
    const payload = event.payload as { rolls?: number[] };
    return payload.rolls ?? [];
  });
}

afterEach(() => {
  jest.restoreAllMocks();
  _setCombatJournalAuthorityModeForTests(null);
});

it.each(['off', 'enabled'] as const)(
  'a refused dice-consuming command cannot change the next accepted rolls (%s)',
  async (mode) => {
    _setCombatJournalAuthorityModeForTests('off');
    jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const control = await refusalHost(`clean-${mode}`, mode === 'enabled');
    const subject = await refusalHost(`refused-${mode}`, mode === 'enabled');
    const { dispatchToEngine: dispatch } = jest.requireActual<typeof engine>(
      '@/lib/multiplayer/server/ServerMatchHostEngineDispatch',
    );
    try {
      const initialRandom = subject.random.snapshot();
      const initial = subject.host.getSessionForTests();
      jest
        .spyOn(engine, 'dispatchToEngine')
        .mockImplementationOnce((session, intent) => {
          dispatch(session, intent); // Real initiative consumes the authoritative d6 stream.
          subject.random.next(); // Exercise the independent live AI stream too.
          appendUnreadable(session, 'unreadable-after-dice');
        });
      const refused = await subject.host.handleIntent(
        command(`refused-${mode}`, 'refused'),
      );
      expect(refused).toEqual([
        expect.objectContaining({ kind: 'Error', code: 'INTERNAL_ERROR' }),
      ]);
      expect(subject.host.getSessionForTests()).toBe(initial);
      // Enabled mode decides on a scratch, and never consumes this live AI stream.
      if (mode !== 'enabled')
        expect(subject.random.snapshot()).toBe(initialRandom);
      const accepted = await subject.host.handleIntent(
        command(`refused-${mode}`, 'accepted'),
      );
      const clean = await control.host.handleIntent(
        command(`clean-${mode}`, 'accepted'),
      );
      expect(accepted.filter((message) => message.kind === 'Error')).toEqual(
        [],
      );
      expect(clean.filter((message) => message.kind === 'Error')).toEqual([]);
      const actualRolls = rolls(
        await subject.store.getEvents(`refused-${mode}`),
      );
      expect(actualRolls.length).toBeGreaterThan(0);
      expect(actualRolls).toEqual(
        rolls(await control.store.getEvents(`clean-${mode}`)),
      );
    } finally {
      await subject.host.closeMatch();
      await control.host.closeMatch();
    }
  },
);

it('returns refused entropy once, including a partially reused queue and a drained capture', () => {
  const capture = new ServerMatchHostCapture(
    new SeededDiceRoller(new SeededRandom(SEED)),
  );
  const clean = new SeededDiceRoller(new SeededRandom(SEED));
  const firstRefusal = capture.installFresh();
  const refused = [capture.d6(), capture.d6(), capture.d6()];
  // Stamping drains RollCapture; rollback must retain its separate transaction.
  capture.stampRollsOnNewEvents([{ id: 'stamp', payload: {} } as IGameEvent]);
  firstRefusal();
  firstRefusal();
  const secondRefusal = capture.installFresh();
  expect(capture.d6()).toBe(refused[0]);
  secondRefusal();
  capture.installFresh();
  expect(Array.from({ length: 12 }, () => capture.d6())).toEqual(
    Array.from({ length: 12 }, () => clean.d6()),
  );
});

it('reconstruction from committed seeded draws is independent of refused draws', () => {
  const capture = new ServerMatchHostCapture(
    new SeededDiceRoller(new SeededRandom(SEED)),
  );
  capture.installFresh();
  const committed = [capture.d6(), capture.d6()];
  const refuse = capture.installFresh();
  capture.d6();
  capture.d6();
  capture.d6();
  refuse();
  const reconstructed = new SeededDiceRoller(new SeededRandom(SEED));
  expect(committed.map(() => reconstructed.d6())).toEqual(committed);
  capture.installFresh();
  expect(Array.from({ length: 8 }, () => capture.d6())).toEqual(
    Array.from({ length: 8 }, () => reconstructed.d6()),
  );
});
