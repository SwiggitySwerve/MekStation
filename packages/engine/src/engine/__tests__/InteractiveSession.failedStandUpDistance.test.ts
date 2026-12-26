/**
 * Focused regression tests for G8: human failed stand-up events MUST stamp
 * explicit `hexesMoved: 0` so `applyMovementDeclared` does not fall back to
 * `mpUsed` and grant phantom distance / TMM to a prone Mech that moved 0 hexes.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json:12` `goalPins.megamek`):
 * - `megamek/src/megamek/common/moves/MoveStep.java:580`:
 *   `delta_distance` increments only inside `compileMove` when entering a new hex.
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`:
 *   normal stand costs 2 MP (`1 MP` when `runMP == 1`) and never enters a hex.
 * - `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`:
 *   careful stand costs `walkMP` (when `walkMP > 2`) and never enters a hex.
 * - `megamek/src/megamek/server/totalwarfare/MovePathHandler.java:1070,1234-1236,3037-3063`:
 *   a failed `GET_UP` / `CAREFUL_STAND` PSR leaves the unit prone in place with
 *   spent `mpUsed` and `delta_distance == 0`.
 * - `megamek/src/megamek/server/totalwarfare/HeatResolver.java:91-95`:
 *   `MOVE_WALK` and `MOVE_CAREFUL_STAND` generate `getWalkHeat()`.
 * - `megamek/src/megamek/common/compute/Compute.java:3055-3060,3099-3146`:
 *   `getTargetMovementModifier` reads `delta_distance`: `0` hexes = `+0` TMM,
 *   `5-6` hexes = `+2` TMM.
 */

import { describe, expect, it } from '@jest/globals';

import type { IAdaptedUnit } from '@/engine/types';

import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  PSRTrigger,
  TerrainType,
  type IGameConfig,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  type IPSRResolvedPayload,
  type IPSRTriggeredPayload,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { roll2d6, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createCriticalHitResolvedEvent,
  createRuntimeMovementStateChangedEvent,
  createUnitFellEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { InteractiveSession } from '../InteractiveSession';
import { applyInteractiveSessionMovement } from '../InteractiveSession.actions.movement';

const WATER_LEVEL_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

const WALK5_RUN8_MEK: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

function makeConfig(seed?: number): IGameConfig {
  return {
    mapRadius: 8,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
    ...(seed !== undefined ? { seed } : {}),
  };
}

function makeUnits(piloting = 6): readonly IGameUnit[] {
  const { armorByLocation, structureByLocation } = turnUnit('p');
  return [
    {
      id: 'unit-player',
      name: 'Wolverine',
      side: GameSide.Player,
      unitRef: 'wvr-6r',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting,
      tonnage: 50,
      armorByLocation,
      structureByLocation,
    },
    {
      id: 'unit-opponent',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function createProneMovementSession(options?: {
  readonly piloting?: number;
  readonly destroyedGyro?: boolean;
  readonly pendingConversionMpCost?: number;
  readonly seed?: number;
}): IGameSession {
  let session = createGameSession(
    makeConfig(options?.seed),
    makeUnits(options?.piloting ?? 6),
    {
      id: 'failed-stand-distance-session',
      createdAt: '2026-12-13T00:00:00.000Z',
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // Movement phase

  const unit = session.currentState.units['unit-player'];
  session = appendEvent(
    session,
    createUnitFellEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'unit-player',
      0,
      unit.facing,
      0,
      undefined,
      'Knocked prone before movement',
    ),
  );

  if (options?.destroyedGyro) {
    for (let hit = 0; hit < 2; hit += 1) {
      session = appendEvent(
        session,
        createCriticalHitResolvedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          GamePhase.Movement,
          'unit-player',
          'center_torso',
          hit,
          'gyro',
          'Gyro',
          'gyro_hit',
          hit === 1,
        ),
      );
    }
  }

  if (options?.pendingConversionMpCost) {
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'unit-player',
        {
          source: 'conversion_action',
          conversionStepCount: 1,
          conversionMpCost: options.pendingConversionMpCost,
        },
      ),
    );
  }

  return session;
}

function withTerrain(
  grid: IHexGrid,
  coord: IHexCoordinate,
  terrain: string,
): IHexGrid {
  const key = coordToKey(coord);
  const existing = grid.hexes.get(key);
  if (!existing) throw new Error(`Missing hex ${key}`);
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...existing, terrain });
  return { ...grid, hexes };
}

function countingDiceRoller(
  die1: number,
  die2: number,
): {
  readonly roller: DiceRoller;
  readonly count: () => number;
} {
  let calls = 0;
  return {
    roller: () => {
      calls += 1;
      let first = true;
      return roll2d6(() => {
        if (!first) return die2;
        first = false;
        return die1;
      });
    },
    count: () => calls,
  };
}

