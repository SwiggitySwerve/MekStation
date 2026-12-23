/** Playback controller for the scripted battle demo.
 *
 * React state changes only on step, play-state, loop or speed changes. The
 * per-frame moment lives in an external clock, and each step gets a fresh
 * clock, so `index` and `clock` from one render always describe the same step.
 *
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import type { IDemoClock, IDemoPlayback, IDemoStep } from './types';

import {
  clampDemoFraction,
  createDemoClock,
  DemoRunMode,
  type IDemoClockSource,
  isDemoEnded,
  isDemoSpeed,
  tickDemo,
} from './demoPlaybackModel';
import { demoResultProgress } from './types';

interface IPlaybackCursor {
  readonly index: number;
  readonly clock: IDemoClockSource;
  readonly playing: boolean;
  readonly mode: DemoRunMode;
  readonly ended: boolean;
}

const INITIAL_SPEED = 1;

function serverProgress(): number {
  return 0;
}

export function useDemoProgress(clock: IDemoClock): number {
  return useSyncExternalStore(
    clock.subscribe,
    clock.getSnapshot,
    serverProgress,
  );
}

/** Board, narration and roster only repaint on crossing the result boundary. */
export function useDemoResult(
  clock: IDemoClock,
  step: IDemoStep | undefined,
): boolean {
  const threshold = step ? demoResultProgress(step) : Infinity;
  const reached = useCallback(
    () => clock.getSnapshot() >= threshold,
    [clock, threshold],
  );
  return useSyncExternalStore(clock.subscribe, reached, () => false);
}

/** Moves to `index` at `progress`; a new step always gets a new clock. */
function cursorAt(
  current: IPlaybackCursor,
  index: number,
  progress: number,
): IDemoClockSource {
  if (index === current.index) {
    current.clock.set(progress);
    return current.clock;
  }
  return createDemoClock(progress);
}

