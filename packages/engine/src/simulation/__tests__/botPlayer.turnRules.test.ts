/**
 * Focused tests bridging combat unit state (`IUnitGameState`) through
 * `toAIUnitState` (`SimulationRunnerSupport.ts`), `IAIUnitState`,
 * `BotPlayer.playMovementPhase`, `MoveAI.getValidMoves`, and
 * `MoveAI.movement.ts` (`getValidMoveCandidates`) for:
 * - Tripod leg integrity (`isTripod`, `destroyedLocations`, `groundTurnRulesForUnit`)
 * - Standing-up / hull-down exit costs and `startsAfterStanding`
 *   (`getStandingCost`, `getHullDownExitCost`, `hasJustStood`)
 * - Unit-family turn context (`turnsAreFree`, Mek vs tracked vehicle hull-down)
 * - Unchanged default biped controls
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Free turns (BA / ConvInfantry without active field artillery) &
 *   `hasJustStood`: `megamek/src/megamek/common/moves/TurnStep.java:76-79`,
 *   `megamek/src/megamek/common/units/ConvInfantry.java:2148-2150`
 * - Tripod consecutive turns & leg integrity:
 *   `megamek/src/megamek/common/moves/TurnStep.java:90-96`,
 *   `megamek/src/megamek/common/units/Mek.java:1397-1404`
 * - Standing up (`GET_UP` / `CAREFUL_STAND`) cost & `hasJustStood`:
 *   `megamek/src/megamek/common/moves/GetUpStep.java:62-63`,
 *   `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`
 * - `hasJustStood` preserved across turns, cleared on hex entry:
 *   `megamek/src/megamek/common/moves/MoveStep.java:1002`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575`
 * - Tanks drive out of hull-down without `GET_UP`; Meks must stand:
 *   `megamek/src/megamek/common/moves/MoveStep.java:2441-2446`
 */

import { describe, expect, it } from '@jest/globals';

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
  type IUnitPosition,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  groundTurnRulesForUnit,
  validateMovement,
} from '@/utils/gameplay/movement';

import { BotPlayer } from '../ai/BotPlayer';
import { resolveAIMoveTurnOptions } from '../ai/BotPlayerMovementDecision';
import { MoveAI } from '../ai/MoveAI';
import { getValidMoveCandidates } from '../ai/MoveAI.movement';
import { DEFAULT_BEHAVIOR, type IAIUnitState } from '../ai/types';
import { SeededRandom } from '../core/SeededRandom';
import { runMovementUnitTurn } from '../runner/phases/movementUnitTurn';
import {
  createMinimalGrid,
  createMinimalUnitState,
  toAIUnitState,
} from '../runner/SimulationRunnerSupport';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const S2: IHexCoordinate = { q: 0, r: 2 };
const SE1: IHexCoordinate = { q: 1, r: 0 };
const S1_SE: IHexCoordinate = { q: 1, r: 1 };

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    ...createMinimalUnitState('unit-1', GameSide.Player, ORIGIN),
    facing: Facing.North,
    secondaryFacing: Facing.North,
    ...overrides,
  };
}

function positionOf(unit: IAIUnitState): IUnitPosition {
  return {
    unitId: unit.unitId,
    coord: unit.position,
    facing: unit.facing,
    prone: unit.prone === true,
  };
}

/**
 * Grid walled off with elevation-5 cliffs everywhere except `ORIGIN` and the
 * explicitly opened coordinates (each at the specified elevation).
 */
function openOnlyGrid(
  openHexes: readonly {
    readonly coord: IHexCoordinate;
    readonly elevation?: number;
  }[],
  radius = 4,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate, elevation: number): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation });
  };
  open(ORIGIN, 0);
  for (const entry of openHexes) {
    open(entry.coord, entry.elevation ?? 0);
  }
  return { ...base, hexes };
}

