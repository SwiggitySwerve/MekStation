/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Bounded model of a version 4 (alternating) battle turn, explored with the
 * repository's breadth-first checker over the production session commands.
 * The model owns no turn rule: every transition calls the real command, and
 * the invariants compare the scheduler with facts read back from the event
 * log (window boundaries, lock actors, declarations, sides).
 *
 * This module has no Jest dependency so the same exploration can run in a
 * plain `tsx` process and inside an isolated Jest module registry.
 */
import {
  verifyStateMachine,
  type IStateMachineSpec,
  type ModelCheckResult,
} from '@/test-utils/stateMachineModelChecker';
import {
  Facing,
  GameEventType as Event,
  GamePhase as Phase,
  GameSide as Side,
  MovementType as Move,
  RangeBracket,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IPhaseChangedPayload,
  type IWeaponAttack,
} from '@/types/gameplay';
import {
  advancePhase,
  canAdvancePhase,
  createGameSession,
  declareAttack,
  declareMovement,
  getActivePhaseUnitId,
  lockMovement,
  passPhaseActivation,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
} from '@/utils/gameplay/gameSessionPhysical';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import {
  chooseFirstMover,
  pendingInitiativeWinner,
} from '@/utils/gameplay/turnSequence';

import { turnUnit } from './sequencedRoster';
import {
  EARLY_TURN,
  ORDINARY_TURN,
  STATE_INVARIANTS,
  TRANSITION_INVARIANTS,
  eventKey,
  isPrefix,
  turnPaths,
  type ITurnModelState,
  type MeleeKind,
  type StreetFighterSeats,
  type TurnAction,
} from './sequencedTurnModel.invariants.test-helpers';

export type {
  ITurnModelState,
  MeleeKind,
  StreetFighterSeats,
  TurnAction,
} from './sequencedTurnModel.invariants.test-helpers';

/** Choices offered in one turn. `moves[id] = null` means the unit stays put. */
export interface ITurnBounds {
  readonly firstSides: readonly Side[];
  readonly moves: Readonly<Record<'p' | 'o', readonly Move[] | null>>;
  readonly fire: boolean;
  readonly melee: readonly MeleeKind[];
}

export interface ITurnModelBounds {
  readonly streetFighter: readonly StreetFighterSeats[];
  /** Index 0 is turn 1. Exploration ends on entering Heat of the last turn. */
  readonly turns: readonly ITurnBounds[];
  readonly maxStates: number;
  readonly maxDepth: number;
}

/**
 * Harness-level faults for the mutation demonstration. Each fault corrupts
 * what the driver records, never production source.
 */
export type HarnessFault =
  | 'state-written-outside-log'
  | 'stale-first-mover-after-turn';

export const SEED = 12;
const INITIATIVE_DIE = () => 4;
const MISS_ROLL = () => createDiceRoll(1, 1);
const UNITS = ['p', 'o'] as const;
const ENEMY: Record<string, string> = { p: 'o', o: 'p' };
/** Fixed end hexes keep the two units adjacent for every movement choice. */
const END_HEX: Record<string, { q: number; r: number }> = {
  p: { q: 0, r: 0 },
  o: { q: 0, r: -1 },
};
const MELEE_CONTEXT = {
  attackerTonnage: 50,
  pilotingSkill: 5,
  targetMovementComplete: true,
  hexesMoved: 3,
};
const LASER = {
  weaponId: 'medium-laser-1',
  weaponName: 'Medium Laser',
  damage: 5,
  heat: 3,
  minRange: 0,
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
} as unknown as IWeaponAttack;

export function initialTurnState(
  streetFighter: StreetFighterSeats,
): ITurnModelState {
  const spas = (id: string) =>
    streetFighter === 'both' || streetFighter === id ? ['street_fighter'] : [];
  const units: IGameUnit[] = UNITS.map((id) =>
    turnUnit(id, { pilotSpas: spas(id) }),
  );
  const session = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: SEED,
      },
      units,
      { id: `turn-model-${streetFighter}`, sequencedTurns: true },
    ),
    Side.Player,
  );
  return { streetFighter, session, checkpoints: [] };
}

// ---------------------------------------------------------------- commands

function boundsFor(model: ITurnModelBounds, s: IGameSession): ITurnBounds {
  return model.turns[s.currentState.turn - 1];
}

function isTerminal(model: ITurnModelBounds, state: ITurnModelState): boolean {
  const { turn, phase } = state.session.currentState;
  return turn === model.turns.length && phase === Phase.Heat;
}

function declaredThisTurn(s: IGameSession, id: string, types: Event[]) {
  return s.events.some(
    (e) =>
      e.turn === s.currentState.turn &&
      e.actorId === id &&
      types.includes(e.type),
  );
}

