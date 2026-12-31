/**
 * ReplayTimeline scrubber input: a touch pointer drag and keyboard
 * navigation of the focused slider, driven through the real
 * `useSharedReplayPlayer` seek and the page's global replay shortcuts.
 *
 * The harness wires the timeline and `useReplayKeyboardShortcuts` the way
 * `src/pages/gameplay/games/[id]/replay.tsx` does, so assertions read the
 * player's actual event index rather than a raw progress fraction.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { useSharedReplayPlayer } from '@/hooks/replay';
import {
  makeStandardGameCreatedEvent,
  makeEvent,
} from '@/hooks/replay/__tests__/useHexMapStateFromEvents.test-helpers';
import { GameEventType, type IGameEvent } from '@/types/gameplay';

import { useReplayKeyboardShortcuts } from '../ReplayKeyboardHandler';
import { ReplayTimeline } from '../ReplayTimeline';

// jsdom has no PointerEvent, so `pointerType` would never reach listeners.
class TestPointerEvent extends MouseEvent {
  readonly pointerType: string;
  readonly isPrimary: boolean;
  readonly pointerId: number;
  constructor(type: string, init: PointerEventInit = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? '';
    this.isPrimary = init.isPrimary ?? false;
    this.pointerId = init.pointerId ?? 0;
  }
}
const originalPointerEvent = window.PointerEvent;
beforeAll(() => {
  window.PointerEvent = TestPointerEvent as unknown as typeof PointerEvent;
});
afterAll(() => {
  window.PointerEvent = originalPointerEvent;
});

// Eleven events: indices 0..10, sequences 1..11.
const EVENT_COUNT = 11;
const LAST_INDEX = EVENT_COUNT - 1;
const TRACK_LEFT = 50;
const TRACK_WIDTH = 200;

interface IShortcutSpies {
  readonly seek: jest.Mock;
  readonly stepForward: jest.Mock;
  readonly stepBackward: jest.Mock;
  readonly goToStart: jest.Mock;
  readonly goToEnd: jest.Mock;
}

function makeSpies(): IShortcutSpies {
  return {
    seek: jest.fn(),
    stepForward: jest.fn(),
    stepBackward: jest.fn(),
    goToStart: jest.fn(),
    goToEnd: jest.fn(),
  };
}

function totalMoves(spies: IShortcutSpies): number {
  return (
    spies.seek.mock.calls.length +
    spies.stepForward.mock.calls.length +
    spies.stepBackward.mock.calls.length +
    spies.goToStart.mock.calls.length +
    spies.goToEnd.mock.calls.length
  );
}

function clearSpies(spies: IShortcutSpies): void {
  for (const spy of Object.values(spies) as jest.Mock[]) spy.mockClear();
}

const events = [
  { ...makeStandardGameCreatedEvent(), sequence: 1 },
  ...Array.from({ length: EVENT_COUNT - 1 }, (_, index) =>
    makeEvent({
      sequence: index + 2,
      turn: index + 1,
      type: GameEventType.TurnStarted,
      payload: {},
    }),
  ),
];

function TimelineHarness({
  spies,
  recording,
}: {
  readonly spies: IShortcutSpies;
  readonly recording: readonly IGameEvent[];
}): React.ReactElement {
  const replay = useSharedReplayPlayer({
    gameId: 'test-game',
    events: recording,
    baseInterval: 1000,
  });

  useReplayKeyboardShortcuts({
    onPlay: replay.play,
    onPause: replay.pause,
    onStepForward: () => {
      spies.stepForward();
      replay.stepForward();
    },
    onStepBackward: () => {
      spies.stepBackward();
      replay.stepBackward();
    },
    onSpeedUp: () => undefined,
    onSpeedDown: () => undefined,
    onGoToStart: () => {
      spies.goToStart();
      replay.stop();
    },
    onGoToEnd: () => {
      spies.goToEnd();
      replay.jumpToIndex(replay.totalEvents - 1);
    },
    playbackState: replay.playbackState,
  });

  return (
    <>
      <ReplayTimeline
        progress={replay.progress}
        markers={replay.markers}
        onSeek={(progress) => {
          spies.seek(progress);
          replay.seek(progress);
        }}
        currentSequence={replay.currentSequence}
        events={recording}
      />
      <button type="button">Select replay speed</button>
      <output data-testid="harness-playback">{replay.playbackState}</output>
      <output data-testid="harness-index">{replay.currentIndex}</output>
      <output data-testid="harness-sequence">{replay.currentSequence}</output>
    </>
  );
}

function renderHarness(recording: readonly IGameEvent[] = events): {
  readonly spies: IShortcutSpies;
  readonly slider: HTMLElement;
} {
  const spies = makeSpies();
  render(<TimelineHarness spies={spies} recording={recording} />);
  const slider = screen.getByRole('slider', { name: 'Timeline Scrubber' });
  slider.getBoundingClientRect = () =>
    ({
      left: TRACK_LEFT,
      right: TRACK_LEFT + TRACK_WIDTH,
      top: 0,
      bottom: 32,
      width: TRACK_WIDTH,
      height: 32,
      x: TRACK_LEFT,
      y: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  // jsdom lacks pointer capture; a real touch drag would capture here.
  slider.setPointerCapture = jest.fn();
  slider.releasePointerCapture = jest.fn();
  slider.hasPointerCapture = jest.fn(() => true);
  return { spies, slider };
}

function currentIndex(): number {
  return Number(screen.getByTestId('harness-index').textContent);
}

function clientXForIndex(index: number): number {
  return TRACK_LEFT + (TRACK_WIDTH * index) / LAST_INDEX;
}

const touch = { pointerType: 'touch', pointerId: 7, isPrimary: true };

describe('ReplayTimeline scrubber input', () => {
  it('aligns ordinary, turn and damage markers with the visible events when sequences have gaps', () => {
    const recording = [
      { ...events[0], sequence: 10 },
      { ...events[1], id: 'turn', sequence: 11 },
      makeEvent({
        id: 'loss',
        sequence: 12,
        turn: 1,
        type: GameEventType.UnitDestroyed,
        payload: { unitId: 'opponent-2', cause: 'damage' },
      }),
      { ...events[3], sequence: 90 },
      { ...events[4], sequence: 100 },
    ];
    const { slider } = renderHarness(recording);
    const damage = screen.getByTestId('key-moment-marker-loss');
    // Two of four steps along the track.
    fireEvent.pointerDown(slider, {
      ...touch,
      button: 0,
      clientX: TRACK_LEFT + TRACK_WIDTH / 2,
    });
    fireEvent.pointerUp(slider, touch);
    expect(screen.queryByText(/Seq #/)).toBeNull();
    expect(slider).toHaveAttribute('aria-valuetext', 'Event 12, 50%');
    expect(currentIndex()).toBe(2);
    expect(screen.getByTestId('harness-sequence')).toHaveTextContent(/^12$/);
    expect(slider).toHaveAttribute('aria-valuenow', '50');
    expect(damage.style.left).toBe('50%');
    expect(screen.getByTestId('phase-change-marker-turn').style.left).toBe(
      '25%',
    );
    const markers = slider.querySelectorAll('[data-replay-marker]');
    expect(markers).toHaveLength(recording.length);
    for (let index = 0; index < markers.length; index++) {
      fireEvent.pointerDown(markers[index], { ...touch, button: 0 });
      fireEvent.pointerUp(slider, touch);
      expect(currentIndex()).toBe(index);
      expect(screen.getByTestId('harness-sequence').textContent).toBe(
        String(recording[index].sequence),
      );
    }
  });

  describe('touch pointer drag', () => {
    it('seeks to the event under the finger for the whole drag and stops on release', () => {
      const { slider } = renderHarness();
      expect(currentIndex()).toBe(0);

      fireEvent.pointerDown(slider, {
        ...touch,
        button: 0,
        clientX: clientXForIndex(3),
      });
      expect(currentIndex()).toBe(3);
      expect(screen.getByTestId('harness-sequence').textContent).toBe('4');

      fireEvent.pointerMove(slider, { ...touch, clientX: clientXForIndex(7) });
      expect(currentIndex()).toBe(7);
      expect(slider.getAttribute('aria-valuenow')).toBe('70');

      // Past the right edge clamps to the last event, not beyond it.
      fireEvent.pointerMove(slider, {
        ...touch,
        clientX: TRACK_LEFT + TRACK_WIDTH + 120,
      });
      expect(currentIndex()).toBe(LAST_INDEX);
      expect(slider.getAttribute('aria-valuenow')).toBe('100');

      // Past the left edge clamps to the first event.
      fireEvent.pointerMove(slider, { ...touch, clientX: TRACK_LEFT - 80 });
      expect(currentIndex()).toBe(0);

      fireEvent.pointerMove(slider, { ...touch, clientX: clientXForIndex(5) });
      expect(currentIndex()).toBe(5);

      fireEvent.pointerUp(slider, { ...touch, clientX: clientXForIndex(5) });
      expect(currentIndex()).toBe(5);

      // After the finger lifts, further moves no longer scrub.
      fireEvent.pointerMove(slider, { ...touch, clientX: clientXForIndex(9) });
      expect(currentIndex()).toBe(5);
    });

    it('a cancelled touch ends the drag where it was', () => {
      const { slider } = renderHarness();

      fireEvent.pointerDown(slider, {
        ...touch,
        button: 0,
        clientX: clientXForIndex(2),
      });
      fireEvent.pointerMove(slider, { ...touch, clientX: clientXForIndex(6) });
      expect(currentIndex()).toBe(6);

      fireEvent.pointerCancel(slider, touch);
      fireEvent.pointerMove(slider, { ...touch, clientX: clientXForIndex(1) });
      expect(currentIndex()).toBe(6);
    });
  });

  describe('keyboard navigation of the focused slider', () => {
    it('is focusable and exposes its range', () => {
      const { slider } = renderHarness();
      act(() => slider.focus());
      expect(document.activeElement).toBe(slider);
      expect(slider.getAttribute('aria-valuemin')).toBe('0');
      expect(slider.getAttribute('aria-valuemax')).toBe('100');
      expect(slider.getAttribute('aria-valuenow')).toBe('0');
    });

    it('steps one event per arrow key with exactly one handler responding', () => {
      const { slider, spies } = renderHarness();
      act(() => slider.focus());

      fireEvent.keyDown(slider, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(currentIndex()).toBe(1);
      expect(totalMoves(spies)).toBe(1);
      clearSpies(spies);

      fireEvent.keyDown(slider, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(currentIndex()).toBe(2);
      expect(totalMoves(spies)).toBe(1);
      clearSpies(spies);

      fireEvent.keyDown(slider, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(currentIndex()).toBe(1);
      expect(totalMoves(spies)).toBe(1);
      expect(document.activeElement).toBe(slider);
    });

    it('Home and End jump to the first and last event once each', () => {
      const { slider, spies } = renderHarness();
      act(() => slider.focus());

      fireEvent.keyDown(slider, { key: 'End', code: 'End' });
      expect(currentIndex()).toBe(LAST_INDEX);
      expect(screen.getByTestId('harness-sequence').textContent).toBe('11');
      expect(slider.getAttribute('aria-valuenow')).toBe('100');
      expect(totalMoves(spies)).toBe(1);
      clearSpies(spies);

      fireEvent.keyDown(slider, { key: 'Home', code: 'Home' });
      expect(currentIndex()).toBe(0);
      expect(screen.getByTestId('harness-sequence').textContent).toBe('1');
      expect(slider.getAttribute('aria-valuenow')).toBe('0');
      expect(totalMoves(spies)).toBe(1);
    });

    it('clamps at both boundaries', () => {
      const { slider } = renderHarness();
      act(() => slider.focus());

      fireEvent.keyDown(slider, { key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(currentIndex()).toBe(0);
      fireEvent.keyDown(slider, { key: 'Home', code: 'Home' });
      expect(currentIndex()).toBe(0);

      fireEvent.keyDown(slider, { key: 'End', code: 'End' });
      fireEvent.keyDown(slider, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(currentIndex()).toBe(LAST_INDEX);
      fireEvent.keyDown(slider, { key: 'End', code: 'End' });
      expect(currentIndex()).toBe(LAST_INDEX);
      expect(slider.getAttribute('aria-valuenow')).toBe('100');
    });

    it('leaves global shortcuts working when the slider is not focused', () => {
      const { spies } = renderHarness();
      act(() => document.body.focus());

      fireEvent.keyDown(window, { key: 'ArrowRight', code: 'ArrowRight' });
      expect(currentIndex()).toBe(1);
      expect(spies.stepForward).toHaveBeenCalledTimes(1);
      expect(spies.seek).not.toHaveBeenCalled();
    });
  });
});

it('leaves Space and navigation keys with focused replay controls', () => {
  const { spies } = renderHarness();
  const button = screen.getByRole('button', { name: 'Select replay speed' });
  button.focus();
  expect(fireEvent.keyDown(button, { key: ' ', code: 'Space' })).toBe(true);
  expect(screen.getByTestId('harness-playback')).toHaveTextContent('stopped');
  fireEvent.keyDown(button, { key: 'ArrowRight' });
  fireEvent.keyDown(button, { key: 'End' });
  expect(spies.stepForward).not.toHaveBeenCalled();
  expect(spies.goToEnd).not.toHaveBeenCalled();
  expect(currentIndex()).toBe(0);
});

// Every frame of a transition makes the browser sort the whole board into
// layers again, so a step may not start one.
it('grows a marker over time only under the pointer', () => {
  const { container } = render(
    <TimelineHarness spies={makeSpies()} recording={events} />,
  );
  const drawn = Array.from(container.querySelectorAll('[data-replay-marker]'));
  expect(drawn).toHaveLength(EVENT_COUNT);
  for (const marker of drawn) {
    expect(marker).toHaveClass('hover:transition-all');
    expect(marker.className).not.toMatch(/(^|\s)transition/);
  }
});
