/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { act, renderHook } from '@testing-library/react';

import { GameEventType } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import {
  formatElapsedTime,
  formatRemainingTime,
  formatSpeed,
  getNextSpeed,
  getPrevSpeed,
  PLAYBACK_SPEEDS,
  useSharedReplayPlayer,
} from '../useSharedReplayPlayer';
import {
  makeEvent,
  makeStandardGameCreatedEvent,
} from './useHexMapStateFromEvents.test-helpers';

const events = [
  makeStandardGameCreatedEvent(),
  ...[4, 87, 90].map((sequence, index) =>
    makeEvent({
      sequence,
      turn: index + 1,
      type: GameEventType.TurnStarted,
      payload: {},
    }),
  ),
];
const gameId = events[0].gameId;

it('keeps an empty recording at its starting boundary through every navigation action', () => {
  const { result } = renderHook(() =>
    useSharedReplayPlayer({ gameId, events: [] }),
  );
  for (const navigate of [
    () => result.current.play(),
    () => result.current.stepForward(),
    () => result.current.stepBackward(),
    () => result.current.jumpToIndex(150),
    () => result.current.seek(1),
  ]) {
    act(navigate);
    expect(result.current).toMatchObject({
      currentIndex: 0,
      progress: 0,
      currentEvent: null,
      isAtStart: true,
      isAtEnd: true,
      markers: [],
    });
  }
});

it('selects the same event by id, turn, sequence, index, marker and step', () => {
  const { result } = renderHook(() =>
    useSharedReplayPlayer({ gameId, events }),
  );
  expect(result.current.playbackState).toBe('stopped');
  expect(result.current.currentIndex).toBe(0);
  expect(result.current.markers).toHaveLength(events.length);
  for (const navigate of [
    () => result.current.jumpToEvent(events[2].id),
    () => result.current.jumpToTurn(2),
    () => result.current.jumpToSequence(89),
    () => result.current.jumpToIndex(2),
    () => result.current.seek(result.current.markers[2].position),
    () => {
      result.current.stepForward();
      result.current.stepForward();
    },
  ]) {
    act(navigate);
    expect(result.current.currentIndex).toBe(2);
    expect(result.current.currentEvent).toBe(events[2]);
    expect(result.current.currentSequence).toBe(87);
    expect(result.current.currentState).toEqual(
      deriveState(gameId, events.slice(0, 3)),
    );
    act(() => result.current.stepBackward());
    expect(result.current.currentIndex).toBe(1);
    act(() => result.current.stop());
    expect(result.current.currentIndex).toBe(0);
  }
  act(() => result.current.seek(5));
  act(() => result.current.stepForward());
  expect(result.current.isAtEnd).toBe(true);
  act(() => result.current.seek(-1));
  act(() => result.current.stepBackward());
  expect(result.current.isAtStart).toBe(true);
});

it('advances at the selected speed, pauses, completes once and restarts at the first event', () => {
  jest.useFakeTimers();
  try {
    const onComplete = jest.fn();
    const onEventReached = jest.fn();
    const { result, unmount } = renderHook(() =>
      useSharedReplayPlayer({
        gameId,
        events,
        autoPlay: true,
        onComplete,
        onEventReached,
      }),
    );
    expect(result.current.playbackState).toBe('playing');
    act(() => result.current.setSpeed(2));
    act(() => jest.advanceTimersByTime(499));
    expect(result.current.currentIndex).toBe(0);
    act(() => jest.advanceTimersByTime(1));
    expect(result.current.currentIndex).toBe(1);
    act(() => result.current.pause());
    act(() => jest.advanceTimersByTime(1500));
    expect(result.current.currentIndex).toBe(1);
    act(() => result.current.toggle());
    for (let tick = 0; tick < 3; tick++)
      act(() => jest.advanceTimersByTime(500));
    expect(result.current.isAtEnd).toBe(true);
    expect(result.current.playbackState).toBe('stopped');
    expect(onEventReached.mock.calls.map(([event]) => event)).toEqual(
      events.slice(1),
    );
    act(() => jest.advanceTimersByTime(2500));
    expect(onComplete).toHaveBeenCalledTimes(1);
    act(() => result.current.play());
    expect(result.current.currentIndex).toBe(0);
    unmount();
    act(() => jest.advanceTimersByTime(3000));
    expect(onEventReached).toHaveBeenCalledTimes(3);
  } finally {
    jest.useRealTimers();
  }
});

it('cycles and labels playback speeds and measures elapsed and remaining intervals', () => {
  expect(PLAYBACK_SPEEDS).toEqual([0.25, 0.5, 1, 2, 4, 8]);
  for (const speed of PLAYBACK_SPEEDS) {
    expect(getPrevSpeed(getNextSpeed(speed))).toBe(speed);
    expect(formatSpeed(speed)).toBe(`${speed}x`);
  }
  expect(getNextSpeed(8)).toBe(0.25);
  expect(getPrevSpeed(1)).toBe(0.5);
  expect(formatRemainingTime(0, 61, 1000, 1)).toBe('1:00');
  expect(formatRemainingTime(10, 61, 1000, 2)).toBe('0:25');
  expect(formatElapsedTime(10, 1000, 2)).toBe('0:05');
  expect(formatRemainingTime(60, 61, 1000, 1)).toBe('0:00');
});