function enabledActions(
  model: ITurnModelBounds,
  state: ITurnModelState,
): TurnAction[] {
  if (isTerminal(model, state)) return [];
  const s = state.session;
  const bounds = boundsFor(model, s);
  const { phase } = s.currentState;
  const actions: TurnAction[] = [{ kind: 'advance' }];
  if (phase === Phase.Initiative) {
    actions.push({ kind: 'roll' });
    for (const first of bounds.firstSides)
      actions.push({ kind: 'choose', first });
    return actions;
  }
  const active = getActivePhaseUnitId(s);
  if (!active) return actions;
  if (phase === Phase.Movement) {
    const moves = bounds.moves[active as 'p' | 'o'];
    for (const type of moves ?? [null]) actions.push({ kind: 'move', type });
  } else if (phase === Phase.WeaponAttack) {
    if (bounds.fire) actions.push({ kind: 'fire' });
    actions.push({ kind: 'lock' });
  } else if (phase === Phase.PhysicalAttack) {
    for (const attack of bounds.melee) actions.push({ kind: 'melee', attack });
    actions.push({ kind: 'lock' });
  }
  return actions;
}

/** Runs one action, returning each command-boundary session, or null if refused. */
function runAction(s: IGameSession, action: TurnAction): IGameSession[] | null {
  const { phase } = s.currentState;
  const active = getActivePhaseUnitId(s);
  switch (action.kind) {
    case 'roll':
      return s.currentState.initiativeWinner
        ? null
        : [rollInitiative(s, undefined, INITIATIVE_DIE)];
    case 'choose': {
      const winner = pendingInitiativeWinner(s);
      return winner ? [chooseFirstMover(s, winner, action.first)] : null;
    }
    case 'move': {
      if (!active) return null;
      if (action.type === null) return [lockMovement(s, active)];
      const unit = s.currentState.units[active];
      const declared = declareMovement(
        s,
        active,
        unit.position,
        END_HEX[active],
        active === 'p' ? Facing.North : Facing.South,
        action.type,
        3,
        1,
      );
      return [declared, lockMovement(declared, active)];
    }
    case 'fire': {
      // One laser declaration per actor is a search bound. This model
      // does not test repeated fire or weapon damage resolution.
      if (
        !active ||
        declaredThisTurn(s, active, [Event.AttackDeclared, Event.AttackInvalid])
      )
        return null;
      const next = declareAttack(
        s,
        active,
        ENEMY[active],
        [LASER],
        1,
        RangeBracket.Short,
      );
      return next === s ? null : [next];
    }
    case 'melee': {
      if (!active) return null;
      // Try a repeat too. The engine must enforce the declaration limit.
      const next = declarePhysicalAttack(
        s,
        active,
        ENEMY[active],
        action.attack,
        MELEE_CONTEXT,
      );
      return next === s ? null : [next];
    }
    case 'lock':
      return active ? [passPhaseActivation(s, active)] : null;
    case 'advance': {
      if (!canAdvancePhase(s)) return null;
      if (phase !== Phase.PhysicalAttack) return [advancePhase(s)];
      // The host resolves a closed physical window, then advances.
      const contexts = new Map(UNITS.map((id) => [id, MELEE_CONTEXT]));
      const resolved = resolveAllPhysicalAttacks(s, contexts, MISS_ROLL);
      return resolved === s
        ? [advancePhase(s)]
        : [resolved, advancePhase(resolved)];
    }
  }
}

export interface ITurnModelOptions {
  readonly fault?: HarnessFault;
  /** Invariant names to leave out, to show which check kills a mutant. */
  readonly omit?: readonly string[];
}

function applyFault(
  fault: HarnessFault | undefined,
  before: IGameSession,
  after: IGameSession,
): IGameSession {
  if (
    fault === 'state-written-outside-log' &&
    after.currentState.phase === Phase.WeaponAttack
  ) {
    const unit = after.currentState.units.p;
    return {
      ...after,
      currentState: {
        ...after.currentState,
        units: {
          ...after.currentState.units,
          p: { ...unit, damageThisPhase: (unit.damageThisPhase ?? 0) + 1 },
        },
      },
    };
  }
  if (
    fault === 'stale-first-mover-after-turn' &&
    after.currentState.turn > before.currentState.turn
  ) {
    return {
      ...after,
      currentState: {
        ...after.currentState,
        firstMover: before.currentState.firstMover,
      },
    };
  }
  return after;
}

