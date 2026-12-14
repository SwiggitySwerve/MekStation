/**
 * The replay player can start from a state the server already folded from
 * the seeded, verified opening, then fold the visible events after it with
 * the shared applyEvent. Without that state, replay is unchanged: a seedless
 * opening still cannot be folded.
 * @spec openspec/specs/replay-library/spec.md
 */
import { act, renderHook } from '@testing-library/react';

import type { IGameEvent, IGameState } from '@/types/gameplay';

import { open } from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { playCampaignBattle } from '@/lib/campaign/battle/campaignAutomation';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { deriveState } from '@/utils/gameplay/gameState';

import { useSharedReplayPlayer } from '../useSharedReplayPlayer';
import {
  advanceReplayIndex,
  deriveReplayState,
} from '../useSharedReplayPlayer.helpers';

const battle = playCampaignBattle(open());
const redacted = soloPlayerView(battle).session;
const gameId = redacted.id;
/** What the server supplies: the seeded opening folded before redaction. */
const openingState = deriveState(gameId, [battle.session.events[0]]);
/** Independent expectation: the full fold with the seeded opening. */
const expectedAt = (index: number): IGameState =>
  deriveState(gameId, [
    battle.session.events[0],
    ...redacted.events.slice(1, index + 1),
  ]);

describe('replay from a verified opening state', () => {
  it('uses a real redacted battle whose seedless opening cannot fold', () => {
    expect(redacted.events.length).toBeGreaterThan(10);
    expect(() => deriveReplayState(gameId, redacted.events, 0)).toThrow();
    expect(() =>
      deriveReplayState(gameId, redacted.events, redacted.events.length - 1),
    ).toThrow();
  });

  it('matches the seeded fold at every prefix of the redacted battle', () => {
    for (let index = 0; index < redacted.events.length; index += 1) {
      expect(
        deriveReplayState(gameId, redacted.events, index, openingState),
      ).toEqual(expectedAt(index));
    }
    expect(
      deriveReplayState(
        gameId,
        redacted.events,
        redacted.events.length - 1,
        openingState,
      ),
    ).toEqual(redacted.currentState);
  });

  it('shows the supplied state itself at the opening', () => {
    expect(deriveReplayState(gameId, redacted.events, 0, openingState)).toBe(
      openingState,
    );
  });

  it('reports the projected state to onEventReached while playing', () => {
    const reached: [IGameEvent, IGameState][] = [];
    const next = advanceReplayIndex(4, {
      events: redacted.events,
      gameId,
      verifiedOpeningState: openingState,
      onCompleteRef: { current: undefined },
      onEventReachedRef: {
        current: (event, state) => reached.push([event, state]),
      },
      setPlaybackState: jest.fn(),
    });
    expect(next).toBe(5);
    expect(reached).toHaveLength(1);
    expect(reached[0][0]).toBe(redacted.events[5]);
    expect(reached[0][1]).toEqual(expectedAt(5));
  });

  it('drives the hook cursor through the projected states', () => {
    const { result } = renderHook(() =>
      useSharedReplayPlayer({
        gameId,
        events: redacted.events,
        verifiedOpeningState: openingState,
      }),
    );
    expect(result.current.currentState).toBe(openingState);
    act(() => result.current.stepForward());
    expect(result.current.currentIndex).toBe(1);
    expect(result.current.currentState).toEqual(expectedAt(1));
    act(() => result.current.jumpToIndex(redacted.events.length - 1));
    expect(result.current.isAtEnd).toBe(true);
    expect(result.current.currentState).toEqual(redacted.currentState);
  });

  it('keeps the ordinary fold when no opening state is supplied', () => {
    const seeded = [battle.session.events[0], ...redacted.events.slice(1)];
    const { result } = renderHook(() =>
      useSharedReplayPlayer({ gameId, events: seeded }),
    );
    act(() => result.current.jumpToIndex(7));
    expect(result.current.currentState).toEqual(
      deriveState(gameId, seeded.slice(0, 8)),
    );
  });
});
