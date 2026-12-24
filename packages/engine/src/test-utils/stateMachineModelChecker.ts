/**
 * Deterministic bounded BFS state-space model checker. Zero runtime
 * dependencies, zero ambient randomness. Re-exports the seeded shrinking
 * stateful property runner from `./statefulPropertyRunner`.
 */
import { itemAt } from '@/utils/indexed';

export {
  checkStatefulProperties,
  createSeededRng,
  type ISeededRng,
  type IStatefulPropertySpec,
  type StatefulPropertyResult,
} from './statefulPropertyRunner';

export interface IStateInvariant<S> {
  readonly name: string;
  readonly check: (state: S) => boolean;
  readonly describeFailure?: (state: S) => string;
}

export interface ITransitionInvariant<S, A> {
  readonly name: string;
  readonly check: (from: S, action: A, to: S) => boolean;
  readonly describeFailure?: (from: S, action: A, to: S) => string;
}

export interface IStateMachineSpec<S, A> {
  readonly initialState: S;
  readonly extraInitialStates?: readonly S[];
  readonly actions: readonly A[] | ((state: S) => readonly A[]);
  /**
   * Compute the next state for `(state, action)`. Return `null` or `undefined`
   * when `action` is disabled / refused in `state`.
   */
  readonly step: (state: S, action: A) => S | null | undefined;
  readonly stateKey: (state: S) => string;
  readonly invariants: readonly IStateInvariant<S>[];
  readonly transitionInvariants?: readonly ITransitionInvariant<S, A>[];
  /** Optional predicate marking intentional terminal states for deadlock checks. */
  readonly isTerminal?: (state: S) => boolean;
  /** When true, any reachable non-terminal state with zero enabled actions fails. */
  readonly checkDeadlocks?: boolean;
  readonly maxStates?: number;
  readonly maxDepth?: number;
}

export interface IModelCheckMetrics {
  readonly statesExplored: number;
  readonly transitionsExplored: number;
  readonly maxDepthReached: number;
  readonly terminalStatesFound: number;
}

export type ModelCheckResult<S, A> =
  | ({
      readonly proved: true;
      readonly truncated: false;
    } & IModelCheckMetrics)
  | ({
      readonly proved: false;
      readonly reason:
        | 'invariant-violation'
        | 'transition-invariant-violation'
        | 'deadlock';
      readonly truncated: false;
      readonly violationName: string;
      readonly message: string;
      readonly counterexample: readonly A[];
      readonly failingState: S;
      readonly failingFromState?: S;
      readonly failingAction?: A;
    } & IModelCheckMetrics)
  | ({
      readonly proved: false;
      readonly reason: 'truncated';
      readonly truncated: true;
      readonly message: string;
    } & IModelCheckMetrics);

interface IBfsNode<S, A> {
  readonly state: S;
  readonly key: string;
  readonly depth: number;
  readonly parentIndex: number;
  readonly viaAction: A | null;
}

const DEFAULT_MAX_STATES = 50_000;
const DEFAULT_MAX_DEPTH = 64;

function reconstructTrace<S, A>(
  nodes: readonly IBfsNode<S, A>[],
  index: number,
  extraAction?: A,
): readonly A[] {
  const reversed: A[] = [];
  if (extraAction !== undefined) {
    reversed.push(extraAction);
  }
  let cursor = index;
  while (cursor >= 0) {
    const node = itemAt(nodes, cursor);
    if (node.viaAction !== null) {
      reversed.push(node.viaAction);
    }
    cursor = node.parentIndex;
  }
  reversed.reverse();
  return reversed;
}

