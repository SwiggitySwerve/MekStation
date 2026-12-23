/**
 * Focused tests verifying polymorphic `IAIPlayer.playMovementPhase` context
 * forwarding (environmental conditions, pilot abilities, optional rules) across
 * `runMovementUnitTurn`, `SideKeyedAIPlayer`, generic `IAIPlayer` wrappers, and
 * custom non-`BotPlayer` `IAIPlayer` implementations, while the default call
 * carries only the unit, grid, capability and opponents.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Low-light environmental MP penalties & `Nightwalker` SPA relief
 *   (`isNightwalker()`): `megamek/src/megamek/common/moves/MoveStep.java:3331-3374`
 * - Water depth underwater MP cost (`TWRulesMovement = 3` vs
 *   `CoreRulesMovement / playtest2 = 2`):
 *   `megamek/src/megamek/common/moves/MoveStep.java:3448-3465`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesMovement.java:91-93`,
 *   `megamek/src/megamek/common/rules/core/CoreRulesMovement.java:98-100`
 * - `Mountaineer` SPA (`PILOT_TM_MOUNTAINEER`) elevation cost reduction
 *   (`deltaElevation - 1`): `megamek/src/megamek/common/moves/MoveStep.java:3572-3576`
 */

import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  planMovement,
  type IMovementCostContext,
} from '@/utils/gameplay/movement';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';

import type { IAILanceContext } from '../../ai/AILancePlanner';
import type { IAIAdvancedContext } from '../../ai/BotPlayerMovementDecision';
import type {
  IAIPlayer,
  IAIUnitState,
  IMovementEvent,
} from '../../ai/IAIPlayer';

import { BotPlayer } from '../../ai/BotPlayer';
import { SideKeyedAIPlayer } from '../../ai/SideKeyedAIPlayer';
import { SeededRandom } from '../../core/SeededRandom';
import { runMovementUnitTurn } from '../phases/movementUnitTurn';
import {
  createMinimalGrid,
  createMinimalUnitState,
  toAIUnitState,
} from '../SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };

function walledGrid(
  openHexes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 3,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  hexes.set(coordToKey(ORIGIN), {
    ...hexes.get(coordToKey(ORIGIN))!,
    terrain: '',
    elevation: 0,
  });
  for (const [key, patch] of Object.entries(openHexes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation: 0, ...patch });
  }
  return { ...base, hexes };
}

function makeRunnerState(
  unitId: string,
  side: GameSide,
  unitOverrides: Partial<IUnitGameState> = {},
): IGameState {
  const unit: IUnitGameState = {
    ...createMinimalUnitState(unitId, side, ORIGIN),
    facing: Facing.South,
    secondaryFacing: Facing.South,
    ...unitOverrides,
  };
  return {
    gameId: 'runner-ai-wrapper-context-test',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: { [unitId]: unit },
    turnEvents: [],
  };
}

/**
 * Generic non-`BotPlayer` wrapper delegating through the polymorphic
 * `IAIPlayer` positional contract without `instanceof` checks.
 */
class DelegatingAIWrapper implements IAIPlayer {
  readonly receivedContexts: (IMovementCostContext | undefined)[] = [];

  constructor(private readonly inner: IAIPlayer) {}

  evaluateRetreat: IAIPlayer['evaluateRetreat'] = (unit, session) =>
    this.inner.evaluateRetreat(unit, session);

  playMovementPhase: IAIPlayer['playMovementPhase'] = (
    unit,
    grid,
    capability,
    allUnits,
    lanceContext,
    advancedContext,
    movementContext,
  ) => {
    this.receivedContexts.push(movementContext);
    return this.inner.playMovementPhase(
      unit,
      grid,
      capability,
      allUnits,
      lanceContext,
      advancedContext,
      movementContext,
    );
  };

  playAttackPhase: IAIPlayer['playAttackPhase'] = (attacker, allUnits) =>
    this.inner.playAttackPhase(attacker, allUnits);

  playPhysicalAttackPhase: IAIPlayer['playPhysicalAttackPhase'] = (
    attacker,
    targets,
    options,
  ) => this.inner.playPhysicalAttackPhase(attacker, targets, options);
}

