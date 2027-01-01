/**
 * If a guest mirror is ever asked to roll, the player is told (C-1c PR 0).
 *
 * The mirror roller throws `MirrorSessionRolledDiceError`. Uncaught, that
 * is a click that does nothing: the board stays where it is and nothing
 * says why. The store catches the named error at the one place every
 * phase-advancing action passes through and shows a specific message.
 * Any other error is not swallowed.
 */

jest.mock('@/stores/battleFeedback', () => ({
  reportBattleFeedback: jest.fn(),
}));

import {
  advanceHostToEndWithQueuedPsr,
  makePsrFixtureHost,
  runHostThroughFirstTurn,
} from '@/engine/__tests__/InteractiveSession.psrEndFixture.test-helpers';
import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  createMirrorDiceRoller,
  MIRROR_SESSION_ROLLED_DICE_MESSAGE,
} from '@/lib/p2p/mirrorDiceRoller';
import { reportBattleFeedback } from '@/stores/battleFeedback';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase } from '@/types/gameplay';

function adoptGuestAtEndWithQueuedPsr(): InteractiveSession {
  const host = makePsrFixtureHost();
  advanceHostToEndWithQueuedPsr(host);
  const guest = InteractiveSession.fromSession(
    host.getSession(),
    createMirrorDiceRoller(),
  );
  useGameplayStore.getState().setInteractiveSession(guest);
  useGameplayStore.getState().setSession(guest.getSession());
  return guest;
}

describe('guest mirror asked to roll', () => {
  beforeEach(() => {
    (reportBattleFeedback as jest.Mock).mockClear();
  });
  afterEach(() => {
    useAnimationQueue.getState().reset();
    useGameplayStore.getState().reset();
  });

  it.each([
    ['Next Turn', () => useGameplayStore.getState().handleAction('next-turn')],
    [
      'the advance control',
      () => useGameplayStore.getState().advanceInteractivePhase(),
    ],
    ['Skip', () => useGameplayStore.getState().skipPhase()],
  ])('%s shows a specific message and leaves the board untouched', (_, act) => {
    const guest = adoptGuestAtEndWithQueuedPsr();
    const eventsBefore = guest.getSession().events.length;

    expect(act).not.toThrow();

    expect(reportBattleFeedback).toHaveBeenCalledTimes(1);
    const shown = (reportBattleFeedback as jest.Mock).mock.calls[0][0] as {
      message: string;
      variant: string;
    };
    expect(shown.variant).toBe('error');
    expect(shown.message).toMatch(/host/i);
    expect(shown.message).toMatch(/dice|roll/i);
    expect(guest.getSession().events).toHaveLength(eventsBefore);
    expect(guest.getSession().currentState.phase).toBe(GamePhase.End);
    expect(
      guest
        .getSession()
        .events.filter((e) => e.type === GameEventType.PSRResolved),
    ).toHaveLength(0);
  });

  it('does not swallow an unrelated error', () => {
    const guest = adoptGuestAtEndWithQueuedPsr();
    jest.spyOn(guest, 'advancePhase').mockImplementation(() => {
      throw new Error('something else broke');
    });

    expect(() => useGameplayStore.getState().advanceInteractivePhase()).toThrow(
      'something else broke',
    );
    expect(reportBattleFeedback).not.toHaveBeenCalled();
  });

  describe('after a wait for animations', () => {
    const playShot = () =>
      useAnimationQueue
        .getState()
        .enqueue({ id: 'shot', mapId: 'map', kind: 'effect' });
    const endShot = () => useAnimationQueue.getState().complete('shot');

    it.each(['advanceInteractivePhase', 'skipPhase'] as const)(
      '%s says so once, changes nothing and can be pressed again',
      (press) => {
        const guest = adoptGuestAtEndWithQueuedPsr();
        const before = guest.getSession();
        const shown = useGameplayStore.getState();
        for (const messages of [1, 2]) {
          playShot();
          useGameplayStore.getState()[press]();
          useGameplayStore.getState()[press]();
          expect(reportBattleFeedback).toHaveBeenCalledTimes(messages - 1);
          expect(endShot).not.toThrow();
          expect(reportBattleFeedback).toHaveBeenCalledTimes(messages);
          expect(reportBattleFeedback).toHaveBeenLastCalledWith(
            expect.objectContaining({
              message: MIRROR_SESSION_ROLLED_DICE_MESSAGE,
              variant: 'error',
            }),
          );
        }
        expect(guest.getSession()).toBe(before);
        expect(useGameplayStore.getState()).toBe(shown);
      },
    );

    it('says nothing for a battle that has left the board', () => {
      adoptGuestAtEndWithQueuedPsr();
      playShot();
      useGameplayStore.getState().advanceInteractivePhase();
      useGameplayStore.getState().reset();
      expect(endShot).not.toThrow();
      expect(reportBattleFeedback).not.toHaveBeenCalled();
    });

    it('takes the turn the host resolved while the guest waited', () => {
      const guest = adoptGuestAtEndWithQueuedPsr();
      playShot();
      useGameplayStore.getState().advanceInteractivePhase();
      const resolved = InteractiveSession.fromSession(
        runHostThroughFirstTurn(),
        createMirrorDiceRoller(),
      );
      useGameplayStore.getState().setInteractiveSession(resolved);
      endShot();
      expect(useGameplayStore.getState().session).toBe(resolved.getSession());
      expect(guest.getSession().currentState.phase).toBe(GamePhase.End);
      expect(reportBattleFeedback).not.toHaveBeenCalled();
    });

    it('does not swallow an unrelated error, and is ready again', () => {
      const guest = adoptGuestAtEndWithQueuedPsr();
      const advance = jest
        .spyOn(guest, 'advancePhase')
        .mockImplementationOnce(() => {
          throw new Error('something else broke');
        })
        .mockImplementation(() => undefined);
      playShot();
      useGameplayStore.getState().advanceInteractivePhase();
      expect(endShot).toThrow('something else broke');
      expect(reportBattleFeedback).not.toHaveBeenCalled();

      playShot();
      useGameplayStore.getState().advanceInteractivePhase();
      endShot();
      expect(advance).toHaveBeenCalledTimes(2);
    });
  });
});
