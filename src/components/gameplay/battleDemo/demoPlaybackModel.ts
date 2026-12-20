/** Pure playback rules for the scripted battle demo.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import type { IDemoClock, IDemoStep } from './types';

export const DEMO_SPEEDS = [0.25, 0.5, 1, 2] as const;
export type DemoSpeed = (typeof DEMO_SPEEDS)[number];

/** Long gaps (a backgrounded tab, a debugger pause) count as one short frame. */
export const MAX_DEMO_FRAME_MS = 250;

export enum DemoRunMode {
  /** Continue into the next step when one finishes. */
  Sequence = 'sequence',
  /** Stop on the finished step's result. */
  Single = 'single',
}

export function isDemoSpeed(value: number): value is DemoSpeed {
  return (DEMO_SPEEDS as readonly number[]).includes(value);
}

export function clampDemoFraction(value: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

export interface IDemoTickInput {
  readonly index: number;
  readonly progress: number;
  readonly mode: DemoRunMode;
  readonly loop: boolean;
  /** Hold a finished step's final state in a sequence; loop takes precedence. */
  readonly pauseAtStepEnd?: boolean;
  readonly speed: number;
}

export interface IDemoTickResult {
  readonly index: number;
  readonly progress: number;
  readonly stopped: boolean;
}

/** Advances by at most one step per frame, so no action is ever skipped. */
export function tickDemo(
  steps: readonly IDemoStep[],
  input: IDemoTickInput,
  deltaMs: number,
): IDemoTickResult {
  const step = steps[input.index];
  if (!step) return { index: input.index, progress: 1, stopped: true };
  const delta = Math.min(Math.max(deltaMs, 0), MAX_DEMO_FRAME_MS);
  const progress =
    input.progress + (delta * input.speed) / Math.max(step.durationMs, 1);
  if (progress < 1) return { index: input.index, progress, stopped: false };
  if (input.loop) return { index: input.index, progress: 0, stopped: false };
  const last = input.index >= steps.length - 1;
  if (input.mode === DemoRunMode.Single || input.pauseAtStepEnd || last) {
    return { index: input.index, progress: 1, stopped: true };
  }
  return { index: input.index + 1, progress: 0, stopped: false };
}

export function isDemoEnded(
  steps: readonly IDemoStep[],
  index: number,
  progress: number,
): boolean {
  return steps.length > 0 && index >= steps.length - 1 && progress >= 1;
}

export interface IDemoClockSource extends IDemoClock {
  readonly set: (value: number) => void;
}

/** A tiny external store; only its subscribers re-render per frame. */
export function createDemoClock(initial: number): IDemoClockSource {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => value,
    set: (next) => {
      if (next === value) return;
      value = next;
      listeners.forEach((listener) => listener());
    },
  };
}
