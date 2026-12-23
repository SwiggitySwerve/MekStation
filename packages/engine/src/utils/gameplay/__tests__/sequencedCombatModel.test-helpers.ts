/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Bounded casualty model of version 4 (alternating) turns, explored with
 * the repository's breadth-first checker. The commands module drives the
 * production commands; hits, destroyed units and knocked-out pilots reach
 * the scheduler, the next window and the next turn.
 *
 * Both turn models use the same serialized event walk. This one checks
 * casualties inside the command too and resubmits each command from its
 * restored start, using the same fixed dice profile.
 */
import { isDeepStrictEqual } from 'node:util';

import {
  verifyStateMachine,
  type IStateInvariant,
  type IStateMachineSpec,
  type ITransitionInvariant,
  type ModelCheckResult,
} from '@/test-utils/stateMachineModelChecker';
import {
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  type IGameSession,
} from '@/types/gameplay';
import { getPhaseActivationOrder } from '@/utils/gameplay/gameSessionCore';

import {
  enabledCombatActions,
  initialCombatState,
  isCombatTerminal,
  runCombatAction,
  type CombatAction,
  type ICombatModelBounds,
} from './sequencedCombatModel.commands.test-helpers';
import {
  casualtiesIn,
  oracleFailure,
} from './sequencedCombatModel.oracle.test-helpers';
import {
  ACTION_PHASES,
  STATE_INVARIANTS,
  rebuild,
  turnTransitions,
  eventKey,
  type ITurnModelState,
} from './sequencedTurnModel.invariants.test-helpers';

export type {
  CombatAction,
  DiceProfile,
  ICombatModelBounds,
  ICombatTurnBounds,
} from './sequencedCombatModel.commands.test-helpers';

/** A session restored from the serialized log continues identically. */
function resumedCommand(
  from: ITurnModelState,
  action: CombatAction,
  to: ITurnModelState,
): string | null {
  const points = runCombatAction(rebuild(from.session), action);
  if (!points) return 'the restored session refused the command';
  const resumed = points.at(-1)!.events.map(eventKey);
  return isDeepStrictEqual(resumed, to.session.events.map(eventKey))
    ? null
    : 'the restored session appended different events';
}

type CombatInvariant = IStateInvariant<ITurnModelState>;
type CombatTransition = ITransitionInvariant<ITurnModelState, CombatAction>;

export const COMBAT_STATE_INVARIANTS: readonly CombatInvariant[] = [
  {
    name: 'casualty-oracle',
    check: (s) => oracleFailure(s.session) === null,
    describeFailure: (s) => oracleFailure(s.session) ?? 'casualty-oracle',
  },
];

export const COMBAT_TRANSITION_INVARIANTS: readonly CombatTransition[] = [
  {
    name: 'restored-session-continues-identically',
    check: (from, action, to) => resumedCommand(from, action, to) === null,
    describeFailure: (from, action, to) =>
      resumedCommand(from, action, to) ?? '',
  },
];

export interface ICombatModelOptions {
  /** Negative control that runs just the common checks and fixed-dice replay. */
  readonly omitCasualtyChecks?: boolean;
}

export function combatModelSpec(
  model: ICombatModelBounds,
  options: ICombatModelOptions = {},
  onState: (state: ITurnModelState) => void = () => undefined,
): IStateMachineSpec<ITurnModelState, CombatAction> {
  const extra = options.omitCasualtyChecks ? undefined : oracleFailure;
  return {
    initialState: initialCombatState(),
    actions: (state) => enabledCombatActions(model, state.session),
    step: (state, action) => {
      const points = runCombatAction(state.session, action);
      if (!points) return null;
      const next: ITurnModelState = {
        streetFighter: 'none',
        session: points.at(-1)!,
        checkpoints: points.slice(0, -1),
      };
      onState(next);
      return next;
    },
    stateKey: (state) => state.session.events.map(eventKey).join('\n'),
    invariants: extra
      ? [...STATE_INVARIANTS, ...COMBAT_STATE_INVARIANTS]
      : STATE_INVARIANTS,
    transitionInvariants: [
      ...turnTransitions(extra),
      ...COMBAT_TRANSITION_INVARIANTS,
    ],
    isTerminal: (state) => isCombatTerminal(model, state.session),
    checkDeadlocks: true,
    maxStates: model.maxStates,
    maxDepth: model.maxDepth,
  };
}

export interface ICombatCoverage {
  /**
   * `${turn}:${phase}:${firstSide}:${order}` for every window opening the
   * search reached, with the production order at that moment.
   */
  readonly openingOrders: readonly string[];
  /** `${unit}:${casualty}` over terminal states. */
  readonly casualties: readonly string[];
  /** Terminals per casualty set, `none` when nobody fell. */
  readonly casualtyPatterns: Readonly<Record<string, number>>;
  readonly terminals: number;
}

export function openingKey(
  turn: number,
  phase: Phase,
  first: Side,
  order: readonly string[],
): string {
  return `${turn}:${phase}:${first}:${order.join(',')}`;
}

/** Runs the checker; the checker alone owns exploration order and limits. */
export function exploreCombatModel(
  model: ICombatModelBounds,
  options: ICombatModelOptions = {},
): {
  result: ModelCheckResult<ITurnModelState, CombatAction>;
  coverage: ICombatCoverage;
} {
  const openings = new Set<string>();
  const terminals = new Map<string, IGameSession>();
  const spec = combatModelSpec(model, options, ({ session }) => {
    const { turn, phase, firstMover } = session.currentState;
    const opened = session.events.at(-1)?.type === Event.PhaseChanged;
    if (opened && firstMover && ACTION_PHASES.has(phase))
      openings.add(
        openingKey(turn, phase, firstMover, getPhaseActivationOrder(session)),
      );
    if (isCombatTerminal(model, session))
      terminals.set(session.events.map(eventKey).join('\n'), session);
  });
  const result = verifyStateMachine(spec);
  const casualties = new Set<string>();
  const casualtyPatterns: Record<string, number> = {};
  for (const session of terminals.values()) {
    const fallen = [...casualtiesIn(session.events)]
      .map(([id, kind]) => `${id}:${kind}`)
      .sort();
    fallen.forEach((c) => casualties.add(c));
    const pattern = fallen.join(',') || 'none';
    casualtyPatterns[pattern] = (casualtyPatterns[pattern] ?? 0) + 1;
  }
  return {
    result,
    coverage: {
      openingOrders: [...openings].sort(),
      casualties: [...casualties].sort(),
      casualtyPatterns,
      terminals: terminals.size,
    },
  };
}