/**
 * Two-corridor map from `ORIGIN` (facing North) to `S2`:
 * - Route S: `(0,0) -> (0,1)[elev 1] -> (0,2)[elev 0]` = 4 entry MP, 1 turn run (N->S).
 * - Route E: `(0,0) -> (1,0) -> (1,1) -> (0,2)` = 3 entry MP, 3 separate turns (N->SE, SE->S, S->SW).
 */
function twoCorridorGrid(): IHexGrid {
  return openOnlyGrid([
    { coord: S1, elevation: 1 },
    { coord: S2, elevation: 0 },
    { coord: SE1, elevation: 0 },
    { coord: S1_SE, elevation: 0 },
  ]);
}

function runnerStateFor(unit: IUnitGameState): IGameState {
  return {
    gameId: 'bot-turn-rules-test',
    status: GameStatus.Active,
    turnEvents: [],
    turn: 1,
    phase: GamePhase.Movement,
    activationIndex: 0,
    units: {
      [unit.id]: unit,
    },
  };
}

describe('toAIUnitState combat turn/posture bridge', () => {
  it('propagates isTripod, destroyedLocations, hullDown, and prone from IUnitGameState', () => {
    const unit = makeUnit({
      isTripod: true,
      destroyedLocations: ['center_leg'],
      hullDown: true,
      prone: true,
    });

    const aiState = toAIUnitState(unit);

    expect(aiState.isTripod).toBe(true);
    expect(aiState.destroyedLocations).toEqual(['center_leg']);
    expect(aiState.hullDown).toBe(true);
    expect(aiState.prone).toBe(true);
  });

  it('keeps default standing undamaged biped AI snapshots free of tripod/hull-down flags', () => {
    const unit = makeUnit();
    const aiState = toAIUnitState(unit);

    expect(aiState.prone).toBe(false);
    expect(aiState.isTripod).toBeUndefined();
    expect(aiState.hullDown).toBeUndefined();
    expect(aiState.destroyedLocations).toBeUndefined();
    expect(
      resolveAIMoveTurnOptions(
        aiState,
        { walkMP: 4, runMP: 6, jumpMP: 0 },
        MovementType.Walk,
      ),
    ).toBeUndefined();
  });
});

describe('Tripod leg integrity through BotPlayer and MoveAI', () => {
  it('lets an intact TripodMek reach S(1) at Walk 2 through BotPlayer and runMovementUnitTurn', () => {
    const grid = openOnlyGrid([{ coord: S1 }]);
    const walk2: IMovementCapability = { walkMP: 2, runMP: 2, jumpMP: 0 };
    const unit = makeUnit({ isTripod: true });
    const aiUnit = toAIUnitState(unit);

    const bot = new BotPlayer(new SeededRandom(7));
    const event = bot.playMovementPhase(aiUnit, grid, walk2);

    expect(event).not.toBeNull();
    expect(event?.payload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 2,
    });

    // Non-leg destroyed location must NOT strip tripod consecutive-turn discount (Mek.java:1399).
    const armDamagedAi = toAIUnitState(
      makeUnit({ isTripod: true, destroyedLocations: ['left_arm'] }),
    );
    const armDamagedEvent = new BotPlayer(
      new SeededRandom(7),
    ).playMovementPhase(armDamagedAi, grid, walk2);
    expect(armDamagedEvent?.payload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 2,
    });

    // End-to-end through runMovementUnitTurn with real BotPlayer: accepted, never MovementInvalid.
    const events: IGameEvent[] = [];
    runMovementUnitTurn({
      currentState: runnerStateFor(unit),
      unitId: unit.id,
      botPlayer: new BotPlayer(new SeededRandom(7)),
      grid,
      events,
      gameId: 'bot-turn-rules-test',
      movementCapabilitiesByUnit: new Map([[unit.id, walk2]]),
      d6Roller: () => 4,
    });
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe(GameEventType.MovementDeclared);
    expect(events[0].payload as IMovementDeclaredPayload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 2,
    });
  });

  it('strips tripod consecutive-turn discount when any leg is destroyed (center_leg, left_leg, right_leg)', () => {
    const grid = openOnlyGrid([{ coord: S1 }]);
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };

    for (const destroyedLeg of ['center_leg', 'left_leg', 'right_leg']) {
      const unit = makeUnit({
        isTripod: true,
        destroyedLocations: [destroyedLeg],
      });
      const aiUnit = toAIUnitState(unit);
      const event = new BotPlayer(new SeededRandom(11)).playMovementPhase(
        aiUnit,
        grid,
        walk3,
      );
      // 3 turns + 1 entry = 4 MP > Walk 3: no legal non-stationary move.
      expect(event).toBeNull();
    }
  });

  it('routes an intact TripodMek over the 5 MP turn-aware hill corridor via MoveAI.getValidMoves', () => {
    const grid = twoCorridorGrid();
    const walk5: IMovementCapability = { walkMP: 5, runMP: 5, jumpMP: 0 };
    const intactAi = toAIUnitState(makeUnit({ isTripod: true }));
    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);

    const moves = moveAI.getValidMoves(
      grid,
      positionOf(intactAi),
      MovementType.Walk,
      walk5,
      undefined,
      resolveAIMoveTurnOptions(intactAi, walk5, MovementType.Walk),
    );
    expect(
      moves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 5 });

    // Control: damaged-leg tripod cannot reach S(2) at Walk 5 (needs 7 MP).
    const damagedAi = toAIUnitState(
      makeUnit({ isTripod: true, destroyedLocations: ['center_leg'] }),
    );
    const damagedMoves = moveAI.getValidMoves(
      grid,
      positionOf(damagedAi),
      MovementType.Walk,
      walk5,
      undefined,
      resolveAIMoveTurnOptions(damagedAi, walk5, MovementType.Walk),
    );
    expect(
      damagedMoves.find(
        (m) => m.destination.q === S2.q && m.destination.r === S2.r,
      ),
    ).toBeUndefined();
  });
});

