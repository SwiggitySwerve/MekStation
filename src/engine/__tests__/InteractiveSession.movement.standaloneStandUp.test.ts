/**
 * Focused regression tests for Phase 2 F2 (human standalone stand-up +
 * environmentalConditions commit forwarding):
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 citations:
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`:
 *   normal stand costs 2 MP (1 MP when `runMP == 1`) and sets `hasJustStood = true`.
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79`:
 *   turns are 0 MP while `isHasJustStood()` is true.
 * - `megamek/src/megamek/common/moves/MoveStep.java:575`:
 *   `compileMove` clears `hasJustStood = false` on entering the first hex.
 * - `megamek/src/megamek/common/moves/MoveStep.java:1002`:
 *   `hasJustStood` persists across pre-move steps until cleared by hex entry.
 * - `megamek/src/megamek/common/moves/MovePath.java:1687-1701` &
 *   `MoveStep.java:2276-2285,2428-2480`:
 *   standing up is ground movement; a unit that stood up this turn cannot jump.
 */
import { describe, expect, it } from '@jest/globals';

import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameSession,
  type IHexCoordinate,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import {
  deriveMovementRangeHexForDestination,
  deriveReachableHexes,
} from '@/utils/gameplay/movement/reachable';

import { catalogTurnUnit } from '../adapters/__tests__/catalogTurnUnit.test-support';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import { applyInteractiveSessionMovement } from '../InteractiveSession.actions.movement';

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';

function createHumanMovementSession(options?: {
  readonly walkMP?: number;
  readonly runMP?: number;
  readonly jumpMP?: number;
  readonly rollSequence?: readonly number[];
  readonly isQuad?: boolean;
  readonly piloting?: number;
  readonly abilities?: readonly string[];
}): InteractiveSession {
  const walkMP = options?.walkMP ?? 4;
  const runMP = options?.runMP ?? 6;
  const jumpMP = options?.jumpMP ?? 0;
  const basePlayer = catalogTurnUnit(MARAUDER, GameSide.Player);
  const player = {
    ...basePlayer,
    id: 'p0',
    walkMP,
    runMP,
    jumpMP,
    ...(options?.isQuad
      ? {
          isQuad: true,
          mekLegProfile: 'quad' as const,
          standUpCapability: { standUpLegProfile: 'quad' as const },
        }
      : {}),
  };
  const opponent = {
    ...catalogTurnUnit(MARAUDER, GameSide.Opponent),
    id: 'o1',
  };
  const units = [player, opponent].map((unit) => ({
    id: unit.id,
    name: unit.id,
    side: unit.side,
    unitRef: unit.id,
    pilotRef: 'Veteran',
    gunnery: 4,
    piloting: options?.piloting ?? 5,
    ...(unit.id === 'p0' && options?.abilities
      ? { abilities: options.abilities }
      : {}),
  }));

  let rollIndex = 0;
  const fallbackDice = new SeededD6Roller(11);
  const d6Roller = (): number => {
    if (options?.rollSequence && rollIndex < options.rollSequence.length) {
      const value = options.rollSequence[rollIndex];
      rollIndex += 1;
      return value;
    }
    return fallbackDice.rollD6();
  };

  const session = new InteractiveSession(
    7,
    30,
    new SeededRandom(11),
    createMinimalGrid(7),
    [player],
    [opponent],
    units,
    {},
    d6Roller,
    [],
    ['elimination'],
    11,
  );
  for (
    let i = 0;
    i < 6 && session.getState().phase !== GamePhase.Movement;
    i++
  ) {
    session.advancePhase();
  }
  expect(session.getState().phase).toBe(GamePhase.Movement);
  return session;
}

function makeUnitProneFacingNorth(
  session: InteractiveSession,
  unitId: string,
): void {
  const live = session.getSession();
  session.appendEvent(
    createUnitFellEvent(
      live.id,
      live.events.length,
      live.currentState.turn,
      live.currentState.phase,
      unitId,
      0,
      Facing.North,
      0,
      undefined,
      'Test setup fall',
    ),
  );
  expect(session.getState().units[unitId].prone).toBe(true);
  expect(session.getState().units[unitId].facing).toBe(Facing.North);
}

function stepSouth(from: IHexCoordinate, count: number): IHexCoordinate {
  let cursor = from;
  for (let i = 0; i < count; i++) {
    cursor = hexNeighbor(cursor, Facing.South);
  }
  return cursor;
}

