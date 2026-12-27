/** What the version 4 turn and combat model suites share under Jest. */
import {
  formatModelCheckFailure,
  type ModelCheckResult,
} from '@/test-utils/stateMachineModelChecker';

export function formatAction(action: object): string {
  return Object.values(action).join(':');
}

export function expectProved<State, Action extends object>(
  result: ModelCheckResult<State, Action>,
) {
  if (!result.proved) {
    throw new Error(formatModelCheckFailure(result, formatAction));
  }
  return result;
}

/** The counterexample of a search that must have found one. */
export function counterexample<State, Action extends object>(
  result: ModelCheckResult<State, Action>,
) {
  if (result.proved || result.reason === 'truncated') {
    throw new Error(`expected a counterexample, got ${JSON.stringify(result)}`);
  }
  return {
    reason: result.reason,
    violation: result.violationName,
    message: result.message,
    trace: result.counterexample.map(formatAction),
  };
}

export type TimingModule = typeof import('@/utils/gameplay/physicalTiming');
export type OrderModule = typeof import('@/utils/gameplay/alternatingOrder');
export type OperabilityModule =
  typeof import('@/utils/gameplay/unitOperability');
/** One production module to patch for a single search. */
export type Mutation =
  | { readonly order: (actual: OrderModule) => Partial<OrderModule> }
  | { readonly timing: (actual: TimingModule) => Partial<TimingModule> }
  | {
      readonly operability: (
        actual: OperabilityModule,
      ) => Partial<OperabilityModule>;
    };

/**
 * Runs `explore` in an isolated module registry with one production module
 * patched. `explore` must require its model itself, so that the model loads
 * after the patch.
 */
export function exploreMutatedModules<Exploration>(
  mutation: Mutation,
  explore: () => Exploration,
): Exploration {
  let explored: Exploration | undefined;
  try {
    // Use literal module specifiers in jest.doMock so static mock-path guards
    // can inspect every mocked target without evaluating variables.
    jest.isolateModules(() => {
      if ('order' in mutation) {
        jest.doMock('@/utils/gameplay/alternatingOrder', () => {
          const actual = jest.requireActual<OrderModule>(
            '@/utils/gameplay/alternatingOrder',
          );
          return { ...actual, ...mutation.order(actual) };
        });
      } else if ('timing' in mutation) {
        jest.doMock('@/utils/gameplay/physicalTiming', () => {
          const actual = jest.requireActual<TimingModule>(
            '@/utils/gameplay/physicalTiming',
          );
          return { ...actual, ...mutation.timing(actual) };
        });
      } else {
        jest.doMock('@/utils/gameplay/unitOperability', () => {
          const actual = jest.requireActual<OperabilityModule>(
            '@/utils/gameplay/unitOperability',
          );
          return { ...actual, ...mutation.operability(actual) };
        });
      }
      explored = explore();
    });
  } finally {
    if ('order' in mutation) {
      jest.dontMock('@/utils/gameplay/alternatingOrder');
    } else if ('timing' in mutation) {
      jest.dontMock('@/utils/gameplay/physicalTiming');
    } else {
      jest.dontMock('@/utils/gameplay/unitOperability');
    }
  }
  return explored!;
}