describe('Hull-down exit, prone stand-up, and hasJustStood through BotPlayer and MoveAI', () => {
  it('prices Mek hull-down exit (2 MP + free initial turns, paid final turns) in BotPlayer and agrees with runMovementUnitTurn', () => {
    const grid = openOnlyGrid([{ coord: S1 }]);
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };
    const unit = makeUnit({ hullDown: true });
    const aiUnit = toAIUnitState(unit);

    // 2 MP exit + 0 free initial turn (N->S) + 1 MP entry = 3 MP; any non-South facing costs >= 4 MP.
    const event = new BotPlayer(new SeededRandom(13)).playMovementPhase(
      aiUnit,
      grid,
      walk3,
    );
    expect(event).not.toBeNull();
    expect(event?.payload).toMatchObject({
      to: S1,
      facing: Facing.South,
      mpUsed: 3,
    });

    // End-to-end through runMovementUnitTurn with real BotPlayer on a clear map:
    // every candidate BotPlayer can choose MUST be accepted (never MovementInvalid).
    const clearGrid = createMinimalGrid(4);
    for (const seed of [1, 7, 19, 42, 99]) {
      const events: IGameEvent[] = [];
      runMovementUnitTurn({
        currentState: runnerStateFor(unit),
        unitId: unit.id,
        botPlayer: new BotPlayer(new SeededRandom(seed)),
        grid: clearGrid,
        events,
        gameId: 'bot-turn-rules-test',
        movementCapabilitiesByUnit: new Map([[unit.id, walk3]]),
        d6Roller: () => 4,
      });
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(GameEventType.MovementDeclared);
      expect(
        (events[0].payload as IMovementDeclaredPayload).mpUsed,
      ).toBeLessThanOrEqual(3);
    }

    // Verify exact MoveAI candidate agreement on clear grid at Walk 3:
    // S(2) excluded (2 + 2 = 4 > 3), S(1) ending SE excluded (2 + 0 + 1 + 1 = 4 > 3).
    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);
    const candidates = moveAI.getValidMoves(
      clearGrid,
      positionOf(aiUnit),
      MovementType.Walk,
      walk3,
      undefined,
      resolveAIMoveTurnOptions(aiUnit, walk3, MovementType.Walk),
    );
    expect(
      candidates.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 3 });
    expect(
      candidates.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.Southeast,
      ),
    ).toBeUndefined();
    expect(
      candidates.find(
        (m) => m.destination.q === S2.q && m.destination.r === S2.r,
      ),
    ).toBeUndefined();

    // Every candidate's mpCost equals 2 (hull-down exit) + validateMovement(startsAfterStanding: true).mpCost.
    for (const candidate of candidates) {
      const validation = validateMovement({
        grid: clearGrid,
        position: positionOf(aiUnit),
        destination: candidate.destination,
        newFacing: candidate.facing,
        movementType: MovementType.Walk,
        capability: walk3,
        startsAfterStanding: true,
      });
      expect(validation.valid).toBe(true);
      expect(candidate.mpCost).toBe(2 + validation.mpCost);
    }
  });

  it('respects Walk 2 hull-down exhaustion, runMP===1 reduced 1-MP exit, and Walk 6 turn-aware corridor', () => {
    const clearGrid = createMinimalGrid(3);
    const hullDownAi = toAIUnitState(makeUnit({ hullDown: true }));
    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);

    // Walk 2: 2 MP exit leaves 0 MP -> only 6 in-place facings at 2 MP; BotPlayer returns null.
    const walk2: IMovementCapability = { walkMP: 2, runMP: 2, jumpMP: 0 };
    const walk2Moves = moveAI.getValidMoves(
      clearGrid,
      positionOf(hullDownAi),
      MovementType.Walk,
      walk2,
      undefined,
      resolveAIMoveTurnOptions(hullDownAi, walk2, MovementType.Walk),
    );
    expect(walk2Moves).toHaveLength(6);
    expect(
      walk2Moves.every(
        (m) => m.destination.q === 0 && m.destination.r === 0 && m.mpCost === 2,
      ),
    ).toBe(true);
    expect(
      new BotPlayer(new SeededRandom(5)).playMovementPhase(
        hullDownAi,
        clearGrid,
        walk2,
      ),
    ).toBeNull();

    // runMP === 1 reduced standing cost (GetUpStep.java:62): exit costs 1 MP, not 2 MP.
    const walk1Run1: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };
    const run1Moves = moveAI.getValidMoves(
      clearGrid,
      positionOf(hullDownAi),
      MovementType.Walk,
      walk1Run1,
      undefined,
      resolveAIMoveTurnOptions(hullDownAi, walk1Run1, MovementType.Walk),
    );
    expect(run1Moves).toHaveLength(6);
    expect(run1Moves.every((m) => m.mpCost === 1)).toBe(true);

    // Two-corridor grid at Walk 6: 2 exit + 4 Route S (0 free initial turn) = 6 MP <= 6.
    const walk6: IMovementCapability = { walkMP: 6, runMP: 6, jumpMP: 0 };
    const corridorMoves = moveAI.getValidMoves(
      twoCorridorGrid(),
      positionOf(hullDownAi),
      MovementType.Walk,
      walk6,
      undefined,
      resolveAIMoveTurnOptions(hullDownAi, walk6, MovementType.Walk),
    );
    expect(
      corridorMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 6 });
  });

  it('denies hull-down exit cost and free turns to tracked vehicles (MoveStep.java:2441-2444)', () => {
    const tankWalk2: IMovementCapability = {
      walkMP: 2,
      runMP: 2,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
    };
    const hullDownTank = toAIUnitState(
      makeUnit({ unitType: 'Vehicle', hullDown: true }),
    );

    // SE(1) forwards takes 2 turns + 1 entry = 3 MP > Walk 2, as a tank does not
    // GET_UP from hull-down. Backwards it pays 1 turn + 1 entry.
    expect(
      new BotPlayer(new SeededRandom(3)).playMovementPhase(
        hullDownTank,
        openOnlyGrid([{ coord: SE1 }]),
        tankWalk2,
      )?.payload,
    ).toMatchObject({ to: SE1, backward: true, mpUsed: 2 });

    // Forward N(1) costs only 1 MP (0 exit cost, not 2 + 1 = 3 > 2!).
    const forward = new BotPlayer(new SeededRandom(3)).playMovementPhase(
      hullDownTank,
      openOnlyGrid([{ coord: N1 }]),
      tankWalk2,
    );
    expect(forward?.payload).toMatchObject({
      to: N1,
      facing: Facing.North,
      mpUsed: 1,
    });
  });

  it.each([
    [2, 2],
    [0.5, 8],
  ])(
    'generates jumps within the gravity-adjusted budget at %fg',
    (gravity, expected) => {
      const moves = new MoveAI(DEFAULT_BEHAVIOR).getValidMoves(
        createMinimalGrid(9),
        positionOf(toAIUnitState(makeUnit())),
        MovementType.Jump,
        { walkMP: 4, runMP: 6, jumpMP: 4 },
        { environmentalConditions: createEnvironmentalConditions({ gravity }) },
      );
      const jumpEntries = moves.filter(
        ({ destination }) => destination.q === 0 && destination.r < 0,
      );
      expect(
        -Math.min(...jumpEntries.map(({ destination }) => destination.r)),
      ).toBe(expected);
    },
  );

  it('uses a ground move even on a jump roll after standing or while prone or hull-down', () => {
    const grid = openOnlyGrid([{ coord: N1 }]);
    const capability = { walkMP: 3, runMP: 3, jumpMP: 2 };
    const unit = toAIUnitState(makeUnit());
    const choose = (candidate: IAIUnitState) =>
      new BotPlayer(new SeededRandom(7)).playMovementPhase(
        candidate,
        grid,
        capability,
      );
    expect(choose(unit)?.payload.movementType).toBe(MovementType.Jump);
    for (const posture of [
      { hasJustStood: true },
      { hullDown: true },
      { prone: true },
    ]) {
      expect(choose({ ...unit, ...posture })?.payload).toMatchObject({
        to: N1,
        movementType: MovementType.Run,
        mpUsed: 3,
      });
    }
  });

  it('prices prone stand-up (without double-counting hullDown) and retains spent MP after a successful stand', () => {
    const clearGrid = createMinimalGrid(4);
    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 4, jumpMP: 0 };

    // Prone Mek (even if hullDown is also set): single 2-MP stand-up + free initial turns.
    const proneAi = toAIUnitState(makeUnit({ prone: true, hullDown: true }));
    const proneMoves = moveAI.getValidMoves(
      clearGrid,
      positionOf(proneAi),
      MovementType.Walk,
      walk4,
      undefined,
      resolveAIMoveTurnOptions(proneAi, walk4, MovementType.Walk),
    );
    expect(
      proneMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 4 });
    // After entering S(2), final turn S->SE costs 1 MP -> 5 > 4 -> excluded.
    expect(
      proneMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.Southeast,
      ),
    ).toBeUndefined();
    // N(3) costs 2 + 3 = 5 > 4 -> excluded.
    expect(
      proneMoves.find((m) => m.destination.q === 0 && m.destination.r === -3),
    ).toBeUndefined();

    // UnitStood leaves two of the four MP for entry. It grants free initial turns.
    const stoodAi: IAIUnitState = {
      ...toAIUnitState(makeUnit()),
      hasJustStood: true,
    };
    const stoodMoves = moveAI.getValidMoves(
      clearGrid,
      positionOf(stoodAi),
      MovementType.Walk,
      walk4,
      undefined,
      resolveAIMoveTurnOptions(stoodAi, walk4, MovementType.Walk),
    );
    expect(
      stoodMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 4 });
    expect(
      stoodMoves.find(
        (m) =>
          m.destination.q === S2.q &&
          m.destination.r === S2.r &&
          m.facing === Facing.Southeast,
      ),
    ).toBeUndefined();
  });

  it('combines hull-down free initial turns with intact tripod consecutive final turns after hex entry', () => {
    const clearGrid = createMinimalGrid(3);
    const walk4: IMovementCapability = { walkMP: 4, runMP: 4, jumpMP: 0 };
    const moveAI = new MoveAI(DEFAULT_BEHAVIOR);

    // Intact hull-down Tripod moving to S(1) ending North:
    // 2 (hull-down exit) + 0 (free initial N->S) + 1 (entry) + 1 (tripod consecutive S->N) = 4 MP <= 4.
    const intactTripod = toAIUnitState(
      makeUnit({ isTripod: true, hullDown: true }),
    );
    const intactMoves = moveAI.getValidMoves(
      clearGrid,
      positionOf(intactTripod),
      MovementType.Walk,
      walk4,
      undefined,
      resolveAIMoveTurnOptions(intactTripod, walk4, MovementType.Walk),
    );
    expect(
      intactMoves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.North,
      ),
    ).toMatchObject({ mpCost: 4 });

    // Damaged-leg hull-down Tripod: final S->N costs 3 MP -> total 6 MP > 4 -> excluded.
    const damagedTripod = toAIUnitState(
      makeUnit({
        isTripod: true,
        hullDown: true,
        destroyedLocations: ['right_leg'],
      }),
    );
    const damagedMoves = moveAI.getValidMoves(
      clearGrid,
      positionOf(damagedTripod),
      MovementType.Walk,
      walk4,
      undefined,
      resolveAIMoveTurnOptions(damagedTripod, walk4, MovementType.Walk),
    );
    expect(
      damagedMoves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.North,
      ),
    ).toBeUndefined();
  });
});