function stepNorth(from: IHexCoordinate, count: number): IHexCoordinate {
  let cursor = from;
  for (let i = 0; i < count; i++) {
    cursor = hexNeighbor(cursor, Facing.North);
  }
  return cursor;
}

function eventsAfter(
  session: InteractiveSession,
  beforeLength: number,
): readonly IGameEvent[] {
  return session.getSession().events.slice(beforeLength);
}

describe('F2: human standalone attemptStandUp retains paid MP and hasJustStood until consumed', () => {
  it('grants free pre-step turns and retains 2 MP stand cost (no double-charge, no second stand PSR) on following Walk 1 hex South', () => {
    // High rolls so stand-up PSR always succeeds (6+6=12 >= 5).
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5, 6, 6],
    });
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;

    session.attemptStandUp('p0');
    expect(session.getState().units.p0.prone).toBe(false);
    expect(
      session
        .getSession()
        .events.filter(
          (e) =>
            e.type === GameEventType.UnitStood &&
            e.turn === session.getState().turn,
        ),
    ).toHaveLength(1);

    const s1 = stepSouth(origin, 1);
    const beforeMove = session.getSession().events.length;
    session.applyMovement('p0', s1, Facing.South, MovementType.Walk, [
      origin,
      s1,
    ]);
    const added = eventsAfter(session, beforeMove);

    // Must not emit a second UnitStood or PSR.
    expect(
      added.filter((e) => e.type === GameEventType.UnitStood),
    ).toHaveLength(0);
    expect(
      added.filter((e) => e.type === GameEventType.PSRTriggered),
    ).toHaveLength(0);

    // 2 (paid stand) + 0 (free 180° turn before first step) + 1 (entry) = 3 MP.
    const declared = added.find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared).toBeDefined();
    expect((declared!.payload as IMovementDeclaredPayload).mpUsed).toBe(3);
  });

  it('allows Walk 2 hexes South (2 stand + 0 free turn + 2 entries = 4 MP <= Walk 4)', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;
    session.attemptStandUp('p0');

    const s1 = stepSouth(origin, 1);
    const s2 = stepSouth(origin, 2);
    const beforeMove = session.getSession().events.length;
    session.applyMovement('p0', s2, Facing.South, MovementType.Walk, [
      origin,
      s1,
      s2,
    ]);
    const declared = eventsAfter(session, beforeMove).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared).toBeDefined();
    expect((declared!.payload as IMovementDeclaredPayload).mpUsed).toBe(4);
  });

  it('retains paid 2 MP stand cost so Walk 3 hexes straight North (2 + 3 = 5 > Walk 4) is rejected, while Run (5 <= Run 6) succeeds at 5 MP', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;
    session.attemptStandUp('p0');

    const n1 = stepNorth(origin, 1);
    const n2 = stepNorth(origin, 2);
    const n3 = stepNorth(origin, 3);

    const beforeWalk = session.getSession().events.length;
    session.applyMovement('p0', n3, Facing.North, MovementType.Walk, [
      origin,
      n1,
      n2,
      n3,
    ]);
    const walkInvalid = eventsAfter(session, beforeWalk).find(
      (e) => e.type === GameEventType.MovementInvalid,
    );
    expect(walkInvalid).toBeDefined();
    expect(walkInvalid!.payload as IMovementInvalidPayload).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 5,
    });

    const beforeRun = session.getSession().events.length;
    session.applyMovement('p0', n3, Facing.North, MovementType.Run, [
      origin,
      n1,
      n2,
      n3,
    ]);
    const runDeclared = eventsAfter(session, beforeRun).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(runDeclared).toBeDefined();
    expect((runDeclared!.payload as IMovementDeclaredPayload).mpUsed).toBe(5);
  });

  it('clears hasJustStood after entering the first hex so a final facing change at the destination still costs turning MP (MoveStep.java:575)', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;
    session.attemptStandUp('p0');

    const s1 = stepSouth(origin, 1);
    const s2 = stepSouth(origin, 2);

    // 2 (stand) + 0 (free initial N->S) + 2 (entries) + 1 (final S->SE) = 5 MP > Walk 4.
    const beforeWalk = session.getSession().events.length;
    session.applyMovement('p0', s2, Facing.Southeast, MovementType.Walk, [
      origin,
      s1,
      s2,
    ]);
    const walkInvalid = eventsAfter(session, beforeWalk).find(
      (e) => e.type === GameEventType.MovementInvalid,
    );
    expect(walkInvalid).toBeDefined();
    expect(walkInvalid!.payload as IMovementInvalidPayload).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 5,
    });

    // Fits Run 6 at exactly 5 MP.
    const beforeRun = session.getSession().events.length;
    session.applyMovement('p0', s2, Facing.Southeast, MovementType.Run, [
      origin,
      s1,
      s2,
    ]);
    const runDeclared = eventsAfter(session, beforeRun).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(runDeclared).toBeDefined();
    expect((runDeclared!.payload as IMovementDeclaredPayload).mpUsed).toBe(5);
  });

  it('allows free in-place facing turn after standalone stand and retains paid stand cost (including runMP=1 reduced cost per GetUpStep.java:62)', () => {
    const walk2Session = createHumanMovementSession({
      walkMP: 2,
      runMP: 3,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(walk2Session, 'p0');
    const origin2 = walk2Session.getState().units.p0.position;
    walk2Session.attemptStandUp('p0');

    const beforeTurn2 = walk2Session.getSession().events.length;
    walk2Session.applyMovement('p0', origin2, Facing.South, MovementType.Walk, [
      origin2,
    ]);
    const declared2 = eventsAfter(walk2Session, beforeTurn2).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared2).toBeDefined();
    expect((declared2!.payload as IMovementDeclaredPayload).mpUsed).toBe(2);

    // runMP === 1 edge case: stand costs 1 MP (GetUpStep.java:62).
    const run1Session = createHumanMovementSession({
      walkMP: 1,
      runMP: 1,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(run1Session, 'p0');
    const origin1 = run1Session.getState().units.p0.position;
    run1Session.attemptStandUp('p0');

    const beforeTurn1 = run1Session.getSession().events.length;
    run1Session.applyMovement('p0', origin1, Facing.South, MovementType.Walk, [
      origin1,
    ]);
    const declared1 = eventsAfter(run1Session, beforeTurn1).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared1).toBeDefined();
    expect((declared1!.payload as IMovementDeclaredPayload).mpUsed).toBe(1);
  });

  it.each([0, 1])(
    'blocks a %i-hex jump after a standalone successful stand (TW p. 51)',
    (distance) => {
      const session = createHumanMovementSession({
        walkMP: 4,
        runMP: 6,
        jumpMP: 4,
        rollSequence: [6, 6, 6, 5],
      });
      makeUnitProneFacingNorth(session, 'p0');
      const origin = session.getState().units.p0.position;
      session.attemptStandUp('p0');

      const n1 = stepNorth(origin, distance);
      const beforeJump = session.getSession().events.length;
      session.applyMovement('p0', n1, Facing.North, MovementType.Jump, [
        origin,
        n1,
      ]);
      const invalid = eventsAfter(session, beforeJump).find(
        (e) => e.type === GameEventType.MovementInvalid,
      );
      expect(invalid).toBeDefined();
      expect(invalid!.payload as IMovementInvalidPayload).toMatchObject({
        reason: 'InvalidDestination',
      });
    },
  );

  it('never leaks hasJustStood or paid stand MP into the next turn Movement phase or after a second fall', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5, 6, 6, 6, 6],
    });
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;

    // Turn 1: standalone stand + walk 1 hex South (3 MP).
    session.attemptStandUp('p0');
    const s1 = stepSouth(origin, 1);
    session.applyMovement('p0', s1, Facing.South, MovementType.Walk, [
      origin,
      s1,
    ]);
    expect(session.getState().units.p0.facing).toBe(Facing.South);

    // Advance to Turn 2 Movement phase.
    const startTurn = session.getState().turn;
    for (
      let i = 0;
      i < 20 &&
      !(
        session.getState().turn > startTurn &&
        session.getState().phase === GamePhase.Movement
      );
      i++
    ) {
      session.advancePhase();
    }
    expect(session.getState().turn).toBeGreaterThan(startTurn);
    expect(session.getState().phase).toBe(GamePhase.Movement);

    // Turn 2: facing South, walking 1 hex North (180° turn) MUST charge 3 (turn) + 1 (entry) = 4 MP, NOT free turns and NOT 2 stand MP!
    const t2Origin = session.getState().units.p0.position;
    const t2North = stepNorth(t2Origin, 1);
    const beforeT2 = session.getSession().events.length;
    session.applyMovement('p0', t2North, Facing.North, MovementType.Walk, [
      t2Origin,
      t2North,
    ]);
    const t2Declared = eventsAfter(session, beforeT2).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(t2Declared).toBeDefined();
    expect((t2Declared!.payload as IMovementDeclaredPayload).mpUsed).toBe(4);
  });

  it('clears standalone stand if the unit falls again before moving and never double-charges inline stand', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5, 6, 6],
    });
    makeUnitProneFacingNorth(session, 'p0');
    session.attemptStandUp('p0');
    expect(session.getState().units.p0.prone).toBe(false);

    // Unit falls again in the same Movement phase.
    makeUnitProneFacingNorth(session, 'p0');
    const origin = session.getState().units.p0.position;
    const s1 = stepSouth(origin, 1);

    const beforeMove = session.getSession().events.length;
    session.applyMovement('p0', s1, Facing.South, MovementType.Walk, [
      origin,
      s1,
    ]);
    const declared = eventsAfter(session, beforeMove).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared).toBeDefined();
    // Single inline stand (2) + free turn (0) + 1 entry = 3 MP (never 5 MP).
    expect((declared!.payload as IMovementDeclaredPayload).mpUsed).toBe(3);
  });

  it('forwards movementCapability in standalone attemptStandUp so an intact Quad auto-stands without a PSR', () => {
    const session = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      isQuad: true,
      // Low roll would fail a PSR if one were mistakenly rolled.
      rollSequence: [2, 1, 1, 1],
    });
    makeUnitProneFacingNorth(session, 'p0');

    const beforeStand = session.getSession().events.length;
    session.attemptStandUp('p0');
    const added = eventsAfter(session, beforeStand);

    expect(
      added.filter((e) => e.type === GameEventType.PSRTriggered),
    ).toHaveLength(0);
    expect(
      added.filter((e) => e.type === GameEventType.UnitStood),
    ).toHaveLength(1);
    expect(session.getState().units.p0.prone).toBe(false);
  });

  it('ignores repeated attemptStandUp, failed PSR stand-up, locked units, and 0-MP units without leaking hasJustStood', () => {
    // 1. Failed standalone stand-up PSR: stays prone, no UnitStood.
    const failSession = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      piloting: 6,
      rollSequence: [2, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    });
    makeUnitProneFacingNorth(failSession, 'p0');
    failSession.attemptStandUp('p0');
    expect(failSession.getState().units.p0.prone).toBe(true);
    expect(
      failSession
        .getSession()
        .events.filter((e) => e.type === GameEventType.UnitStood),
    ).toHaveLength(0);

    // 2. Repeated standalone attemptStandUp is a no-op and never double-charges.
    const doubleSession = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6, 6, 5],
    });
    makeUnitProneFacingNorth(doubleSession, 'p0');
    doubleSession.attemptStandUp('p0');
    const afterFirstStand = doubleSession.getSession().events.length;
    doubleSession.attemptStandUp('p0');
    expect(eventsAfter(doubleSession, afterFirstStand)).toHaveLength(0);

    const origin = doubleSession.getState().units.p0.position;
    const s1 = stepSouth(origin, 1);
    const beforeMove = doubleSession.getSession().events.length;
    doubleSession.applyMovement('p0', s1, Facing.South, MovementType.Walk, [
      origin,
      s1,
    ]);
    const declared = eventsAfter(doubleSession, beforeMove).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect((declared!.payload as IMovementDeclaredPayload).mpUsed).toBe(3);

    // 3. 0-MP immobilized unit cannot stand via standalone attemptStandUp.
    const zeroMpSession = createHumanMovementSession({
      walkMP: 0,
      runMP: 0,
      rollSequence: [6, 6],
    });
    makeUnitProneFacingNorth(zeroMpSession, 'p0');
    const beforeZero = zeroMpSession.getSession().events.length;
    zeroMpSession.attemptStandUp('p0');
    expect(eventsAfter(zeroMpSession, beforeZero)).toHaveLength(0);
    expect(zeroMpSession.getState().units.p0.prone).toBe(true);
  });

  it('retains paid stand MP when entering hull-down after standalone stand and consumes standalone stand on goProne', () => {
    // Walk 3 biped: 2 (paid stand) + 2 (standing hull-down entry) = 4 > 3 -> rejected.
    const walk3 = createHumanMovementSession({
      walkMP: 3,
      runMP: 5,
      rollSequence: [6, 6],
    });
    makeUnitProneFacingNorth(walk3, 'p0');
    walk3.attemptStandUp('p0');
    const origin3 = walk3.getState().units.p0.position;
    const beforeHd3 = walk3.getSession().events.length;
    walk3.applyMovement(
      'p0',
      origin3,
      Facing.North,
      MovementType.Walk,
      [origin3],
      undefined,
      { hullDownEntryAttempt: true },
    );
    const invalid3 = eventsAfter(walk3, beforeHd3).find(
      (e) => e.type === GameEventType.MovementInvalid,
    );
    expect(invalid3).toBeDefined();
    expect(invalid3!.payload as IMovementInvalidPayload).toMatchObject({
      reason: 'InsufficientMP',
      mpCost: 4,
    });

    // Walk 4 biped: 2 (paid stand) + 2 (hull-down entry) = 4 <= 4 -> accepted at mpUsed 4.
    const walk4 = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6],
    });
    makeUnitProneFacingNorth(walk4, 'p0');
    walk4.attemptStandUp('p0');
    const origin4 = walk4.getState().units.p0.position;
    const beforeHd4 = walk4.getSession().events.length;
    walk4.applyMovement(
      'p0',
      origin4,
      Facing.North,
      MovementType.Walk,
      [origin4],
      undefined,
      { hullDownEntryAttempt: true },
    );
    const declared4 = eventsAfter(walk4, beforeHd4).find(
      (e) => e.type === GameEventType.MovementDeclared,
    );
    expect(declared4).toBeDefined();
    expect((declared4!.payload as IMovementDeclaredPayload).mpUsed).toBe(4);

    // goProne consumes standalone stand and locks the unit for the phase.
    const proneSession = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      rollSequence: [6, 6],
    });
    makeUnitProneFacingNorth(proneSession, 'p0');
    proneSession.attemptStandUp('p0');
    proneSession.goProne('p0');
    expect(proneSession.getState().units.p0.prone).toBe(true);
    // Attempting to stand again after goProne locked movement is a no-op.
    const beforeReStand = proneSession.getSession().events.length;
    proneSession.attemptStandUp('p0');
    expect(eventsAfter(proneSession, beforeReStand)).toHaveLength(0);
  });
});

