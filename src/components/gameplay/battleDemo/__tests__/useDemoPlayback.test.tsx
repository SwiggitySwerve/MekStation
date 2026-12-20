/**
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import { act, render, renderHook } from '@testing-library/react';
import React, { StrictMode } from 'react';
// The browser server build needs MessageChannel, which jsdom lacks.
import { renderToString } from 'react-dom/server.node';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import type { IDemoClock, IDemoPlayback } from '../types';

import { DEMO_SPEEDS, MAX_DEMO_FRAME_MS } from '../demoPlaybackModel';
import { useDemoPlayback, useDemoProgress } from '../useDemoPlayback';
import {
  type IFrameDriver,
  installFrameDriver,
  setDocumentHidden,
  THREE_STEPS,
} from './useDemoPlayback.harness';

jest.mock('@/hooks/useReducedMotion', () => ({
  usePrefersReducedMotion: jest.fn(),
}));

const mockReducedMotion = usePrefersReducedMotion as jest.MockedFunction<
  typeof usePrefersReducedMotion
>;

let driver: IFrameDriver;

beforeEach(() => {
  mockReducedMotion.mockReturnValue(false);
  driver = installFrameDriver();
});

afterEach(() => {
  driver.restore();
  setDocumentHidden(false);
});

function mount() {
  return renderHook(() => useDemoPlayback(THREE_STEPS));
}

function progressOf(playback: IDemoPlayback): number {
  return playback.clock.getSnapshot();
}

describe('useDemoPlayback', () => {
  it('autoplays at 1x and advances only the isolated clock inside a step', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useDemoPlayback(THREE_STEPS);
    });
    expect(result.current.playing).toBe(true);
    expect(result.current.speed).toBe(1);
    expect(result.current.index).toBe(0);

    driver.frame(16); // first frame only anchors time
    const rendersAfterStart = renders;
    driver.frames(4, 100);

    expect(progressOf(result.current)).toBeCloseTo(0.4, 5);
    expect(renders).toBe(rendersAfterStart);
  });

  it('counts a long frame gap as one capped frame instead of skipping ahead', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frame(60_000); // e.g. a resumed background tab
    expect(result.current.index).toBe(0);
    expect(progressOf(result.current)).toBeCloseTo(
      MAX_DEMO_FRAME_MS / THREE_STEPS[0].durationMs,
      5,
    );
  });

  it('plays every step in order, then stops on the final pose', () => {
    const { result } = mount();
    const seen: number[] = [result.current.index];
    driver.frame(16);
    for (let i = 0; i < 40; i += 1) {
      driver.frame(60_000);
      if (seen[seen.length - 1] !== result.current.index) {
        seen.push(result.current.index);
      }
    }
    expect(seen).toEqual([0, 1, 2]);
    expect(result.current.playing).toBe(false);
    expect(result.current.ended).toBe(true);
    expect(progressOf(result.current)).toBe(1);
    expect(driver.pending()).toBe(0);
  });

  it('restarts from the first step when Play is pressed after the end', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frames(40, 250);
    expect(result.current.ended).toBe(true);

    act(() => result.current.toggle());
    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(true);
    expect(result.current.ended).toBe(false);
    expect(progressOf(result.current)).toBe(0);
  });

  it('pause freezes the exact frame and resume continues from it', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frames(3, 100);
    act(() => result.current.toggle());
    const frozen = progressOf(result.current);
    expect(result.current.playing).toBe(false);

    driver.frames(5, 100);
    expect(progressOf(result.current)).toBe(frozen);

    act(() => result.current.toggle());
    driver.frame(16);
    driver.frame(100);
    expect(progressOf(result.current)).toBeCloseTo(frozen + 0.1, 5);
  });

  it('seek pauses on the exact requested fraction of the current step', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frame(100);
    act(() => result.current.seek(0.625));
    expect(result.current.playing).toBe(false);
    expect(result.current.index).toBe(0);
    expect(progressOf(result.current)).toBe(0.625);
    driver.frames(3, 100);
    expect(progressOf(result.current)).toBe(0.625);
    act(() => result.current.seek(4));
    expect(progressOf(result.current)).toBe(1);
  });

  it('playStep plays only that action, pauses on its result, and the next Play continues', () => {
    const { result } = mount();
    act(() => result.current.playStep(1));
    expect(result.current.index).toBe(1);
    expect(result.current.playing).toBe(true);
    expect(progressOf(result.current)).toBe(0);

    driver.frame(16);
    driver.frames(10, 60_000);
    expect(result.current.index).toBe(1);
    expect(result.current.playing).toBe(false);
    expect(result.current.ended).toBe(false);
    expect(progressOf(result.current)).toBe(1);

    act(() => result.current.toggle());
    expect(result.current.index).toBe(2);
    expect(result.current.playing).toBe(true);
    expect(progressOf(result.current)).toBe(0);
  });

  it('playStep on the current index replays it from the start', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frame(500);
    act(() => result.current.playStep(0));
    expect(result.current.index).toBe(0);
    expect(progressOf(result.current)).toBe(0);
    expect(result.current.playing).toBe(true);
  });

  it('loop repeats the current step instead of advancing', () => {
    const { result } = mount();
    act(() => result.current.setLoop(true));
    expect(result.current.loop).toBe(true);
    driver.frame(16);
    driver.frames(6, 200); // 1.2 durations of step a
    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(true);
    expect(progressOf(result.current)).toBeLessThan(1);

    act(() => result.current.setLoop(false));
    driver.frames(6, 200);
    expect(result.current.index).toBe(1);
  });

  it('pause at step end holds each finished step until Play continues', () => {
    const { result } = mount();
    expect(result.current.pauseAtStepEnd).toBe(false);
    act(() => result.current.setPauseAtStepEnd(true));
    expect(result.current.pauseAtStepEnd).toBe(true);
    driver.frame(16);
    driver.frames(10, 250);
    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(false);
    expect(result.current.ended).toBe(false);
    expect(progressOf(result.current)).toBe(1);
    expect(driver.pending()).toBe(0);

    act(() => result.current.toggle());
    expect(result.current.index).toBe(1);
    expect(result.current.playing).toBe(true);
    driver.frame(16);
    driver.frames(20, 250);
    expect(result.current.index).toBe(1);
    expect(result.current.playing).toBe(false);
    expect(progressOf(result.current)).toBe(1);

    act(() => result.current.setPauseAtStepEnd(false));
    act(() => result.current.toggle());
    driver.frame(16);
    driver.frames(10, 250);
    expect(result.current.index).toBe(2);
    expect(result.current.ended).toBe(true);
  });

  it('loop still repeats the step while pause at step end is on', () => {
    const { result } = mount();
    act(() => result.current.setPauseAtStepEnd(true));
    act(() => result.current.setLoop(true));
    driver.frame(16);
    driver.frames(6, 200);
    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(true);
    expect(progressOf(result.current)).toBeLessThan(1);
  });

  it('applies only the supported speeds', () => {
    expect(DEMO_SPEEDS).toEqual([0.25, 0.5, 1, 2]);
    const { result } = mount();
    act(() => result.current.setSpeed(2));
    expect(result.current.speed).toBe(2);
    driver.frame(16);
    driver.frame(100);
    expect(progressOf(result.current)).toBeCloseTo(0.2, 5);

    act(() => result.current.setSpeed(3));
    expect(result.current.speed).toBe(2);
    act(() => result.current.setSpeed(0.25));
    driver.frame(100);
    expect(progressOf(result.current)).toBeCloseTo(0.225, 5);
  });

  it('restart returns to the first step from the beginning and plays', () => {
    const { result } = mount();
    act(() => result.current.playStep(2));
    act(() => result.current.restart());
    expect(result.current.index).toBe(0);
    expect(progressOf(result.current)).toBe(0);
    expect(result.current.playing).toBe(true);
  });

  it('pauses when the tab is hidden and stays paused when it returns', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frame(200);
    setDocumentHidden(true);
    expect(result.current.playing).toBe(false);
    const frozen = progressOf(result.current);
    setDocumentHidden(false);
    driver.frames(3, 100);
    expect(result.current.playing).toBe(false);
    expect(progressOf(result.current)).toBe(frozen);
  });

  it('cancels its frame on unmount', () => {
    const { unmount } = mount();
    driver.frame(16);
    expect(driver.pending()).toBe(1);
    unmount();
    expect(driver.pending()).toBe(0);
  });

  it('runs a single frame loop under StrictMode', () => {
    let latest: IDemoPlayback | undefined;
    function Probe() {
      latest = useDemoPlayback(THREE_STEPS);
      return null;
    }
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    driver.frame(16);
    expect(driver.pending()).toBe(1);
    driver.frame(100);
    expect(progressOf(latest!)).toBeCloseTo(0.1, 5);
  });

  it('keeps each render coherent: a new step brings a new clock starting at zero', () => {
    const { result } = mount();
    driver.frame(16);
    driver.frames(4, 225);
    const firstClock = result.current.clock;
    driver.frame(200);
    expect(result.current.index).toBe(1);
    expect(result.current.clock).not.toBe(firstClock);
    expect(progressOf(result.current)).toBe(0);
    expect(firstClock.getSnapshot()).toBe(1);
  });

  describe('with reduced motion', () => {
    beforeEach(() => mockReducedMotion.mockReturnValue(true));

    it('waits for an explicit Play before animating', () => {
      const { result } = mount();
      expect(result.current.reducedMotion).toBe(true);
      expect(result.current.playing).toBe(false);
      driver.frames(3, 100);
      expect(progressOf(result.current)).toBe(0);

      act(() => result.current.toggle());
      expect(result.current.playing).toBe(true);
      driver.frame(16);
      driver.frame(100);
      expect(progressOf(result.current)).toBeCloseTo(0.1, 5);
    });

    it('step navigation shows the static result without animating', () => {
      const { result } = mount();
      act(() => result.current.playStep(1));
      expect(result.current.index).toBe(1);
      expect(result.current.playing).toBe(false);
      expect(progressOf(result.current)).toBe(1);
      expect(driver.pending()).toBe(0);
    });
  });
});

describe('useDemoProgress', () => {
  function staticClock(value: number): IDemoClock {
    return { subscribe: () => () => undefined, getSnapshot: () => value };
  }

  it('reads the clock on the client and a stable zero on the server', () => {
    const clock = staticClock(0.5);
    const { result } = renderHook(() => useDemoProgress(clock));
    expect(result.current).toBe(0.5);

    function Probe() {
      return <span>{useDemoProgress(clock)}</span>;
    }
    expect(renderToString(<Probe />)).toContain('>0<');
  });

  it('re-renders subscribers when the playback clock moves', () => {
    const { result } = renderHook(() => {
      const playback = useDemoPlayback(THREE_STEPS);
      return useDemoProgress(playback.clock);
    });
    driver.frame(16);
    driver.frame(250);
    expect(result.current).toBeCloseTo(0.25, 5);
  });
});
