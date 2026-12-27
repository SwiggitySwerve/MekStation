/** Shared, deterministic frame driver and steps for battle-demo playback tests.
 */
import { act, renderHook } from '@testing-library/react';

import { GamePhase } from '@/types/gameplay';

import type { IDemoPlayback, IDemoStep } from '../types';

import { useDemoPlayback } from '../useDemoPlayback';

export function demoStep(id: string, durationMs = 1000): IDemoStep {
  return {
    id,
    turn: 1,
    phase: GamePhase.Movement,
    title: id,
    description: id,
    durationMs,
    before: [],
    after: [],
  };
}

export const THREE_STEPS: readonly IDemoStep[] = [
  demoStep('a', 1000),
  demoStep('b', 2000),
  demoStep('c', 1000),
];

export function mount() {
  return renderHook(() => useDemoPlayback(THREE_STEPS));
}

export function progressOf(playback: IDemoPlayback): number {
  return playback.clock.getSnapshot();
}

export interface IFrameDriver {
  /** Run every queued frame callback once, `deltaMs` after the previous frame. */
  readonly frame: (deltaMs: number) => void;
  readonly frames: (count: number, deltaMs: number) => void;
  readonly pending: () => number;
  /**
   * Take the queued callbacks out of the queue, as a browser does once a frame
   * is dispatched, so a later cancel cannot reach them. The returned function
   * runs them `deltaMs` later without `act`, so a test chooses when React flushes.
   */
  readonly hold: () => (deltaMs: number) => void;
  readonly restore: () => void;
}

export function installFrameDriver(): IFrameDriver {
  let now = 1000;
  let nextId = 1;
  const queue = new Map<number, FrameRequestCallback>();
  const rafSpy = jest
    .spyOn(window, 'requestAnimationFrame')
    .mockImplementation((callback: FrameRequestCallback) => {
      const id = nextId++;
      queue.set(id, callback);
      return id;
    });
  const cafSpy = jest
    .spyOn(window, 'cancelAnimationFrame')
    .mockImplementation((id: number) => {
      queue.delete(id);
    });

  const frame = (deltaMs: number) => {
    now += deltaMs;
    const callbacks = [...queue.values()];
    queue.clear();
    act(() => {
      callbacks.forEach((callback) => callback(now));
    });
  };

  return {
    frame,
    frames: (count, deltaMs) => {
      for (let i = 0; i < count; i += 1) frame(deltaMs);
    },
    pending: () => queue.size,
    hold: () => {
      const held = [...queue.values()];
      queue.clear();
      return (deltaMs) => {
        now += deltaMs;
        held.forEach((callback) => callback(now));
      };
    },
    restore: () => {
      rafSpy.mockRestore();
      cafSpy.mockRestore();
    },
  };
}

export function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}