export function useDemoPlayback(steps: readonly IDemoStep[]): IDemoPlayback {
  const reducedMotion = usePrefersReducedMotion();
  const [cursor, setCursor] = useState<IPlaybackCursor>(() => ({
    index: 0,
    clock: createDemoClock(0),
    playing: false,
    mode: DemoRunMode.Sequence,
    ended: false,
  }));
  const [speed, setSpeedState] = useState<number>(INITIAL_SPEED);
  const [loop, setLoopState] = useState(false);
  const [pauseAtStepEnd, setPauseAtStepEndState] = useState(false);

  const cursorRef = useRef(cursor);
  const stepsRef = useRef(steps);
  const reducedRef = useRef(reducedMotion);
  const speedRef = useRef(speed);
  const loopRef = useRef(loop);
  const pauseAtStepEndRef = useRef(pauseAtStepEnd);
  const autoplayedRef = useRef(false);

  useEffect(() => {
    stepsRef.current = steps;
    reducedRef.current = reducedMotion;
  }, [steps, reducedMotion]);

  const commit = useCallback((next: IPlaybackCursor) => {
    cursorRef.current = next;
    setCursor(next);
  }, []);

  const pause = useCallback(() => {
    const current = cursorRef.current;
    if (current.playing) commit({ ...current, playing: false });
  }, [commit]);

  const start = useCallback(
    (index: number, mode: DemoRunMode) => {
      const current = cursorRef.current;
      commit({
        index,
        clock: cursorAt(current, index, 0),
        playing: true,
        mode,
        ended: false,
      });
    },
    [commit],
  );

  const restart = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    if (!reducedRef.current) {
      start(0, DemoRunMode.Sequence);
      return;
    }
    const current = cursorRef.current;
    commit({
      index: 0,
      clock: cursorAt(current, 0, 0),
      playing: false,
      mode: DemoRunMode.Sequence,
      ended: false,
    });
  }, [commit, start]);

  const toggle = useCallback(() => {
    const current = cursorRef.current;
    const total = stepsRef.current.length;
    if (current.playing) {
      pause();
    } else if (total === 0) {
      return;
    } else if (current.ended) {
      start(0, DemoRunMode.Sequence);
    } else if (current.clock.getSnapshot() >= 1) {
      start(Math.min(current.index + 1, total - 1), DemoRunMode.Sequence);
    } else {
      commit({ ...current, playing: true, mode: DemoRunMode.Sequence });
    }
  }, [commit, pause, start]);

  const playStep = useCallback(
    (requested: number) => {
      const total = stepsRef.current.length;
      if (total === 0) return;
      const index = Math.min(Math.max(Math.trunc(requested), 0), total - 1);
      if (!reducedRef.current) {
        start(index, DemoRunMode.Single);
        return;
      }
      const current = cursorRef.current;
      commit({
        index,
        clock: cursorAt(current, index, 1),
        playing: false,
        mode: DemoRunMode.Single,
        ended: index === total - 1,
      });
    },
    [commit, start],
  );

  const seek = useCallback(
    (fraction: number) => {
      const current = cursorRef.current;
      const progress = clampDemoFraction(fraction);
      current.clock.set(progress);
      commit({
        ...current,
        playing: false,
        mode: DemoRunMode.Sequence,
        ended: isDemoEnded(stepsRef.current, current.index, progress),
      });
    },
    [commit],
  );

  const setLoop = useCallback((next: boolean) => {
    loopRef.current = next;
    setLoopState(next);
  }, []);

  const setPauseAtStepEnd = useCallback((next: boolean) => {
    pauseAtStepEndRef.current = next;
    setPauseAtStepEndState(next);
  }, []);

  const setSpeed = useCallback((next: number) => {
    if (!isDemoSpeed(next)) return;
    speedRef.current = next;
    setSpeedState(next);
  }, []);

  // Autoplay once per mount; reduced motion waits for an explicit Play.
  useEffect(() => {
    if (autoplayedRef.current) return;
    autoplayedRef.current = true;
    if (!reducedMotion && steps.length > 0) start(0, DemoRunMode.Sequence);
  }, [reducedMotion, start, steps.length]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

  useEffect(() => {
    if (!cursor.playing) return undefined;
    let frameId = 0;
    let last: number | null = null;
    let disposed = false;
    const tick = (now: number) => {
      // A browser can run a frame dispatched before cancelAnimationFrame. It
      // belongs to a disposed loop, or to one a control paused before React
      // ran this effect's cleanup; either way it must not touch the cursor.
      if (disposed || !cursorRef.current.playing) return;
      const delta = last === null ? 0 : now - last;
      last = now;
      const current = cursorRef.current;
      const result = tickDemo(
        stepsRef.current,
        {
          index: current.index,
          progress: current.clock.getSnapshot(),
          mode: current.mode,
          loop: loopRef.current,
          pauseAtStepEnd: pauseAtStepEndRef.current,
          speed: speedRef.current,
        },
        delta,
      );
      if (result.index !== current.index) {
        current.clock.set(1);
        commit({
          ...current,
          index: result.index,
          clock: createDemoClock(result.progress),
        });
      } else {
        current.clock.set(result.progress);
      }
      if (result.stopped) {
        commit({
          ...cursorRef.current,
          playing: false,
          ended: isDemoEnded(stepsRef.current, result.index, result.progress),
        });
        return;
      }
      frameId = requestAnimationFrame(tick);
    };
    frameId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
    };
  }, [commit, cursor.playing]);

  return useMemo<IDemoPlayback>(
    () => ({
      clock: cursor.clock,
      index: cursor.index,
      playing: cursor.playing,
      speed,
      loop,
      pauseAtStepEnd,
      ended: cursor.ended,
      reducedMotion,
      toggle,
      setLoop,
      setPauseAtStepEnd,
      setSpeed,
      playStep,
      seek,
      restart,
    }),
    [
      cursor,
      speed,
      loop,
      pauseAtStepEnd,
      reducedMotion,
      toggle,
      setLoop,
      setPauseAtStepEnd,
      setSpeed,
      playStep,
      seek,
      restart,
    ],
  );
}