/**
 * Custom non-`BotPlayer` `IAIPlayer` that plans a walk to `targetHex` strictly
 * from the 7th positional `movementContext` argument (deliberately ignoring
 * `unit.abilities` so the test proves `movementContext` itself carries
 * `environmentalConditions`, `optionalRules`, and `pilotAbilities`).
 */
class ContextDrivenCustomAIPlayer implements IAIPlayer {
  readonly capturedContexts: (IMovementCostContext | undefined)[] = [];

  constructor(private readonly targetHex: IHexCoordinate) {}

  evaluateRetreat() {
    return null;
  }

  playMovementPhase(
    unit: IAIUnitState,
    grid: IHexGrid,
    capability: IMovementCapability,
    _allUnits?: readonly IAIUnitState[],
    _lanceContext?: IAILanceContext,
    _advancedContext?: IAIAdvancedContext,
    movementContext?: IMovementCostContext,
  ): IMovementEvent | null {
    this.capturedContexts.push(movementContext);
    const effectiveContext = movementCostContextForCapability(
      MovementType.Walk,
      capability,
      {
        environmentalConditions: movementContext?.environmentalConditions,
        optionalRules: movementContext?.optionalRules,
        pilotAbilities: movementContext?.pilotAbilities,
      },
    );
    const planned = planMovement({
      grid,
      position: {
        unitId: unit.unitId,
        coord: unit.position,
        facing: unit.facing,
        prone: unit.prone === true,
      },
      destination: this.targetHex,
      newFacing: unit.facing,
      movementType: MovementType.Walk,
      capability,
      environmentalConditions: movementContext?.environmentalConditions,
      movementContext: effectiveContext,
    });
    if (!planned.valid) {
      return null;
    }
    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: this.targetHex,
        facing: unit.facing,
        movementType: MovementType.Walk,
        mpUsed: planned.mpCost,
        heatGenerated: planned.heatGenerated,
      },
    };
  }

  playAttackPhase() {
    return null;
  }

  playPhysicalAttackPhase() {
    return null;
  }
}

