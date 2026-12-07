/**
 * Deterministic seeded stateful property runner with 1-minimal counterexample
 * shrinking and Mulberry32 PRNG (zero ambient `Math.random()`).
 */

import type {
  IStateInvariant,
  ITransitionInvariant,
} from './stateMachineModelChecker';

export interface ISeededRng {
  /** Deterministic float in [0, 1). */
  next(): number;
  /** Deterministic integer in [0, bound). */
  nextInt(bound: number): number;
  /** Deterministic boolean with probability `trueProbability` (default 0.5). */
  nextBool(trueProbability?: number): boolean;
  /** Deterministic pick from a non-empty array. */
  pick<T>(items: readonly T[]): T;
}

/**
 * Mulberry32 deterministic 32-bit PRNG. Never calls `Math.random()`.
 */
export function createSeededRng(seed: number): ISeededRng {
  let state = seed >>> 0;

  const nextUint32 = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };

  const next = (): number => nextUint32() / 0x1_0000_0000;

  const nextInt = (bound: number): number => {
    if (!Number.isInteger(bound) || bound <= 0) {
      throw new RangeError(
        `nextInt bound must be a positive integer, got ${bound}`,
      );
    }
    return nextUint32() % bound;
  };

  const nextBool = (trueProbability = 0.5): boolean => next() < trueProbability;

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new RangeError('Cannot pick from an empty array');
    }
    return items[nextInt(items.length)];
  };

  return { next, nextInt, nextBool, pick };
}

export interface IStatefulPropertySpec<S, A> {
  readonly initialState: S | ((rng: ISeededRng) => S);
  readonly generateAction: (state: S, rng: ISeededRng) => A | null | undefined;
  readonly step: (state: S, action: A) => S | null | undefined;
  readonly invariants: readonly IStateInvariant<S>[];
  readonly transitionInvariants?: readonly ITransitionInvariant<S, A>[];
  readonly seed: number;
  readonly runs?: number;
  readonly maxSteps?: number;
  readonly maxShrinkSteps?: number;
}

export type StatefulPropertyResult<S, A> =
  | {
      readonly proved: true;
      readonly seed: number;
      readonly runsExecuted: number;
      readonly totalSteps: number;
    }
  | {
      readonly proved: false;
      readonly reason: 'invariant-violation' | 'transition-invariant-violation';
      readonly violationName: string;
      readonly message: string;
      readonly seed: number;
      readonly runIndex: number;
      readonly originalTrace: readonly A[];
      readonly counterexample: readonly A[];
      readonly failingState: S;
      readonly failingFromState?: S;
      readonly failingAction?: A;
      readonly runsExecuted: number;
      readonly totalSteps: number;
      readonly shrinkSteps: number;
    };

interface IReplayFailure<S, A> {
  readonly reason: 'invariant-violation' | 'transition-invariant-violation';
  readonly violationName: string;
  readonly message: string;
  readonly prefixLength: number;
  readonly failingState: S;
  readonly failingFromState?: S;
  readonly failingAction?: A;
}

function checkStateInvariants<S>(
  state: S,
  invariants: readonly IStateInvariant<S>[],
): { readonly name: string; readonly message: string } | null {
  for (const inv of invariants) {
    if (!inv.check(state)) {
      return {
        name: inv.name,
        message: inv.describeFailure
          ? inv.describeFailure(state)
          : `State invariant "${inv.name}" violated`,
      };
    }
  }
  return null;
}

function checkTransitionInvariants<S, A>(
  from: S,
  action: A,
  to: S,
  invariants: readonly ITransitionInvariant<S, A>[] | undefined,
): { readonly name: string; readonly message: string } | null {
  if (!invariants || invariants.length === 0) return null;
  for (const inv of invariants) {
    if (!inv.check(from, action, to)) {
      return {
        name: inv.name,
        message: inv.describeFailure
          ? inv.describeFailure(from, action, to)
          : `Transition invariant "${inv.name}" violated`,
      };
    }
  }
  return null;
}

function replayTraceForFailure<S, A>(
  initial: S,
  trace: readonly A[],
  spec: Pick<
    IStatefulPropertySpec<S, A>,
    'step' | 'invariants' | 'transitionInvariants'
  >,
): IReplayFailure<S, A> | null {
  const initialViolation = checkStateInvariants(initial, spec.invariants);
  if (initialViolation !== null) {
    return {
      reason: 'invariant-violation',
      violationName: initialViolation.name,
      message: initialViolation.message,
      prefixLength: 0,
      failingState: initial,
    };
  }

  let state = initial;
  for (let i = 0; i < trace.length; i += 1) {
    const action = trace[i];
    const next = spec.step(state, action);
    if (next === null || next === undefined) continue;

    const transitionViolation = checkTransitionInvariants(
      state,
      action,
      next,
      spec.transitionInvariants,
    );
    if (transitionViolation !== null) {
      return {
        reason: 'transition-invariant-violation',
        violationName: transitionViolation.name,
        message: transitionViolation.message,
        prefixLength: i + 1,
        failingState: next,
        failingFromState: state,
        failingAction: action,
      };
    }

    const stateViolation = checkStateInvariants(next, spec.invariants);
    if (stateViolation !== null) {
      return {
        reason: 'invariant-violation',
        violationName: stateViolation.name,
        message: stateViolation.message,
        prefixLength: i + 1,
        failingState: next,
        failingFromState: state,
        failingAction: action,
      };
    }

    state = next;
  }

  return null;
}

