/**
 * The computer sprints under the optional rule when it costs nothing: a
 * retreating 'Mech, or one no enemy is within reach of (MegaMek 48fcb2f64
 * MoveStep.java:4905-4918, MovePathHandler.java:1295-1328). It also backs away
 * at a run with Power Reverse (BackwardStep.java:65, MoveStep.java:777).
 */
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import { createInitialState } from '@/simulation/runner/SimulationRunnerState';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
  type IGameEvent,
  type IGameSession,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { createRetreatTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { TACOPS_SPRINT } from '@/utils/gameplay/movement/movementRuleIds';

import { catalogBattle } from './catalogBattle';
import { battle, MOVER, playLiveTurn, profiles } from './computerTurnFixtures';

const SEEDS = Array.from({ length: 12 }, (_, seed) => seed);
/** A medium laser reaches 9 hexes and the mover runs 8. */
const FAR = { target: { q: 0, r: -12 }, mover: { q: 0, r: 8 } };
const NEAR = { target: { q: 0, r: -3 }, mover: { q: 0, r: 4 } };
const MECH: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

/** The mover's order in a live battle. */
function liveMove(
  where: typeof FAR,
  seed: number,
  { rules = [TACOPS_SPRINT] as readonly string[], retreats = false } = {},
): { declared: IMovementDeclaredPayload; after: IGameSession } {
  let start = battle(where.target, {
    mover: where.mover,
    optionalRules: rules,
  });
  if (retreats) {
    start = appendEvent(
      start,
      createRetreatTriggeredEvent(
        start.id,
        start.events.length,
        start.currentState.turn,
        GamePhase.Movement,
        MOVER,
        'south',
        'structural_threshold',
      ),
    );
  }
  const after = playLiveTurn(start, {
    ...profiles(seed),
    movementByUnit: new Map([[MOVER, MECH]]),
  });
  const added = after.events.slice(start.events.length);
  expect(
    added.filter(({ type }) => type === GameEventType.MovementInvalid),
  ).toEqual([]);
  const move = added.find(
    ({ type }) => type === GameEventType.MovementDeclared,
  )!;
  return { declared: move.payload as IMovementDeclaredPayload, after };
}

describe('a computer Mech in a live battle', () => {
  it('sprints on its sprint MP when no enemy is within reach', () => {
    const moves = SEEDS.map((seed) => liveMove(FAR, seed));
    for (const { declared, after } of moves) {
      expect(declared.movementType).toBe(MovementType.Sprint);
      expect(after.currentState.units[MOVER]!.sprintedThisTurn).toBe(true);
    }
    expect(
      Math.max(...moves.map(({ declared }) => declared.mpUsed)),
    ).toBeGreaterThan(MECH.runMP);
  });

  it('sprints when it retreats', () => {
    // Far enough from its own edge that it does not leave the map this turn.
    const middle = { target: { q: 0, r: -8 }, mover: { q: 0, r: -1 } };
    const { declared } = liveMove(middle, 1, { retreats: true });
    expect(declared.movementType).toBe(MovementType.Sprint);
  });

  it('moves as without the rule when an enemy is within reach', () => {
    for (const seed of SEEDS) {
      expect(liveMove(NEAR, seed).declared).toEqual(
        liveMove(NEAR, seed, { rules: [] }).declared,
      );
    }
  });

  it('does not sprint without the rule', () => {
    for (const seed of SEEDS) {
      expect(liveMove(FAR, seed, { rules: [] }).declared.movementType).not.toBe(
        MovementType.Sprint,
      );
    }
  });
});

/** The mover's turn in a simulated battle, its enemy far away. */
function simulatedMove(state: Partial<IUnitGameState> = {}) {
  const start = createInitialState({
    seed: 1,
    turnLimit: 10,
    unitCount: { player: 1, opponent: 1 },
    mapRadius: 14,
  });
  const events: IGameEvent[] = [];
  const after = runMovementUnitTurn({
    currentState: {
      ...start,
      units: {
        'player-1': { ...start.units['player-1']!, position: FAR.target },
        [MOVER]: {
          ...start.units[MOVER]!,
          position: FAR.mover,
          ...state,
        },
      },
    },
    unitId: MOVER,
    botPlayer: new BotPlayer(new SeededRandom(3)),
    grid: createHexGrid({ radius: 14 }),
    events,
    gameId: 'sprint',
    movementCapabilitiesByUnit: new Map([[MOVER, MECH]]),
    optionalRules: [TACOPS_SPRINT],
    d6Roller: () => 6,
  });
  return { after, events };
}

describe('a computer Mech in a simulation', () => {
  it('sprints, and then has no shot', () => {
    const { after, events } = simulatedMove();
    const mover = after.units[MOVER]!;
    expect(mover.sprintedThisTurn).toBe(true);
    expect(events.map(({ type }) => type)).not.toContain(
      GameEventType.MovementInvalid,
    );
    // With the enemy now beside it, only a unit that did not sprint fires.
    const guns = profiles(1).weaponsByUnit.get(MOVER)!;
    const shot = (unit: IUnitGameState) =>
      new BotPlayer(new SeededRandom(1)).playAttackPhase(
        toAIUnitState(unit, guns),
        [
          toAIUnitState(
            {
              ...after.units['player-1']!,
              position: {
                q: unit.position.q,
                r: unit.position.r + (unit.facing === Facing.South ? 2 : -2),
              },
            },
            guns,
          ),
        ],
      );
    expect(
      shot({ ...mover, movementThisTurn: MovementType.Run }),
    ).not.toBeNull();
    expect(shot(mover)).toBeNull();
  });

  it.each([
    ['damaged gyro', { componentDamage: { gyroHits: 1, actuators: {} } }],
    [
      'damaged hip',
      {
        unitType: 'BattleMech',
        componentDamage: { actuators: { [ActuatorType.HIP]: true } },
      },
    ],
    ['hull-down', { hullDown: true }],
    ['too much heat', { heat: 11, heatSinks: 0 }],
  ])('does not sprint with %s', (_, state) => {
    const { events } = simulatedMove(state as Partial<IUnitGameState>);
    expect(
      events
        .filter(({ type }) => type === GameEventType.MovementDeclared)
        .map(
          ({ payload }) => (payload as IMovementDeclaredPayload).movementType,
        ),
    ).not.toContain(MovementType.Sprint);
  });

  it('owes the booster rolls of a sprint on an armed MASC', () => {
    const { events } = simulatedMove({ hasMASC: true, activeMASC: true });
    const reasons = events
      .filter(({ type }) => type === GameEventType.PSRTriggered)
      .map(({ payload }) => (payload as IPSRTriggeredPayload).reasonCode);
    expect(reasons).toContain(PSRTrigger.SprintingWithBooster);
  });
});

it('backs away at a run with Power Reverse when it retreats', () => {
  const { session } = catalogBattle('vehicles/Sekhmet Assault Vehicle', 6);
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  const live = session.getSession();
  session.appendEvent(
    createRetreatTriggeredEvent(
      live.id,
      live.events.length,
      live.currentState.turn,
      GamePhase.Movement,
      'attacker',
      'south',
      'structural_threshold',
    ),
  );
  const from = session.getSession().events.length;
  session.runAITurn(GameSide.Player);
  expect(
    session
      .getSession()
      .events.slice(from)
      .find(({ type }) => type === GameEventType.MovementDeclared)?.payload,
  ).toMatchObject({ movementType: MovementType.Run, backward: true });
});