function createSpyPlayer(): {
  readonly player: IAIPlayer;
  readonly playMovementSpy: jest.Mock<IAIPlayer['playMovementPhase']>;
} {
  const playMovementSpy = jest.fn<IAIPlayer['playMovementPhase']>(() => null);
  const player: IAIPlayer = {
    evaluateRetreat: () => null,
    playMovementPhase: playMovementSpy,
    playAttackPhase: () => null,
    playPhysicalAttackPhase: () => null,
  };
  return { player, playMovementSpy };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Polymorphic IAIPlayer wrapper context forwarding in runMovementUnitTurn', () => {
  it('threads Night environmentalConditions through SideKeyedAIPlayer to real wrapped BotPlayers on both sides', () => {
    const grid = createMinimalGrid(4);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 4, jumpMP: 0 };
    const nightEnv = createEnvironmentalConditions({ light: 'night' });

    for (const [unitId, side] of [
      ['player-1', GameSide.Player],
      ['opponent-1', GameSide.Opponent],
    ] as const) {
      for (const seed of [1, 7, 19, 42]) {
        const state = makeRunnerState(unitId, side);
        const events: IGameEvent[] = [];
        const wrapped = new SideKeyedAIPlayer(
          new BotPlayer(new SeededRandom(seed)),
          new BotPlayer(new SeededRandom(seed)),
        );

        runMovementUnitTurn({
          currentState: state,
          unitId,
          botPlayer: wrapped,
          grid,
          events,
          gameId: state.gameId,
          movementCapabilitiesByUnit: new Map([[unitId, walk4]]),
          environmentalConditions: nightEnv,
          d6Roller: () => 6,
        });

        expect(events).toHaveLength(1);
        expect(events[0].type).toBe(GameEventType.MovementDeclared);
        expect(
          (events[0].payload as IMovementDeclaredPayload).mpUsed,
        ).toBeLessThanOrEqual(4);
      }
    }
  });

  it('threads optionalRules=["playtest2"] through SideKeyedAIPlayer to real wrapped BotPlayers on both sides', () => {
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const grid = walledGrid({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };

    for (const [unitId, side] of [
      ['player-1', GameSide.Player],
      ['opponent-1', GameSide.Opponent],
    ] as const) {
      // Without playtest2: depth-2 water costs 1 + 3 = 4 MP > 3 MP -> no move.
      const withoutEvents: IGameEvent[] = [];
      runMovementUnitTurn({
        currentState: makeRunnerState(unitId, side),
        unitId,
        botPlayer: new SideKeyedAIPlayer(
          new BotPlayer(new SeededRandom(5)),
          new BotPlayer(new SeededRandom(5)),
        ),
        grid,
        events: withoutEvents,
        gameId: 'without-playtest2',
        movementCapabilitiesByUnit: new Map([[unitId, walk3]]),
        d6Roller: () => 6,
      });
      expect(withoutEvents).toHaveLength(0);

      // With playtest2: depth-2 water costs 1 + 2 = 3 MP <= 3 MP -> commits S1.
      const withEvents: IGameEvent[] = [];
      runMovementUnitTurn({
        currentState: makeRunnerState(unitId, side),
        unitId,
        botPlayer: new SideKeyedAIPlayer(
          new BotPlayer(new SeededRandom(5)),
          new BotPlayer(new SeededRandom(5)),
        ),
        grid,
        events: withEvents,
        gameId: 'with-playtest2',
        movementCapabilitiesByUnit: new Map([[unitId, walk3]]),
        optionalRules: ['playtest2'],
        d6Roller: () => 6,
      });
      const declared = withEvents.filter(
        (e) => e.type === GameEventType.MovementDeclared,
      );
      const invalid = withEvents.filter(
        (e) => e.type === GameEventType.MovementInvalid,
      );
      expect(invalid).toHaveLength(0);
      expect(declared).toHaveLength(1);
      expect(declared[0].payload).toMatchObject({
        to: S1,
        facing: Facing.South,
        mpUsed: 3,
      });
    }
  });

  it('forwards environmentalConditions, optionalRules, and pilotAbilities through an arbitrary non-BotPlayer wrapper', () => {
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const grid = walledGrid({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };
    const nightEnv = createEnvironmentalConditions({ light: 'night' });
    const wrapper = new DelegatingAIWrapper(new BotPlayer(new SeededRandom(5)));
    const events: IGameEvent[] = [];

    runMovementUnitTurn({
      currentState: makeRunnerState('player-1', GameSide.Player, {
        abilities: ['tm_nightwalker'],
      }),
      unitId: 'player-1',
      botPlayer: wrapper,
      grid,
      events,
      gameId: 'generic-wrapper',
      movementCapabilitiesByUnit: new Map([['player-1', walk3]]),
      environmentalConditions: nightEnv,
      optionalRules: ['playtest2'],
      d6Roller: () => 6,
    });

    expect(wrapper.receivedContexts).toEqual([
      {
        environmentalConditions: nightEnv,
        optionalRules: ['playtest2'],
        pilotAbilities: ['tm_nightwalker'],
      },
    ]);
    const declared = events.filter(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    const invalid = events.filter(
      (e) => e.type === GameEventType.MovementInvalid,
    );
    expect(invalid).toHaveLength(0);
    expect(declared).toHaveLength(1);
    expect(declared[0].payload).toMatchObject({
      to: S1,
      mpUsed: 3,
    });
  });

  it('forwards pilotAbilities, environmentalConditions, and optionalRules to a custom IAIPlayer (direct and SideKeyedAIPlayer-wrapped)', () => {
    // 1. pilotAbilities alone (Mountaineer: +2 elevation reduced to +1 MP -> 2 MP total).
    const cliffGrid = walledGrid({
      [coordToKey(S1)]: { terrain: '', elevation: 2 },
    });
    const walk2: IMovementCapability = { walkMP: 2, runMP: 2, jumpMP: 0 };
    const mountaineerAI = new ContextDrivenCustomAIPlayer(S1);
    const mountaineerEvents: IGameEvent[] = [];

    runMovementUnitTurn({
      currentState: makeRunnerState('player-1', GameSide.Player, {
        abilities: ['tm_mountaineer'],
      }),
      unitId: 'player-1',
      botPlayer: mountaineerAI,
      grid: cliffGrid,
      events: mountaineerEvents,
      gameId: 'custom-mountaineer',
      movementCapabilitiesByUnit: new Map([['player-1', walk2]]),
      d6Roller: () => 6,
    });

    expect(mountaineerAI.capturedContexts).toEqual([
      { pilotAbilities: ['tm_mountaineer'] },
    ]);
    expect(mountaineerEvents).toHaveLength(1);
    expect(mountaineerEvents[0].type).toBe(GameEventType.MovementDeclared);
    expect(mountaineerEvents[0].payload).toMatchObject({
      to: S1,
      mpUsed: 2,
    });

    // 2. Combined Night + Nightwalker + playtest2 through SideKeyedAIPlayer to opponent custom AI.
    const water2 = JSON.stringify([{ type: 'water', level: 2 }]);
    const waterGrid = walledGrid({
      [coordToKey(S1)]: { terrain: water2, elevation: 0 },
    });
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };
    const nightEnv = createEnvironmentalConditions({ light: 'night' });
    const sideAAI = new ContextDrivenCustomAIPlayer(S1);
    const sideBAI = new ContextDrivenCustomAIPlayer(S1);
    const combinedEvents: IGameEvent[] = [];

    runMovementUnitTurn({
      currentState: makeRunnerState('opponent-1', GameSide.Opponent, {
        abilities: ['tm_nightwalker'],
      }),
      unitId: 'opponent-1',
      botPlayer: new SideKeyedAIPlayer(sideAAI, sideBAI),
      grid: waterGrid,
      events: combinedEvents,
      gameId: 'custom-side-keyed-combined',
      movementCapabilitiesByUnit: new Map([['opponent-1', walk3]]),
      environmentalConditions: nightEnv,
      optionalRules: ['playtest2'],
      d6Roller: () => 6,
    });

    expect(sideAAI.capturedContexts).toHaveLength(0);
    expect(sideBAI.capturedContexts).toEqual([
      {
        environmentalConditions: nightEnv,
        optionalRules: ['playtest2'],
        pilotAbilities: ['tm_nightwalker'],
      },
    ]);
    const combinedDeclared = combinedEvents.filter(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    const combinedInvalid = combinedEvents.filter(
      (e) => e.type === GameEventType.MovementInvalid,
    );
    expect(combinedInvalid).toHaveLength(0);
    expect(combinedDeclared).toHaveLength(1);
    expect(combinedDeclared[0].payload).toMatchObject({
      to: S1,
      mpUsed: 3,
    });
  });
});

describe('SideKeyedAIPlayer positional forwarding and default call-shape preservation', () => {
  it('forwards exact positional arguments (3 through 7 args) without adding trailing undefined arguments', () => {
    const grid = createMinimalGrid(2);
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const playerUnit = toAIUnitState(
      createMinimalUnitState('player-1', GameSide.Player, ORIGIN),
    );
    const opponentUnit = toAIUnitState(
      createMinimalUnitState('opponent-1', GameSide.Opponent, S1),
    );
    const allUnits = [playerUnit, opponentUnit];
    const lanceContext = {
      plan: {
        threatMap: [],
        fireAssignment: { assignments: new Map() },
        lanceCentroid: ORIGIN,
      },
      lancemates: [playerUnit],
    } as unknown as IAILanceContext;
    const advancedContext = {
      movingUnitTeamId: 'player',
      ewState: {},
    } as unknown as IAIAdvancedContext;
    const movementContext: IMovementCostContext = {
      environmentalConditions: createEnvironmentalConditions({
        light: 'night',
      }),
      optionalRules: ['playtest2'],
      pilotAbilities: ['tm_nightwalker'],
    };

    const sideA = createSpyPlayer();
    const sideB = createSpyPlayer();
    const wrapper = new SideKeyedAIPlayer(sideA.player, sideB.player);

    // 3 args -> exact 3 args forwarded.
    wrapper.playMovementPhase(playerUnit, grid, capability);
    expect(sideA.playMovementSpy).toHaveBeenCalledTimes(1);
    expect(sideA.playMovementSpy.mock.calls[0]).toEqual([
      playerUnit,
      grid,
      capability,
    ]);
    expect(sideA.playMovementSpy.mock.calls[0]).toHaveLength(3);

    // 4 args -> exact 4 args forwarded.
    wrapper.playMovementPhase(playerUnit, grid, capability, allUnits);
    expect(sideA.playMovementSpy.mock.calls[1]).toEqual([
      playerUnit,
      grid,
      capability,
      allUnits,
    ]);
    expect(sideA.playMovementSpy.mock.calls[1]).toHaveLength(4);

    // 5 args -> exact 5 args forwarded.
    wrapper.playMovementPhase(
      playerUnit,
      grid,
      capability,
      undefined,
      lanceContext,
    );
    expect(sideA.playMovementSpy.mock.calls[2]).toEqual([
      playerUnit,
      grid,
      capability,
      undefined,
      lanceContext,
    ]);
    expect(sideA.playMovementSpy.mock.calls[2]).toHaveLength(5);

    // 6 args -> exact 6 args forwarded.
    wrapper.playMovementPhase(
      playerUnit,
      grid,
      capability,
      undefined,
      undefined,
      advancedContext,
    );
    expect(sideA.playMovementSpy.mock.calls[3]).toEqual([
      playerUnit,
      grid,
      capability,
      undefined,
      undefined,
      advancedContext,
    ]);
    expect(sideA.playMovementSpy.mock.calls[3]).toHaveLength(6);

    // 7 args -> exact 7 args forwarded to side B for opponent-1.
    wrapper.playMovementPhase(
      opponentUnit,
      grid,
      capability,
      allUnits,
      lanceContext,
      advancedContext,
      movementContext,
    );
    expect(sideB.playMovementSpy).toHaveBeenCalledTimes(1);
    expect(sideB.playMovementSpy.mock.calls[0]).toEqual([
      opponentUnit,
      grid,
      capability,
      allUnits,
      lanceContext,
      advancedContext,
      movementContext,
    ]);
    expect(sideB.playMovementSpy.mock.calls[0]).toHaveLength(7);
  });

  it('adds only the opponents to the playMovementPhase call under default config and empty rule/ability arrays', () => {
    const grid = createMinimalGrid(3);
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    const cases: readonly {
      readonly label: string;
      readonly optionalRules?: readonly string[];
      readonly abilities?: readonly string[];
    }[] = [
      { label: 'omitted optionalRules and abilities' },
      {
        label: 'empty optionalRules and abilities arrays',
        optionalRules: [],
        abilities: [],
      },
    ];

    for (const testCase of cases) {
      const direct = createSpyPlayer();
      const state = makeRunnerState('player-1', GameSide.Player, {
        ...(testCase.abilities !== undefined
          ? { abilities: testCase.abilities }
          : {}),
      });
      runMovementUnitTurn({
        currentState: state,
        unitId: 'player-1',
        botPlayer: direct.player,
        grid,
        events: [],
        gameId: `default-direct-${testCase.label}`,
        movementCapabilitiesByUnit: new Map([['player-1', capability]]),
        optionalRules: testCase.optionalRules,
        d6Roller: () => 6,
      });
      expect(direct.playMovementSpy).toHaveBeenCalledTimes(1);
      expect(direct.playMovementSpy.mock.calls[0]).toHaveLength(4);

      const bot = new BotPlayer(new SeededRandom(7));
      const botSpy = jest.spyOn(bot, 'playMovementPhase');
      runMovementUnitTurn({
        currentState: state,
        unitId: 'player-1',
        botPlayer: bot,
        grid,
        events: [],
        gameId: `default-bot-${testCase.label}`,
        movementCapabilitiesByUnit: new Map([['player-1', capability]]),
        optionalRules: testCase.optionalRules,
        d6Roller: () => 6,
      });
      expect(botSpy).toHaveBeenCalledTimes(1);
      expect(botSpy.mock.calls[0]).toHaveLength(4);
      botSpy.mockRestore();

      const sideA = createSpyPlayer();
      const sideB = createSpyPlayer();
      const sideKeyed = new SideKeyedAIPlayer(sideA.player, sideB.player);
      runMovementUnitTurn({
        currentState: state,
        unitId: 'player-1',
        botPlayer: sideKeyed,
        grid,
        events: [],
        gameId: `default-side-keyed-${testCase.label}`,
        movementCapabilitiesByUnit: new Map([['player-1', capability]]),
        optionalRules: testCase.optionalRules,
        d6Roller: () => 6,
      });
      expect(sideA.playMovementSpy).toHaveBeenCalledTimes(1);
      expect(sideA.playMovementSpy.mock.calls[0]).toHaveLength(4);
      expect(sideB.playMovementSpy).not.toHaveBeenCalled();
    }
  });
});
