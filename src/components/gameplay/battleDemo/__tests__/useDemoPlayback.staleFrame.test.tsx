/**
 * A browser can run a frame callback that was dispatched before the loop that
 * asked for it was cancelled. Such a frame must not move a paused, sought,
 * restarted or unmounted playback.
 *
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import { act, renderHook } from '@testing-library/react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import type { IDemoPlayback } from '../types';

import { useDemoPlayback } from '../useDemoPlayback';
import {
  type IFrameDriver,
  installFrameDriver,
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
});

function mount() {
  return renderHook(() => useDemoPlayback(THREE_STEPS));
}

function progressOf(playback: IDemoPlayback): number {
  return playback.clock.getSnapshot();
}

/** Autoplay, anchor the frame clock, then play 10% of the first step. */
function mountPlaying() {
  const hook = mount();
  driver.frame(16);
  driver.frame(100);
  expect(progressOf(hook.result.current)).toBeCloseTo(0.1, 5);
  return hook;
}

describe('useDemoPlayback stale frames', () => {
  it('a frame dispatched before seek committed leaves the sought moment unchanged', () => {
    const { result } = mountPlaying();
    const stale = driver.hold();

    // The frame runs after seek but before React flushes the loop's cleanup.
    act(() => {
      result.current.seek(0.99);
      stale(250);
    });

    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(false);
    expect(result.current.ended).toBe(false);
    expect(progressOf(result.current)).toBe(0.99);
    expect(driver.pending()).toBe(0);
  });

  it('a frame delivered after seek committed does not revive the cancelled loop', () => {
    const { result } = mountPlaying();
    const stale = driver.hold();
    act(() => result.current.seek(0.99));

    act(() => stale(250));

    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(false);
    expect(progressOf(result.current)).toBe(0.99);
    expect(driver.pending()).toBe(0);
    driver.frames(3, 250);
    expect(progressOf(result.current)).toBe(0.99);
  });

  it('seek then Play runs one loop from the sought moment', () => {
    const { result } = mountPlaying();
    const stale = driver.hold();
    act(() => result.current.seek(0.5));
    act(() => result.current.toggle());
    expect(result.current.playing).toBe(true);
    expect(driver.pending()).toBe(1);

    act(() => stale(250));
    expect(progressOf(result.current)).toBe(0.5);
    expect(driver.pending()).toBe(1);

    driver.frame(16); // the new loop's first frame only anchors time
    driver.frame(100);
    expect(result.current.index).toBe(0);
    expect(progressOf(result.current)).toBeCloseTo(0.6, 5);
    expect(driver.pending()).toBe(1);
  });

  it('a frame held across pause does not move the paused moment', () => {
    const { result } = mountPlaying();
    const stale = driver.hold();
    act(() => result.current.toggle());
    const frozen = progressOf(result.current);

    act(() => stale(250));

    expect(result.current.playing).toBe(false);
    expect(progressOf(result.current)).toBe(frozen);
    expect(driver.pending()).toBe(0);
  });

  it('restart after pause plays from zero without the held frame', () => {
    const { result } = mountPlaying();
    const stale = driver.hold();
    act(() => result.current.toggle());
    act(() => result.current.restart());

    act(() => stale(250));
    expect(result.current.index).toBe(0);
    expect(result.current.playing).toBe(true);
    expect(progressOf(result.current)).toBe(0);
    expect(driver.pending()).toBe(1);

    driver.frame(16);
    driver.frame(100);
    expect(progressOf(result.current)).toBeCloseTo(0.1, 5);
  });

  it('a frame held across unmount schedules nothing for the replaced playback', () => {
    const { result, unmount } = mountPlaying();
    const clock = result.current.clock;
    const stale = driver.hold();
    unmount();

    act(() => stale(250));

    expect(clock.getSnapshot()).toBeCloseTo(0.1, 5);
    expect(driver.pending()).toBe(0);
  });
});