export function turnModelSpec(
  model: ITurnModelBounds,
  options: ITurnModelOptions = {},
): IStateMachineSpec<ITurnModelState, TurnAction> {
  const [first, ...rest] = model.streetFighter.map(initialTurnState);
  return {
    initialState: first,
    extraInitialStates: rest,
    actions: (state) => enabledActions(model, state),
    step: (state, action) => {
      const points = runAction(state.session, action);
      if (!points) return null;
      const session = applyFault(options.fault, state.session, points.at(-1)!);
      return {
        streetFighter: state.streetFighter,
        session,
        checkpoints: points.slice(0, -1),
      };
    },
    stateKey: (state) =>
      `${state.streetFighter}|${state.session.events.map(eventKey).join('\n')}`,
    invariants: STATE_INVARIANTS.filter((i) => !options.omit?.includes(i.name)),
    transitionInvariants: TRANSITION_INVARIANTS.filter(
      (i) => !options.omit?.includes(i.name),
    ),
    isTerminal: (state) => isTerminal(model, state),
    checkDeadlocks: true,
    maxStates: model.maxStates,
    maxDepth: model.maxDepth,
  };
}

export interface ITurnModelCoverage {
  /**
   * Turn shapes per `${streetFighter}:${p's turn-1 movement}`, one entry per
   * distinct terminal, e.g. `early > ordinary` for an early turn 1 and an
   * ordinary turn 2.
   */
  readonly shapesByConfig: Record<string, string[]>;
  /** Terminal count per exact phase-entry path, turns joined by `||`. */
  readonly terminalTurnPaths: Record<string, number>;
  readonly meleeDeclared: Record<string, number>;
  readonly attacksDeclared: number;
  readonly physicalResolutions: number;
  /** Terminals where one unit declared melee in turn 1 and again in turn 2. */
  readonly meleeInConsecutiveTurns: number;
  readonly terminals: number;
}

/**
 * Runs the checker and summarizes the terminal states it reached. The
 * checker alone owns exploration order and limits.
 */
export function exploreTurnModel(
  model: ITurnModelBounds,
  options: ITurnModelOptions = {},
): {
  result: ModelCheckResult<ITurnModelState, TurnAction>;
  coverage: ITurnModelCoverage;
} {
  const spec = turnModelSpec(model, options);
  const terminals: ITurnModelState[] = [];
  const result = verifyStateMachine({
    ...spec,
    isTerminal: (state) => {
      const terminal = isTerminal(model, state);
      if (terminal) terminals.push(state);
      return terminal;
    },
  });
  const shapesByConfig: Record<string, string[]> = {};
  const terminalTurnPaths: Record<string, number> = {};
  const meleeDeclared: Record<string, number> = {};
  let attacksDeclared = 0;
  let physicalResolutions = 0;
  let meleeInConsecutiveTurns = 0;
  for (const { streetFighter, session } of terminals) {
    const { events } = session;
    const paths = turnPaths(events);
    const firstMove = events.find(
      (e) =>
        e.type === Event.MovementDeclared && e.actorId === 'p' && e.turn === 1,
    );
    const pMove =
      (firstMove?.payload as { movementType?: string } | undefined)
        ?.movementType ?? 'stationary';
    const key = `${streetFighter}:${pMove}`;
    const shape = paths.map(turnShapeName).join(' > ');
    const shapes = (shapesByConfig[key] ??= []);
    if (!shapes.includes(shape)) shapes.push(shape);
    shapes.sort();
    const all = paths.map((p) => p.join(' > ')).join(' || ');
    terminalTurnPaths[all] = (terminalTurnPaths[all] ?? 0) + 1;
    const meleeTurns = (id: string) =>
      new Set(
        events
          .filter(
            (e) => e.type === Event.PhysicalAttackDeclared && e.actorId === id,
          )
          .map((e) => e.turn),
      );
    if (UNITS.some((id) => meleeTurns(id).has(1) && meleeTurns(id).has(2)))
      meleeInConsecutiveTurns += 1;
    for (const e of events) {
      if (e.type === Event.PhysicalAttackDeclared) {
        const kind = (e.payload as { attackType: string }).attackType;
        const window =
          phaseBeforeSequence(events, e) === Phase.Movement
            ? 'early'
            : 'ordinary';
        const label = `${e.turn}:${window}:${kind}`;
        meleeDeclared[label] = (meleeDeclared[label] ?? 0) + 1;
      }
      if (e.type === Event.AttackDeclared) attacksDeclared += 1;
      if (e.type === Event.PhysicalAttackResolved) physicalResolutions += 1;
    }
  }
  return {
    result,
    coverage: {
      shapesByConfig,
      terminalTurnPaths,
      meleeDeclared,
      attacksDeclared,
      physicalResolutions,
      meleeInConsecutiveTurns,
      terminals: terminals.length,
    },
  };
}

function turnShapeName(path: readonly string[]): string {
  if (isPrefix(path, ORDINARY_TURN)) return 'ordinary';
  return isPrefix(path, EARLY_TURN) ? 'early' : 'invalid';
}

/** The phase the window holding `event` was entered from. */
function phaseBeforeSequence(events: readonly IGameEvent[], event: IGameEvent) {
  const entry = events
    .filter((e) => e.type === Event.PhaseChanged && e.sequence < event.sequence)
    .at(-1);
  return (entry?.payload as IPhaseChangedPayload | undefined)?.fromPhase;
}
