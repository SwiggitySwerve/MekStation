/**
 * useQuickResolve — React hook wrapping `runBatch`.
 *
 * Mirrors the React Query mutation pattern (without bringing in the
 * dependency): exposes `mutate(args)`, `isRunning`, `runsCompleted /
 * totalRuns` progress, the aggregated `result`, an `error`, and a
 * `cancel()` helper. Designed for the Quick Resolve modal on the
 * encounter detail page — the UI calls `mutate({ runs, baseSeed })`,
 * watches progress, then renders the `result` once `isRunning` flips
 * back to false.
 *
 * Cancellation: calling `cancel()` aborts the underlying batch; the
 * hook exposes `wasCancelled` and the partial `IBatchResult` in
 * `partialResult`, leaving the successful `result` null.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import type { IBatchResult } from '@/simulation/batchOutcome';
import type {
  IQuickResolveBattleConfig,
  IQuickResolveProgress,
} from '@/simulation/QuickResolveService';

import { loadWorkerEarly } from '@/lib/encounters/battleWorker';
import { playRunsInWorker } from '@/lib/encounters/playRunsInWorker';
import {
  DEFAULT_RUN_COUNT,
  QuickResolveSystemicFailure,
  runBatch,
} from '@/simulation/QuickResolveService';

// =============================================================================
// Public types
// =============================================================================

/** Per-mutation request shape — matches `IQuickResolveRunOptions`. */
export interface IQuickResolveMutationArgs {
  readonly runs?: number;
  readonly baseSeed?: number;
}

export interface IUseQuickResolveState {
  /** True while a batch is in flight (between `mutate` and resolution). */
  readonly isRunning: boolean;
  /** True when the current batch settled after cancellation. */
  readonly wasCancelled: boolean;
  /** Most recent progress emission; `null` until first run completes. */
  readonly progress: IQuickResolveProgress | null;
  /** `progress.runsCompleted` flat-shortcut for the UI. */
  readonly runsCompleted: number;
  /** Runs asked for in the current batch. */
  readonly totalRuns: number;
  /** Aggregated result from a successful, uncancelled batch. */
  readonly result: IBatchResult | null;
  /** Error message from the last failed batch, or null. */
  readonly error: string | null;
  /** Partial result from cancellation or a systemic-failure abort. */
  readonly partialResult: IBatchResult | null;
}

export interface IUseQuickResolveApi extends IUseQuickResolveState {
  /** Kick off a batch. Settling resolves into `result` + `error` state. */
  readonly mutate: (args?: IQuickResolveMutationArgs) => Promise<void>;
  /** Abort the in-flight batch, if any. */
  readonly cancel: () => void;
  /** Reset the hook back to its idle state. */
  readonly reset: () => void;
}

// =============================================================================
// Hook
// =============================================================================

const INITIAL_STATE: IUseQuickResolveState = {
  isRunning: false,
  wasCancelled: false,
  progress: null,
  runsCompleted: 0,
  totalRuns: 0,
  result: null,
  error: null,
  partialResult: null,
};

/**
 * React hook for the Quick Resolve Monte Carlo batch runner.
 *
 * @param battle the encounter inputs (player units, opponent units,
 *   game-unit metadata). Stable references recommended — the hook
 *   captures by closure inside `mutate`.
 */
export function useQuickResolve(
  battle: IQuickResolveBattleConfig,
): IUseQuickResolveApi {
  const [state, setState] = useState<IUseQuickResolveState>(INITIAL_STATE);
  // Track the abort controller for the in-flight batch so `cancel()`
  // can fire it without having to thread state through the closure.
  const abortRef = useRef<AbortController | null>(null);
  // Component-unmounted guard so we don't setState after teardown.
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Abort any in-flight batch on unmount so the engine loop
      // terminates promptly and we don't leak work.
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  // The engine loads while the player picks a batch size.
  useEffect(loadWorkerEarly, []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (mountedRef.current) setState(INITIAL_STATE);
  }, []);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const mutate = useCallback(
    async (args?: IQuickResolveMutationArgs) => {
      // Replace any in-flight controller — caller is restarting.
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setState({
        ...INITIAL_STATE,
        isRunning: true,
        // The first battle can take seconds; until then this reads "0 / 25".
        totalRuns: args?.runs ?? DEFAULT_RUN_COUNT,
      });

      try {
        const result = await runBatch(battle, {
          runs: args?.runs,
          baseSeed: args?.baseSeed,
          signal: controller.signal,
          playRuns: playRunsInWorker,
          onProgress: (progress) => {
            if (
              !mountedRef.current ||
              abortRef.current !== controller ||
              controller.signal.aborted
            )
              return;
            setState((prev) => ({
              ...prev,
              progress,
              runsCompleted: progress.runsCompleted,
              totalRuns: progress.totalRuns,
            }));
          },
        });

        if (!mountedRef.current || abortRef.current !== controller) return;
        const wasCancelled = controller.signal.aborted;
        // Spec § 5.4: log the seed onto the result so the UI / debugger
        // can replay this batch deterministically. The value is part
        // of `IBatchResult.baseSeed` already — surface it via state.
        setState((prev) => ({
          ...prev,
          isRunning: false,
          wasCancelled,
          result: wasCancelled ? null : result,
          partialResult: wasCancelled ? result : null,
          totalRuns: wasCancelled ? prev.totalRuns : result.totalRuns,
          runsCompleted: result.totalRuns,
        }));
      } catch (err) {
        if (!mountedRef.current || abortRef.current !== controller) return;
        const wasCancelled = controller.signal.aborted;
        const partialResult =
          err instanceof QuickResolveSystemicFailure ? err.partialResult : null;
        setState((prev) => ({
          ...prev,
          isRunning: false,
          wasCancelled,
          error: wasCancelled
            ? null
            : err instanceof Error
              ? err.message
              : String(err),
          partialResult,
          runsCompleted:
            wasCancelled && partialResult
              ? partialResult.totalRuns
              : prev.runsCompleted,
        }));
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [battle],
  );

  return {
    ...state,
    mutate,
    cancel,
    reset,
  };
}