describe('Unit-family turn context through BotPlayer', () => {
  it('allows BattleArmor and non-artillery Infantry free turns at Walk 1, while artillery Infantry and Vehicles pay turns', () => {
    // A turn away both forwards and backwards.
    const grid = openOnlyGrid([{ coord: SE1 }]);
    const freeTurnCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    for (const unitType of ['BattleArmor', 'Infantry']) {
      const aiUnit = toAIUnitState(makeUnit({ unitType }));
      const event = new BotPlayer(new SeededRandom(17)).playMovementPhase(
        aiUnit,
        grid,
        freeTurnCap,
      );
      expect(event?.payload).toMatchObject({
        to: SE1,
        mpUsed: 1,
      });
    }

    // Field artillery (turnsAreFree absent) pays for turns but may turn one
    // hexside and still enter its one hex (MoveStep.java:2489-2494): it backs
    // into SE(1). A vehicle cannot pay for both at Walk 1.
    const payingCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
    };
    const artilleryInfantry = toAIUnitState(makeUnit({ unitType: 'Infantry' }));
    expect(
      new BotPlayer(new SeededRandom(17)).playMovementPhase(
        artilleryInfantry,
        grid,
        payingCap,
      )?.payload,
    ).toMatchObject({ to: SE1, mpUsed: 1, backward: true, facing: 5 });
    const vehicleCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementHeatProfile: 'none',
    };
    expect(
      new BotPlayer(new SeededRandom(17)).playMovementPhase(
        toAIUnitState(makeUnit({ unitType: 'Vehicle' })),
        grid,
        vehicleCap,
      ),
    ).toBeNull();

    // Unchanged default control: biped Walk 4 with omitted turnOptions equals explicit default turnRules.
    const defaultGrid = createMinimalGrid(3);
    const defaultCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const defaultUnit = makeUnit();
    const defaultPos = positionOf(toAIUnitState(defaultUnit));
    expect(
      getValidMoveCandidates(
        defaultGrid,
        defaultPos,
        MovementType.Walk,
        defaultCap,
      ),
    ).toStrictEqual(
      getValidMoveCandidates(
        defaultGrid,
        defaultPos,
        MovementType.Walk,
        defaultCap,
        undefined,
        { turnRules: groundTurnRulesForUnit(defaultUnit, defaultCap) },
      ),
    );
  });
});