describe('F2: applyInteractiveSessionMovement forwards real environmentalConditions and agrees with preview', () => {
  function sessionWithEnvironment(
    base: InteractiveSession,
    environmentalConditions: IEnvironmentalConditions,
  ): IGameSession {
    const live = base.getSession();
    return {
      ...live,
      config: {
        ...live.config,
        environmentalConditions,
      },
    };
  }

  it('rejects Nightwalker Run under night conditions in applyInteractiveSessionMovement matching preview', () => {
    const base = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
      abilities: ['tm_nightwalker'],
    });
    const night = createEnvironmentalConditions({ light: 'night' });
    const session = sessionWithEnvironment(base, night);
    const unit = session.currentState.units.p0;
    const n1 = stepNorth(unit.position, 1);
    const cap = base.getMovementCapability('p0')!;
    const grid = base.getGrid();

    const preview = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Run,
      grid,
      cap,
      n1,
      'normal',
      { environmentalConditions: night },
    );
    expect(preview?.reachable).toBe(false);

    const next = applyInteractiveSessionMovement({
      session,
      grid,
      movementByUnit: new Map<string, IMovementCapability>([['p0', cap]]),
      unitId: 'p0',
      to: n1,
      facing: Facing.North,
      movementType: MovementType.Run,
      path: [unit.position, n1],
    });
    const invalid = next.events
      .slice(session.events.length)
      .find((e) => e.type === GameEventType.MovementInvalid);
    expect(invalid).toBeDefined();
    expect((invalid!.payload as IMovementInvalidPayload).reason).toBe(
      'TerrainBlocked',
    );
  });

  it('charges night low-light movement penalty (+2 MP/hex) in applyInteractiveSessionMovement matching preview', () => {
    const base = createHumanMovementSession({
      walkMP: 4,
      runMP: 6,
    });
    const night = createEnvironmentalConditions({ light: 'night' });
    const session = sessionWithEnvironment(base, night);
    const unit = session.currentState.units.p0;
    const n1 = stepNorth(unit.position, 1);
    const n2 = stepNorth(unit.position, 2);
    const cap = base.getMovementCapability('p0')!;
    const grid = base.getGrid();

    // 1 clear hex at night costs 1 + 2 = 3 MP; 2 hexes costs 6 MP (> Walk 4).
    const previewN1 = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      cap,
      n1,
      'normal',
      { environmentalConditions: night },
    );
    expect(previewN1).toMatchObject({ reachable: true, mpCost: 3 });

    const commitN1 = applyInteractiveSessionMovement({
      session,
      grid,
      movementByUnit: new Map<string, IMovementCapability>([['p0', cap]]),
      unitId: 'p0',
      to: n1,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [unit.position, n1],
    });
    const declaredN1 = commitN1.events
      .slice(session.events.length)
      .find((e) => e.type === GameEventType.MovementDeclared);
    expect(declaredN1).toBeDefined();
    expect((declaredN1!.payload as IMovementDeclaredPayload).mpUsed).toBe(3);

    const commitN2 = applyInteractiveSessionMovement({
      session,
      grid,
      movementByUnit: new Map<string, IMovementCapability>([['p0', cap]]),
      unitId: 'p0',
      to: n2,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [unit.position, n1, n2],
    });
    const invalidN2 = commitN2.events
      .slice(session.events.length)
      .find((e) => e.type === GameEventType.MovementInvalid);
    expect(invalidN2).toBeDefined();
    expect((invalidN2!.payload as IMovementInvalidPayload).reason).toBe(
      'InsufficientMP',
    );
  });

  it('scales Jump MP under high gravity and strong wind identically across preview, validateCommittedMovement, and applyInteractiveSessionMovement', () => {
    const base = createHumanMovementSession({
      walkMP: 5,
      runMP: 8,
      jumpMP: 5,
    });
    // gravity 2.0: scaleJumpDistance(5, 2.0) = Math.round(5 / 2.0) = 3 MP.
    // strong wind: 5 - 2 = 3 MP.
    const conditions = [
      createEnvironmentalConditions({ gravity: 2.0 }),
      createEnvironmentalConditions({ wind: 'strong' }),
    ];

    for (const env of conditions) {
      const session = sessionWithEnvironment(base, env);
      const unit = session.currentState.units.p0;
      const cap = base.getMovementCapability('p0')!;
      const grid = createHexGrid({ radius: 6 });
      const n3 = stepNorth(unit.position, 3);
      const n4 = stepNorth(unit.position, 4);

      const preview3 = deriveMovementRangeHexForDestination(
        unit,
        MovementType.Jump,
        grid,
        cap,
        n3,
        'normal',
        { environmentalConditions: env },
      );
      const preview4 = deriveMovementRangeHexForDestination(
        unit,
        MovementType.Jump,
        grid,
        cap,
        n4,
        'normal',
        { environmentalConditions: env },
      );
      expect(preview3).toMatchObject({ reachable: true, mpCost: 3 });
      expect(preview4).toMatchObject({
        reachable: false,
        movementInvalidReason: 'InsufficientMP',
      });

      const envelope = deriveReachableHexes(
        unit,
        MovementType.Jump,
        grid,
        cap,
        'normal',
        { environmentalConditions: env },
      );
      expect(
        envelope.some(
          (hex) => hex.hex.q === n3.q && hex.hex.r === n3.r && hex.reachable,
        ),
      ).toBe(true);
      expect(
        envelope.some(
          (hex) => hex.hex.q === n4.q && hex.hex.r === n4.r && hex.reachable,
        ),
      ).toBe(false);

      const commit4 = validateCommittedMovement({
        grid,
        unit,
        to: n4,
        facing: Facing.North,
        movementType: MovementType.Jump,
        capability: cap,
        environmentalConditions: env,
      });
      expect(commit4).toMatchObject({
        valid: false,
        reason: 'InsufficientMP',
      });

      const applied4 = applyInteractiveSessionMovement({
        session,
        grid,
        movementByUnit: new Map<string, IMovementCapability>([['p0', cap]]),
        unitId: 'p0',
        to: n4,
        facing: Facing.North,
        movementType: MovementType.Jump,
      });
      const invalid4 = applied4.events
        .slice(session.events.length)
        .find((e) => e.type === GameEventType.MovementInvalid);
      expect(invalid4).toBeDefined();
      expect((invalid4!.payload as IMovementInvalidPayload).reason).toBe(
        'InsufficientMP',
      );

      const applied3 = applyInteractiveSessionMovement({
        session,
        grid,
        movementByUnit: new Map<string, IMovementCapability>([['p0', cap]]),
        unitId: 'p0',
        to: n3,
        facing: Facing.North,
        movementType: MovementType.Jump,
      });
      const declared3 = applied3.events
        .slice(session.events.length)
        .find((e) => e.type === GameEventType.MovementDeclared);
      expect(declared3).toBeDefined();
      expect((declared3!.payload as IMovementDeclaredPayload).mpUsed).toBe(3);
    }
  });
});