export function findStateInvariantViolation<S>(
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

export function findTransitionInvariantViolation<S, A>(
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

/**
 * Deterministic breadth-first state-space model checker.
 *
 * Explores 100% of reachable states within `(maxStates, maxDepth)` and either:
 * - proves all invariants (and optional deadlock-freedom) hold across every
 *   reachable state and transition, OR
 * - returns a provably shortest counterexample action trace on the first
 *   violation, OR
 * - reports `reason: 'truncated'` when the configured bound is exceeded (never
 *   claiming `proved: true` on a partial exploration).
 */
export function verifyStateMachine<S, A>(
  spec: IStateMachineSpec<S, A>,
): ModelCheckResult<S, A> {
  const maxStates = spec.maxStates ?? DEFAULT_MAX_STATES;
  const maxDepth = spec.maxDepth ?? DEFAULT_MAX_DEPTH;
  const visited = new Set<string>();
  const nodes: IBfsNode<S, A>[] = [];

  let transitionsExplored = 0;
  let maxDepthReached = 0;
  let terminalStatesFound = 0;

  const initialStates: readonly S[] = spec.extraInitialStates
    ? [spec.initialState, ...spec.extraInitialStates]
    : [spec.initialState];

  for (const init of initialStates) {
    const key = spec.stateKey(init);
    if (visited.has(key)) continue;
    visited.add(key);
    nodes.push({
      state: init,
      key,
      depth: 0,
      parentIndex: -1,
      viaAction: null,
    });

    const initialViolation = findStateInvariantViolation(init, spec.invariants);
    if (initialViolation !== null) {
      return {
        proved: false,
        reason: 'invariant-violation',
        truncated: false,
        violationName: initialViolation.name,
        message: initialViolation.message,
        counterexample: [],
        failingState: init,
        statesExplored: visited.size,
        transitionsExplored,
        maxDepthReached,
        terminalStatesFound,
      };
    }
  }

  // `nodes` grows while it is walked; the iterator reaches appended nodes too.
  for (const [currentIndex, current] of nodes.entries()) {
    if (current.depth > maxDepthReached) {
      maxDepthReached = current.depth;
    }

    const actions =
      typeof spec.actions === 'function'
        ? spec.actions(current.state)
        : spec.actions;

    let enabledCount = 0;
    for (const action of actions) {
      const next = spec.step(current.state, action);
      if (next === null || next === undefined) {
        continue;
      }
      enabledCount += 1;
      transitionsExplored += 1;

      const transitionViolation = findTransitionInvariantViolation(
        current.state,
        action,
        next,
        spec.transitionInvariants,
      );
      if (transitionViolation !== null) {
        return {
          proved: false,
          reason: 'transition-invariant-violation',
          truncated: false,
          violationName: transitionViolation.name,
          message: transitionViolation.message,
          counterexample: reconstructTrace(nodes, currentIndex, action),
          failingState: next,
          failingFromState: current.state,
          failingAction: action,
          statesExplored: visited.size,
          transitionsExplored,
          maxDepthReached: Math.max(maxDepthReached, current.depth + 1),
          terminalStatesFound,
        };
      }

      const nextKey = spec.stateKey(next);
      const alreadyVisited = visited.has(nextKey);
      const nextDepth = current.depth + 1;

      const stateViolation = findStateInvariantViolation(next, spec.invariants);
      if (stateViolation !== null) {
        return {
          proved: false,
          reason: 'invariant-violation',
          truncated: false,
          violationName: stateViolation.name,
          message: stateViolation.message,
          counterexample: reconstructTrace(nodes, currentIndex, action),
          failingState: next,
          failingFromState: current.state,
          failingAction: action,
          statesExplored: visited.size + (alreadyVisited ? 0 : 1),
          transitionsExplored,
          maxDepthReached: Math.max(maxDepthReached, nextDepth),
          terminalStatesFound,
        };
      }

      if (!alreadyVisited) {
        if (nextDepth > maxDepth) {
          return {
            proved: false,
            reason: 'truncated',
            truncated: true,
            message: `State-space exploration exceeded maxDepth=${maxDepth} (${visited.size} states explored)`,
            statesExplored: visited.size,
            transitionsExplored,
            maxDepthReached,
            terminalStatesFound,
          };
        }

        if (visited.size >= maxStates) {
          return {
            proved: false,
            reason: 'truncated',
            truncated: true,
            message: `State-space exploration exceeded maxStates=${maxStates} (maxDepthReached=${maxDepthReached})`,
            statesExplored: visited.size,
            transitionsExplored,
            maxDepthReached,
            terminalStatesFound,
          };
        }

        visited.add(nextKey);
        nodes.push({
          state: next,
          key: nextKey,
          depth: nextDepth,
          parentIndex: currentIndex,
          viaAction: action,
        });
      }
    }

    if (enabledCount === 0) {
      if (spec.isTerminal?.(current.state)) {
        terminalStatesFound += 1;
      } else if (spec.checkDeadlocks) {
        return {
          proved: false,
          reason: 'deadlock',
          truncated: false,
          violationName: 'deadlock-free',
          message: `Non-terminal deadlock reached at state key "${current.key}"`,
          counterexample: reconstructTrace(nodes, currentIndex),
          failingState: current.state,
          statesExplored: visited.size,
          transitionsExplored,
          maxDepthReached,
          terminalStatesFound,
        };
      }
    } else if (spec.isTerminal?.(current.state)) {
      terminalStatesFound += 1;
    }
  }

  return {
    proved: true,
    truncated: false,
    statesExplored: visited.size,
    transitionsExplored,
    maxDepthReached,
    terminalStatesFound,
  };
}

/** Compact diagnostic formatter for Jest expectations and audit logs. */
export function formatModelCheckFailure<S, A>(
  result: Exclude<ModelCheckResult<S, A>, { readonly proved: true }>,
  formatAction: (action: A) => string = (action) => JSON.stringify(action),
): string {
  if (result.reason === 'truncated') {
    return `[TRUNCATED] ${result.message} (states=${result.statesExplored}, transitions=${result.transitionsExplored}, maxDepth=${result.maxDepthReached})`;
  }
  const trace = result.counterexample.map(formatAction).join(' -> ');
  return `[${result.reason}] ${result.violationName}: ${result.message} | trace(${result.counterexample.length}): ${trace || '<initial>'}`;
}