describe('G8: human failed stand-up records explicit zero hexesMoved and accurate TMM', () => {
  it('failed Careful Stand (walkMP 5) records hexesMoved: 0, mpUsed: 5, heat: 1, no terrain PSR, TMM +0, and replays identically', () => {
    const session = createProneMovementSession({ piloting: 6 });
    const unitBefore = session.currentState.units['unit-player'];
    const origin = unitBefore.position;
    const north = hexNeighbor(origin, Facing.North);
    const waterGrid = withTerrain(
      createHexGrid({ radius: 8 }),
      north,
      WATER_LEVEL_1,
    );

    // Careful Stand gives -2 modifier: piloting 6 - 2 = TN 4. Roll 1+1 = 2 < 4 fails.
    const dice = countingDiceRoller(1, 1);
    const beforeCount = session.events.length;
    const after = applyInteractiveSessionMovement({
      session,
      grid: waterGrid,
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: origin,
      facing: unitBefore.facing,
      movementType: MovementType.Walk,
      path: [origin],
      standUpMode: 'careful',
      diceRoller: dice.roller,
    });

    const emitted = after.events.slice(beforeCount);
    expect(emitted.map((event) => event.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementDeclared,
      GameEventType.MovementLocked,
      GameEventType.UnitFell,
      GameEventType.DamageApplied,
      GameEventType.PilotHit,
    ]);
    expect(emitted[0].payload as IPSRTriggeredPayload).toMatchObject({
      unitId: 'unit-player',
      reasonCode: PSRTrigger.StandingUp,
    });
    expect(emitted[1].payload as IPSRResolvedPayload).toMatchObject({
      unitId: 'unit-player',
      passed: false,
      roll: 2,
      targetNumber: 4,
      modifiers: -2,
      reasonCode: PSRTrigger.StandingUp,
    });

    const declared = emitted[2].payload as IMovementDeclaredPayload;
    expect(declared).toMatchObject({
      unitId: 'unit-player',
      from: origin,
      to: origin,
      facing: unitBefore.facing,
      movementType: MovementType.Walk,
      mpUsed: 5,
      heatGenerated: 1,
      path: [origin],
      standUpAttempt: true,
      standUpSucceeded: false,
      standUpMode: 'careful',
      hexesMoved: 0,
    });

    const moved = after.currentState.units['unit-player'];
    expect(moved).toMatchObject({
      position: origin,
      facing: unitBefore.facing,
      prone: true,
      hexesMovedThisTurn: 0,
      heat: 0,
      lockState: LockState.Locked,
    });

    // TMM must be +0 (NOT +2 from mpUsed 5).
    const target = buildWeaponAttackTargetToHitState(moved, false);
    expect(target.hexesMoved).toBe(0);
    expect(calculateTMM(target.movementType, target.hexesMoved).value).toBe(0);

    // Full event-log replay must reproduce the exact post-state and +0 TMM.
    const replayed = hydrateGameSessionFromEvents(
      after.id,
      JSON.parse(JSON.stringify(after.events)),
    );
    expect(replayed.currentState).toEqual(after.currentState);
    expect(replayed.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      0,
    );
  });

  it('failed normal Walk/Run stand-up, runMP=1 reduced cost, zero-heat profile, and destroyed-gyro auto-failure all emit explicit hexesMoved: 0', () => {
    // 1. Normal Walk attempt targeting a Water hex -> skips Water PSR, mpUsed 2, heat 1, hexesMoved 0.
    const baseSession = createProneMovementSession({ piloting: 5 });
    const origin = baseSession.currentState.units['unit-player'].position;
    const north = hexNeighbor(origin, Facing.North);
    const waterGrid = withTerrain(
      createHexGrid({ radius: 8 }),
      north,
      WATER_LEVEL_1,
    );
    const walkDice = countingDiceRoller(1, 2);
    const afterWalk = applyInteractiveSessionMovement({
      session: baseSession,
      grid: waterGrid,
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: north,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [origin, north],
      diceRoller: walkDice.roller,
    });
    const walkEmitted = afterWalk.events.slice(baseSession.events.length);
    expect(walkEmitted.map((e) => e.type)).toEqual([
      GameEventType.PSRTriggered,
      GameEventType.PSRResolved,
      GameEventType.MovementDeclared,
      GameEventType.UnitFell,
      GameEventType.DamageApplied,
      GameEventType.PilotHit,
      // MP was left to try again, but the fall knocked the pilot out.
      GameEventType.MovementLocked,
    ]);
    expect(walkEmitted[2].payload as IMovementDeclaredPayload).toMatchObject({
      from: origin,
      to: origin,
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      heatGenerated: 1,
      path: [origin],
      standUpAttempt: true,
      standUpSucceeded: false,
      standUpMode: 'normal',
      hexesMoved: 0,
    });
    expect(afterWalk.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      0,
    );

    // 2. Normal Run attempt that fails stand-up -> Walk heat (1), mpUsed 2, hexesMoved 0, TMM 0.
    const runDice = countingDiceRoller(1, 2);
    const afterRun = applyInteractiveSessionMovement({
      session: baseSession,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: north,
      facing: Facing.North,
      movementType: MovementType.Run,
      path: [origin, north],
      diceRoller: runDice.roller,
    });
    const runDeclared = afterRun.events
      .slice(baseSession.events.length)
      .find((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(runDeclared).toMatchObject({
      mpUsed: 2,
      heatGenerated: 1,
      hexesMoved: 0,
      standUpAttempt: true,
      standUpSucceeded: false,
    });
    expect(afterRun.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      0,
    );

    // 3. runMP === 1 reduced stand cost (GetUpStep.java:62) + non-heat profile -> mpUsed 1, heat 0, hexesMoved 0.
    const run1NoHeat: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementHeatProfile: 'none',
    };
    const run1Dice = countingDiceRoller(1, 1);
    const afterRun1 = applyInteractiveSessionMovement({
      session: baseSession,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([['unit-player', run1NoHeat]]),
      unitId: 'unit-player',
      to: origin,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [origin],
      diceRoller: run1Dice.roller,
    });
    const run1Declared = afterRun1.events
      .slice(baseSession.events.length)
      .find((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(run1Declared).toMatchObject({
      mpUsed: 1,
      heatGenerated: 0,
      hexesMoved: 0,
      standUpAttempt: true,
      standUpSucceeded: false,
    });
    expect(afterRun1.currentState.units['unit-player']).toMatchObject({
      hexesMovedThisTurn: 0,
      heat: 0,
      prone: true,
    });

    // 4. Destroyed gyro impossible Careful Stand -> automatic failure with 0 dice consumed, mpUsed 5, hexesMoved 0, TMM 0.
    const gyroSession = createProneMovementSession({
      piloting: 5,
      destroyedGyro: true,
    });
    const gyroOrigin = gyroSession.currentState.units['unit-player'].position;
    const zeroDice = countingDiceRoller(6, 6);
    const afterGyro = applyInteractiveSessionMovement({
      session: gyroSession,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: gyroOrigin,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [gyroOrigin],
      standUpMode: 'careful',
      diceRoller: zeroDice.roller,
    });
    expect(zeroDice.count()).toBe(0);
    const gyroEmitted = afterGyro.events.slice(gyroSession.events.length);
    expect(gyroEmitted[1].payload as IPSRResolvedPayload).toMatchObject({
      automaticFailure: true,
      passed: false,
      roll: 0,
    });
    expect(gyroEmitted[2].payload as IMovementDeclaredPayload).toMatchObject({
      mpUsed: 5,
      heatGenerated: 1,
      hexesMoved: 0,
      standUpAttempt: true,
      standUpSucceeded: false,
      standUpMode: 'careful',
    });
    const gyroTarget = buildWeaponAttackTargetToHitState(
      afterGyro.currentState.units['unit-player'],
      false,
    );
    expect(gyroTarget.hexesMoved).toBe(0);
    expect(
      calculateTMM(gyroTarget.movementType, gyroTarget.hexesMoved).value,
    ).toBe(0);
  });

  it('is a run when a change of mode and the stand cost more than the walk', () => {
    const session = createProneMovementSession({
      piloting: 6,
      pendingConversionMpCost: 4,
    });
    const origin = session.currentState.units['unit-player'].position;
    const after = applyInteractiveSessionMovement({
      session,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: origin,
      facing: Facing.North,
      movementType: MovementType.Run,
      path: [origin],
      diceRoller: countingDiceRoller(1, 1).roller,
    });
    expect(
      after.events
        .slice(session.events.length)
        .find(({ type }) => type === GameEventType.MovementDeclared)?.payload,
    ).toMatchObject({ mpUsed: 6, movementType: MovementType.Run });
  });

  it('accounts for pending conversion MP on failed stand-up while keeping hexesMoved: 0 and TMM +0', () => {
    const session = createProneMovementSession({
      piloting: 6,
      pendingConversionMpCost: 2,
    });
    const origin = session.currentState.units['unit-player'].position;
    const dice = countingDiceRoller(1, 1);

    const after = applyInteractiveSessionMovement({
      session,
      grid: createHexGrid({ radius: 8 }),
      movementByUnit: new Map([['unit-player', WALK5_RUN8_MEK]]),
      unitId: 'unit-player',
      to: origin,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [origin],
      diceRoller: dice.roller,
    });

    const declared = after.events
      .slice(session.events.length)
      .find((e) => e.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(declared).toMatchObject({
      mpUsed: 4, // 2 standing + 2 pending conversion
      conversionStepCount: 1,
      conversionMpCost: 2,
      heatGenerated: 1,
      hexesMoved: 0,
      standUpAttempt: true,
      standUpSucceeded: false,
    });
    const moved = after.currentState.units['unit-player'];
    expect(moved.hexesMovedThisTurn).toBe(0);
    expect(moved.pendingConversionMpCost).toBeUndefined();
    const target = buildWeaponAttackTargetToHitState(moved, false);
    expect(calculateTMM(target.movementType, target.hexesMoved).value).toBe(0);
  });

  it('InteractiveSession.applyMovement failed Careful Stand recovers identically via hydrateGameSessionFromEvents and fromHydratedSession', () => {
    const initial = createProneMovementSession({ piloting: 6, seed: 77 });
    const playerState = initial.currentState.units['unit-player'];
    const opponentState = initial.currentState.units['unit-opponent'];
    const adaptedPlayer: IAdaptedUnit = {
      ...playerState,
      weapons: [],
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };
    const adaptedOpponent: IAdaptedUnit = {
      ...opponentState,
      weapons: [],
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };

    const session = InteractiveSession.fromHydratedSession(initial, {
      random: new SeededRandom(77),
      d6Roller: () => 1,
      playerUnits: [adaptedPlayer],
      opponentUnits: [adaptedOpponent],
      suppressOutcomePublication: true,
    });

    const beforeCount = session.getSession().events.length;
    session.applyMovement(
      'unit-player',
      playerState.position,
      playerState.facing,
      MovementType.Walk,
      [playerState.position],
      'careful',
    );

    const live = session.getSession();
    expect(
      live.events
        .slice(beforeCount)
        .filter((event) => event.type === GameEventType.UnitFell),
    ).toHaveLength(1);
    const declared = live.events
      .slice(beforeCount)
      .find((event) => event.type === GameEventType.MovementDeclared)
      ?.payload as IMovementDeclaredPayload;
    expect(declared).toMatchObject({
      mpUsed: 5,
      heatGenerated: 1,
      hexesMoved: 0,
      standUpAttempt: true,
      standUpSucceeded: false,
      standUpMode: 'careful',
    });

    const liveUnit = live.currentState.units['unit-player'];
    expect(liveUnit).toMatchObject({
      prone: true,
      hexesMovedThisTurn: 0,
      heat: 0,
      lockState: LockState.Locked,
    });
    expect(
      calculateTMM(liveUnit.movementThisTurn, liveUnit.hexesMovedThisTurn)
        .value,
    ).toBe(0);

    // Replay & InteractiveSession cold recovery match live state identically.
    const replayed = hydrateGameSessionFromEvents(
      live.id,
      JSON.parse(JSON.stringify(live.events)),
    );
    expect(replayed.currentState).toEqual(live.currentState);

    const recovered = InteractiveSession.fromHydratedSession(replayed, {
      random: new SeededRandom(77),
      d6Roller: () => 1,
      playerUnits: [adaptedPlayer],
      opponentUnits: [adaptedOpponent],
      suppressOutcomePublication: true,
    });
    expect(recovered.getState()).toEqual(live.currentState);
    expect(recovered.getState().units['unit-player'].hexesMovedThisTurn).toBe(
      0,
    );
  });

  it('preserves historical reducer distance fallback unchanged for legacy failed stand-up events lacking hexesMoved', () => {
    let session = createProneMovementSession({ piloting: 6 });
    const unit = session.currentState.units['unit-player'];

    // Historical event emitted before G8 fix: omits `hexesMoved`.
    session = declareMovement(
      session,
      'unit-player',
      unit.position,
      unit.position,
      unit.facing,
      MovementType.Walk,
      5,
      1,
      [unit.position],
      {
        standUpAttempt: true,
        standUpSucceeded: false,
        standUpMode: 'careful',
      },
    );
    session = lockMovement(session, 'unit-player');

    const legacyEvent = [...session.events]
      .reverse()
      .find((event) => event.type === GameEventType.MovementDeclared);
    expect(legacyEvent).toBeDefined();
    expect('hexesMoved' in (legacyEvent!.payload as object)).toBe(false);

    const replayed = hydrateGameSessionFromEvents(
      session.id,
      JSON.parse(JSON.stringify(session.events)),
    );
    expect(replayed.currentState).toEqual(session.currentState);
    expect(replayed.currentState.units['unit-player'].hexesMovedThisTurn).toBe(
      5,
    );
  });
});