function shrinkTrace<S, A>(
  initial: S,
  originalTrace: readonly A[],
  initialFailure: IReplayFailure<S, A>,
  spec: Pick<
    IStatefulPropertySpec<S, A>,
    'step' | 'invariants' | 'transitionInvariants'
  >,
  maxShrinkSteps: number,
): {
  readonly trace: readonly A[];
  readonly failure: IReplayFailure<S, A>;
  readonly shrinkSteps: number;
} {
  let bestTrace = originalTrace.slice(0, initialFailure.prefixLength);
  let bestFailure = initialFailure;
  let shrinkSteps = 0;

  let chunkSize = Math.floor(bestTrace.length / 2);
  while (chunkSize >= 2 && shrinkSteps < maxShrinkSteps) {
    let removedAny = false;
    for (
      let start = 0;
      start < bestTrace.length && shrinkSteps < maxShrinkSteps;
      start += chunkSize
    ) {
      const candidate = [
        ...bestTrace.slice(0, start),
        ...bestTrace.slice(start + chunkSize),
      ];
      shrinkSteps += 1;
      const failure = replayTraceForFailure(initial, candidate, spec);
      if (failure !== null) {
        bestTrace = candidate.slice(0, failure.prefixLength);
        bestFailure = failure;
        removedAny = true;
        break;
      }
    }
    if (!removedAny) {
      chunkSize = Math.floor(chunkSize / 2);
    }
  }

  let improved = true;
  while (improved && bestTrace.length > 0 && shrinkSteps < maxShrinkSteps) {
    improved = false;
    for (
      let i = 0;
      i < bestTrace.length && shrinkSteps < maxShrinkSteps;
      i += 1
    ) {
      const candidate = [...bestTrace.slice(0, i), ...bestTrace.slice(i + 1)];
      shrinkSteps += 1;
      const failure = replayTraceForFailure(initial, candidate, spec);
      if (failure !== null) {
        bestTrace = candidate.slice(0, failure.prefixLength);
        bestFailure = failure;
        improved = true;
        break;
      }
    }
  }

  return { trace: bestTrace, failure: bestFailure, shrinkSteps };
}

/**
 * Deterministic seeded stateful property runner with automatic 1-minimal
 * counterexample shrinking. Suitable for rich or unbounded state spaces.
 */
export function checkStatefulProperties<S, A>(
  spec: IStatefulPropertySpec<S, A>,
): StatefulPropertyResult<S, A> {
  const runs = spec.runs ?? 100;
  const maxSteps = spec.maxSteps ?? 50;
  const maxShrinkSteps = spec.maxShrinkSteps ?? 500;
  const rng = createSeededRng(spec.seed);

  let totalSteps = 0;

  for (let runIndex = 0; runIndex < runs; runIndex += 1) {
    const initial =
      typeof spec.initialState === 'function'
        ? (spec.initialState as (r: ISeededRng) => S)(rng)
        : spec.initialState;

    const initialViolation = checkStateInvariants(initial, spec.invariants);
    if (initialViolation !== null) {
      return {
        proved: false,
        reason: 'invariant-violation',
        violationName: initialViolation.name,
        message: initialViolation.message,
        seed: spec.seed,
        runIndex,
        originalTrace: [],
        counterexample: [],
        failingState: initial,
        runsExecuted: runIndex + 1,
        totalSteps,
        shrinkSteps: 0,
      };
    }

    let state = initial;
    const trace: A[] = [];

    for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
      const action = spec.generateAction(state, rng);
      if (action === null || action === undefined) break;
      const next = spec.step(state, action);
      if (next === null || next === undefined) continue;
      trace.push(action);
      totalSteps += 1;

      const transitionViolation = checkTransitionInvariants(
        state,
        action,
        next,
        spec.transitionInvariants,
      );
      const violation: IReplayFailure<S, A> | null =
        transitionViolation !== null
          ? {
              reason: 'transition-invariant-violation',
              violationName: transitionViolation.name,
              message: transitionViolation.message,
              prefixLength: trace.length,
              failingState: next,
              failingFromState: state,
              failingAction: action,
            }
          : (() => {
              const sv = checkStateInvariants(next, spec.invariants);
              return sv === null
                ? null
                : {
                    reason: 'invariant-violation' as const,
                    violationName: sv.name,
                    message: sv.message,
                    prefixLength: trace.length,
                    failingState: next,
                    failingFromState: state,
                    failingAction: action,
                  };
            })();

      if (violation !== null) {
        const shrunk = shrinkTrace(
          initial,
          trace,
          violation,
          spec,
          maxShrinkSteps,
        );
        return {
          proved: false,
          reason: shrunk.failure.reason,
          violationName: shrunk.failure.violationName,
          message: shrunk.failure.message,
          seed: spec.seed,
          runIndex,
          originalTrace: trace,
          counterexample: shrunk.trace,
          failingState: shrunk.failure.failingState,
          failingFromState: shrunk.failure.failingFromState,
          failingAction: shrunk.failure.failingAction,
          runsExecuted: runIndex + 1,
          totalSteps,
          shrinkSteps: shrunk.shrinkSteps,
        };
      }

      state = next;
    }
  }

  return {
    proved: true,
    seed: spec.seed,
    runsExecuted: runs,
    totalSteps,
  };
}
