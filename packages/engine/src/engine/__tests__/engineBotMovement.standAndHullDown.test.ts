/**
 * Focused regression tests for F1: authoritative AI movement handling of
 * hull-down exits and prone stand-up across `GameEngine.phases.ts`,
 * `InteractiveSession.ai.ts`, `aiAttackDeclaration.ts`,
 * `aiMovementResolution.ts`, `SimulationRunnerState.ts`, and `actionLocking.ts`.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - `GetUpStep.java:61-64`: `GET_UP` costs `runMP == 1 ? 1 : 2` and sets `hasJustStood`.
 * - `TurnStep.java:76-79`: `hasJustStood` grants free facing changes before first hex entry.
 * - `MoveStep.java:575`: `setHasJustStood(false)` on entering the first hex.
 * - `MoveStep.java:888-891`: Tanks and vehicle-mode QuadVees clear `hullDown` when moving (`distance > 0`).
 * - `MoveStep.java:2276-2285`: Jumping requires `!isProne() && !isHullDown()`.
 * - `MoveStep.java:2441-2446,3180-3182`: Meks exit hull-down via `GET_UP` (clears `hullDown` and `prone`).
 * - `MoveStep.java:2622-2633,2668-2685`, `Entity.java:9083-9102`: destroyed gyro / BipedMek destroyed leg + both arms block stand-up; intact QuadMek auto-succeeds; 1-MP Mek uses `MOVE_RUN`.
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IMovementEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';
import type {
  IGameConfig,
  IGameEvent,
  IGameSession,
  IGameState,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
  IUnitGameState,
  IUnitStoodPayload,
} from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { resolveAIMovementPostureOptions } from '@/simulation/ai/BotPlayerMovementDecision';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runMovementUnitTurn } from '@/simulation/runner/phases/movementUnitTurn';
import {
  createMinimalGrid,
  createMinimalUnitState,
} from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { equipmentSwitchedEvent } from '@/utils/gameplay/equipmentSwitch';
import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createFacingChangedEvent,
  createRuntimeMovementStateChangedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
  createUnitStuckEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { applyEvent, deriveFoldedState } from '@/utils/gameplay/gameState';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';

import { runMovementPhase } from '../GameEngine.phases';
import { InteractiveSession } from '../InteractiveSession';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';

class ScriptedMoveBot extends BotPlayer {
  constructor(
    private readonly watchedUnitId: string,
    private readonly move: {
      readonly to: IHexCoordinate;
      readonly facing: Facing;
      readonly movementType: MovementType;
      readonly mpUsed?: number;
    } | null,
  ) {
    super(new SeededRandom(7));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(unit: IAIUnitState): IMovementEvent | null {
    if (unit.unitId !== this.watchedUnitId || this.move === null) return null;
    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: this.move.to,
        facing: this.move.facing,
        movementType: this.move.movementType,
        mpUsed: this.move.mpUsed ?? 1,
        heatGenerated: 0,
      },
    };
  }
}

class RealMoveBot extends BotPlayer {
  constructor(
    private readonly watchedUnitId: string,
    seed = 13,
  ) {
    super(new SeededRandom(seed));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(
    ...args: Parameters<BotPlayer['playMovementPhase']>
  ): IMovementEvent | null {
    if (args[0].unitId !== this.watchedUnitId) return null;
    return super.playMovementPhase(...args);
  }
}

function countingD6Roller(dieValue: number): {
  readonly roller: D6Roller;
  readonly calls: () => number;
} {
  let count = 0;
  return {
    roller: () => {
      count += 1;
      return dieValue;
    },
    calls: () => count,
  };
}

function makeConfig(): IGameConfig {
  return {
    mapRadius: 7,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(options: {
  readonly vehicle?: boolean;
}): readonly IGameUnit[] {
  const armor: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 20,
    [VehicleLocation.LEFT]: 15,
    [VehicleLocation.RIGHT]: 15,
    [VehicleLocation.REAR]: 15,
  };
  const structure: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 10,
    [VehicleLocation.LEFT]: 10,
    [VehicleLocation.RIGHT]: 10,
    [VehicleLocation.REAR]: 10,
  };
  return [
    {
      id: 'unit-player',
      name: options.vehicle ? 'AC-2 Carrier' : 'Shadow Hawk',
      side: GameSide.Player,
      unitRef: options.vehicle ? 'ac2-carrier' : 'shadow-hawk-shd-2h',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
      ...(options.vehicle
        ? {
            unitType: UnitType.VEHICLE,
            movementMode: 'tracked' as const,
            vehicleInit: {
              motionType: GroundMotionType.TRACKED,
              originalCruiseMP: 2,
              armor,
              structure,
            },
          }
        : {}),
    },
    {
      id: 'unit-opponent',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function advanceToNextMovementPhase(session: IGameSession): IGameSession {
  let current = session;
  for (let i = 0; i < 6; i++) {
    if (current.currentState.phase === GamePhase.Initiative) {
      current = rollInitiative(current, GameSide.Player, () => 6);
    }
    current = advancePhase(current);
    if (current.currentState.phase === GamePhase.Movement) {
      return current;
    }
  }
  throw new Error('Failed to advance to next Movement phase');
}

function createMovementSession(
  options: {
    readonly hullDown?: boolean;
    readonly prone?: boolean;
    readonly stoodThisTurn?: boolean;
    readonly conditions?: IGameConfig['environmentalConditions'];
    readonly stuck?: boolean;
    readonly destroyedLocations?: readonly string[];
    readonly gyroHits?: number;
    readonly vehicle?: boolean;
    readonly conversionMode?: 'tracked';
    readonly lightOff?: boolean;
  } = {},
): IGameSession {
  let session = createGameSession(
    {
      ...makeConfig(),
      ...(options.conditions && {
        environmentalConditions: options.conditions,
      }),
    },
    makeUnits(options),
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session);
  session = appendEvent(
    session,
    createFacingChangedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      GamePhase.Movement,
      'unit-player',
      { facing: Facing.North, secondaryFacing: Facing.North },
    ),
  );

  if (options.lightOff) {
    const off = equipmentSwitchedEvent(
      session,
      'unit-player',
      false,
      'searchlight',
    );
    if (!off) throw new Error('No searchlight order');
    session = appendEvent(session, off);
  }

  if (options.hullDown) {
    const pos = session.currentState.units['unit-player'].position;
    session = declareMovement(
      session,
      'unit-player',
      pos,
      pos,
      Facing.North,
      MovementType.Walk,
      2,
      0,
      [pos],
      { hullDownEntryAttempt: true },
    );
    session = lockMovement(session, 'unit-player');
    session = lockMovement(session, 'unit-opponent');
    session = advanceToNextMovementPhase(session);
  }

  for (const location of options.destroyedLocations ?? []) {
    session = appendEvent(
      session,
      createDamageAppliedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId: 'unit-player',
        location,
        damage: 40,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
  }

  if (options.conversionMode) {
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        'unit-player',
        {
          source: 'conversion_action',
          conversionMode: options.conversionMode,
        },
      ),
    );
  }

  if (options.prone || options.stoodThisTurn) {
    session = appendEvent(
      session,
      createUnitFellEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'unit-player',
        0,
        Facing.North,
        0,
      ),
    );
  }

  if (options.stoodThisTurn) {
    session = appendEvent(
      session,
      createUnitStoodEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'unit-player',
        8,
        5,
      ),
    );
  }

  if (options.stuck) {
    session = appendEvent(
      session,
      createUnitStuckEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'unit-player',
        'bogged down',
      ),
    );
  }

  for (let i = 0; i < (options.gyroHits ?? 0); i += 1) {
    session = appendEvent(
      session,
      createCriticalHitResolvedEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: GamePhase.WeaponAttack,
        unitId: 'unit-player',
        location: 'center_torso',
        slotIndex: i,
        componentType: 'gyro',
        componentName: 'Gyro',
        effect: 'gyro_hit',
        destroyed: i > 0,
      }),
    );
  }

  return session;
}

function openOnlyGrid(
  session: IGameSession,
  openHexes: readonly IHexCoordinate[],
  radius = 7,
): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map(base.hexes);
  for (const [key, hex] of hexes.entries()) {
    hexes.set(key, { ...hex, terrain: '', elevation: 5 });
  }
  const open = (coord: IHexCoordinate): void => {
    const key = coordToKey(coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, terrain: '', elevation: 0 });
  };
  for (const unit of Object.values(session.currentState.units)) {
    open(unit.position);
  }
  for (const coord of openHexes) {
    open(coord);
  }
  return { ...base, hexes };
}

function turnEventsForUnit(
  session: IGameSession,
  turn: number,
  unitId = 'unit-player',
): readonly IGameEvent[] {
  return session.events.filter((event) => {
    if (event.turn !== turn || event.phase !== GamePhase.Movement) return false;
    const payload = event.payload as { readonly unitId?: string };
    return event.actorId === unitId || payload.unitId === unitId;
  });
}

function movementPayloadsForTurn(
  session: IGameSession,
  turn: number,
  unitId = 'unit-player',
): readonly IMovementDeclaredPayload[] {
  return turnEventsForUnit(session, turn, unitId)
    .filter((event) => event.type === GameEventType.MovementDeclared)
    .map((event) => event.payload as IMovementDeclaredPayload);
}

type RunRoute = (
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability,
  bot: BotPlayer,
  d6Roller?: D6Roller,
) => IGameSession;

const runComplete: RunRoute = (session, grid, capability, bot, d6Roller) =>
  runMovementPhase(
    session,
    grid,
    bot,
    new Map(),
    new Map([
      ['unit-player', capability],
      ['unit-opponent', capability],
    ]),
    new Map([
      ['unit-player', 4],
      ['unit-opponent', 4],
    ]),
    d6Roller,
  );

const runInteractive: RunRoute = (
  initialSession,
  grid,
  capability,
  bot,
  d6Roller,
) => {
  let current = initialSession;
  const context: IInteractiveSessionAIContext = {
    side: GameSide.Player,
    getSession: () => current,
    setSession: (next) => {
      current = next;
    },
    appendAndPersistEvent: (event) => {
      current = appendEvent(current, event);
    },
    weaponsByUnit: new Map(),
    movementByUnit: new Map([
      ['unit-player', capability],
      ['unit-opponent', capability],
    ]),
    gunneryByUnit: new Map([
      ['unit-player', 4],
      ['unit-opponent', 4],
    ]),
    pilotingByUnit: new Map([
      ['unit-player', 5],
      ['unit-opponent', 5],
    ]),
    tonnageByUnit: new Map([
      ['unit-player', 55],
      ['unit-opponent', 75],
    ]),
    grid,
    botPlayer: bot,
    d6Roller,
  };
  runInteractiveSessionAITurn(context, 'unit-player');
  return current;
};

describe('AI movement hull-down exit and prone stand-up', () => {
  it('consumes the injected dice for a prone AI turn through the live session', () => {
    const initial = createMovementSession({ prone: true });
    const pass = countingD6Roller(6);
    const live = InteractiveSession.fromHydratedSession(initial, {
      random: new SeededRandom(13),
      d6Roller: pass.roller,
      suppressOutcomePublication: true,
    });
    live.runAITurn(GameSide.Player, 'unit-player');
    expect(pass.calls()).toBe(2);
    const events = turnEventsForUnit(
      live.getSession(),
      initial.currentState.turn,
    );
    expect(events.map(({ type }) => type)).toContain(GameEventType.UnitStood);
    expect(live.getSession().currentState.units['unit-player'].prone).toBe(
      false,
    );
  });

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s uses the session weather for both AI planning and movement admission',
    (_name, run) => {
      // With its searchlight on, the unit would pay nothing for the night.
      const night = createMovementSession({
        conditions: createEnvironmentalConditions({ light: 'moonless' }),
        lightOff: true,
      });
      const from = night.currentState.units['unit-player'].position;
      const to = hexNeighbor(from, Facing.North);
      const grid = openOnlyGrid(night, [to]);
      const cap = { walkMP: 3, runMP: 3, jumpMP: 0 };
      const bot = new RealMoveBot('unit-player', 7);
      const decide = jest.spyOn(bot, 'playMovementPhase');
      const moved = run(night, grid, cap, bot);
      const choice = decide.mock.results[0].value as IMovementEvent;
      expect(choice?.payload).toMatchObject({
        to,
        mpUsed: 3,
        facing: Facing.North,
      });
      expect(movementPayloadsForTurn(moved, night.currentState.turn)).toEqual([
        expect.objectContaining({ to, mpUsed: 3 }),
      ]);

      const tooFar = run(
        night,
        grid,
        { ...cap, walkMP: 2 },
        new ScriptedMoveBot('unit-player', {
          to,
          facing: Facing.North,
          movementType: MovementType.Walk,
        }),
      );
      expect(movementPayloadsForTurn(tooFar, night.currentState.turn)).toEqual(
        [],
      );
      const highGravity = createMovementSession({
        conditions: createEnvironmentalConditions({ gravity: 2 }),
      });
      const north3 = hexNeighbor(hexNeighbor(to, Facing.North), Facing.North);
      const jumpGrid = createHexGrid({ radius: 7 });
      const jumpToNorth = (session: IGameSession) =>
        movementPayloadsForTurn(
          run(
            session,
            jumpGrid,
            { ...cap, jumpMP: 4 },
            new ScriptedMoveBot('unit-player', {
              to: north3,
              facing: Facing.North,
              movementType: MovementType.Jump,
            }),
          ),
          session.currentState.turn,
        );
      expect(jumpToNorth(createMovementSession())).toEqual([
        expect.objectContaining({ to: north3, mpUsed: 3 }),
      ]);
      expect(jumpToNorth(highGravity)).toEqual([]);
    },
  );

  it('resolves single posture reservation without double-counting prone + hullDown overlap', () => {
    const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };
    expect(
      resolveAIMovementPostureOptions(
        { prone: true, hullDown: true, destroyedLocations: [] },
        walk3,
        MovementType.Walk,
      ),
    ).toMatchObject({ standingCost: 2, startsAfterStanding: true });
    expect(
      resolveAIMovementPostureOptions(
        {
          prone: false,
          hullDown: false,
          hasJustStood: true,
          destroyedLocations: [],
        },
        walk3,
        MovementType.Walk,
      ),
    ).toMatchObject({ standingCost: 2, startsAfterStanding: true });
    expect(
      resolveAIMovementPostureOptions(
        { prone: true, hullDown: false, destroyedLocations: [] },
        walk3,
        MovementType.Stationary,
      ),
    ).toMatchObject({ standingCost: 0, startsAfterStanding: false });
  });

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s commits hull-down Mek Walk 3 S(1) 180-deg turn at 3 MP with free initial turns, clears hullDown, and replays identically',
    (_label, runRoute) => {
      const session = createMovementSession({ hullDown: true });
      const from = session.currentState.units['unit-player'].position;
      const south1 = hexNeighbor(from, Facing.South);
      const grid = openOnlyGrid(session, [south1]);
      const turn = session.currentState.turn;

      const next = runRoute(
        session,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
      );

      expect(movementPayloadsForTurn(next, turn)).toEqual([
        expect.objectContaining({
          unitId: 'unit-player',
          to: south1,
          facing: Facing.South,
          mpUsed: 3,
          hullDownExitAttempt: true,
        }),
      ]);
      expect(
        turnEventsForUnit(next, turn).some(
          (event) =>
            event.type === GameEventType.UnitStood ||
            event.type === GameEventType.PSRTriggered,
        ),
      ).toBe(false);
      expect(next.currentState.units['unit-player']).toMatchObject({
        position: south1,
        facing: Facing.South,
        hullDown: false,
        prone: false,
      });
      const replayed = deriveFoldedState(next.id, next.events);
      expect(replayed.units['unit-player']).toMatchObject({
        position: south1,
        facing: Facing.South,
        hullDown: false,
        prone: false,
      });
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s reserves hull-down exit once on N(2), enforces post-entry turning cost, blocks over-budget/jump, and keeps stationary hull-down',
    (_label, runRoute) => {
      const session = createMovementSession({ hullDown: true });
      const from = session.currentState.units['unit-player'].position;
      const north1 = hexNeighbor(from, Facing.North);
      const north2 = hexNeighbor(north1, Facing.North);
      const south1 = hexNeighbor(from, Facing.South);
      const grid = openOnlyGrid(session, [north1, north2, south1]);
      const turn = session.currentState.turn;

      // Walk 4 straight N(2): 2 exit + 2 entries = 4 MP (not 2 MP).
      const walk4 = runRoute(
        session,
        grid,
        { walkMP: 4, runMP: 4, jumpMP: 0 },
        new ScriptedMoveBot('unit-player', {
          to: north2,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 4,
        }),
      );
      expect(movementPayloadsForTurn(walk4, turn)).toEqual([
        expect.objectContaining({
          unitId: 'unit-player',
          to: north2,
          facing: Facing.North,
          mpUsed: 4,
          hullDownExitAttempt: true,
        }),
      ]);
      expect(walk4.currentState.units['unit-player'].hullDown).toBe(false);

      // Walk 3 over-budget N(2): 2 exit + 2 entries = 4 MP > 3 -> rejected.
      const walk3Rejected = runRoute(
        session,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new ScriptedMoveBot('unit-player', {
          to: north2,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 2,
        }),
      );
      expect(movementPayloadsForTurn(walk3Rejected, turn)).toEqual([]);
      expect(walk3Rejected.currentState.units['unit-player'].position).toEqual(
        from,
      );
      expect(walk3Rejected.currentState.units['unit-player'].hullDown).toBe(
        true,
      );

      // Walk 3 S(1) ending Southeast: 2 exit + 0 initial + 1 entry + 1 final turn = 4 MP > 3 -> rejected (MoveStep.java:575).
      const finalTurnRejected = runRoute(
        session,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new ScriptedMoveBot('unit-player', {
          to: south1,
          facing: Facing.Southeast,
          movementType: MovementType.Walk,
          mpUsed: 3,
        }),
      );
      expect(movementPayloadsForTurn(finalTurnRejected, turn)).toEqual([]);
      expect(finalTurnRejected.currentState.units['unit-player'].hullDown).toBe(
        true,
      );

      // Hull-down Jump rejected (MoveStep.java:2279).
      const jumpRejected = runRoute(
        session,
        grid,
        { walkMP: 4, runMP: 6, jumpMP: 4 },
        new ScriptedMoveBot('unit-player', {
          to: north1,
          facing: Facing.North,
          movementType: MovementType.Jump,
          mpUsed: 1,
        }),
      );
      expect(movementPayloadsForTurn(jumpRejected, turn)).toEqual([]);
      expect(jumpRejected.currentState.units['unit-player'].hullDown).toBe(
        true,
      );

      // Walk 2 stationary hull-down Mek (BotPlayer returns null): remains hull-down.
      const stationary = runRoute(
        session,
        openOnlyGrid(session, [south1]),
        { walkMP: 2, runMP: 2, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
      );
      expect(movementPayloadsForTurn(stationary, turn)).toEqual([]);
      expect(stationary.currentState.units['unit-player'].hullDown).toBe(true);
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s clears hullDown for tracked tanks and vehicle-mode QuadVees driving out at 0 exit MP without free turns',
    (_label, runRoute) => {
      const tankCap: IMovementCapability = {
        walkMP: 2,
        runMP: 2,
        jumpMP: 0,
        movementMode: 'tracked',
        movementHeatProfile: 'none',
      };
      const session = createMovementSession({ vehicle: true, hullDown: true });
      const from = session.currentState.units['unit-player'].position;
      const north1 = hexNeighbor(from, Facing.North);
      const grid = openOnlyGrid(session, [north1]);
      const turn = session.currentState.turn;

      const next = runRoute(
        session,
        grid,
        tankCap,
        new RealMoveBot('unit-player', 3),
      );
      expect(movementPayloadsForTurn(next, turn)).toEqual([
        expect.objectContaining({
          to: north1,
          facing: Facing.North,
          mpUsed: 1,
          hullDownExitAttempt: true,
        }),
      ]);
      expect(next.currentState.units['unit-player'].hullDown).toBe(false);

      // Converted QuadVee in tracked vehicle mode drives out at 1 MP and clears hullDown.
      const qvSession = createMovementSession({
        hullDown: true,
        conversionMode: 'tracked',
      });
      const qvFrom = qvSession.currentState.units['unit-player'].position;
      const qvNorth1 = hexNeighbor(qvFrom, Facing.North);
      const qvTurn = qvSession.currentState.turn;
      const qvNext = runRoute(
        qvSession,
        openOnlyGrid(qvSession, [qvNorth1]),
        {
          walkMP: 2,
          runMP: 2,
          jumpMP: 0,
          movementMode: 'walk',
          unitHeight: 1,
          unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
        },
        new RealMoveBot('unit-player', 3),
      );
      expect(movementPayloadsForTurn(qvNext, qvTurn)).toEqual([
        expect.objectContaining({
          to: qvNorth1,
          facing: Facing.North,
          mpUsed: 1,
          hullDownExitAttempt: true,
        }),
      ]);
      expect(qvNext.currentState.units['unit-player'].hullDown).toBe(false);
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s executes prone stand-up PSR + UnitStood + single-charge move on pass and holds origin/prone on failure',
    (_label, runRoute) => {
      const session = createMovementSession({ prone: true });
      const from = session.currentState.units['unit-player'].position;
      const south1 = hexNeighbor(from, Facing.South);
      const grid = openOnlyGrid(session, [south1]);
      const turn = session.currentState.turn;

      // Pass PSR (roll 12 >= TN 5): Walk 3 S(1) = 2 stand + 0 free initial turn + 1 entry = 3 MP.
      const passDice = countingD6Roller(6);
      const passed = runRoute(
        session,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
        passDice.roller,
      );
      expect(passDice.calls()).toBe(2);
      const passEvents = turnEventsForUnit(passed, turn);
      expect(
        passEvents
          .map((e) => e.type)
          .filter(
            (t) =>
              t !== GameEventType.FacingChanged && t !== GameEventType.UnitFell,
          ),
      ).toEqual([
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.UnitStood,
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
      ]);
      const psrTriggered = passEvents.find(
        (e) => e.type === GameEventType.PSRTriggered,
      )?.payload as IPSRTriggeredPayload;
      expect(psrTriggered.reasonCode).toBe(PSRTrigger.StandingUp);
      const psrResolved = passEvents.find(
        (e) => e.type === GameEventType.PSRResolved,
      )?.payload as IPSRResolvedPayload;
      expect(psrResolved).toMatchObject({
        reasonCode: PSRTrigger.StandingUp,
        roll: 12,
        targetNumber: 5,
        passed: true,
      });
      const stood = passEvents.find((e) => e.type === GameEventType.UnitStood)
        ?.payload as IUnitStoodPayload;
      expect(stood).toMatchObject({
        unitId: 'unit-player',
        roll: 12,
        targetNumber: 5,
      });
      expect(movementPayloadsForTurn(passed, turn)).toEqual([
        expect.objectContaining({
          to: south1,
          facing: Facing.South,
          mpUsed: 3,
          standUpAttempt: true,
          standUpSucceeded: true,
        }),
      ]);
      expect(passed.currentState.units['unit-player']).toMatchObject({
        position: south1,
        facing: Facing.South,
        prone: false,
      });
      expect(
        deriveFoldedState(passed.id, passed.events).units['unit-player'],
      ).toMatchObject({
        position: south1,
        facing: Facing.South,
        prone: false,
      });

      // Fail PSR (roll 2 < TN 5): falls again at the origin onto its front, no UnitStood.
      const failDice = countingD6Roller(1);
      const failed = runRoute(
        session,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
        failDice.roller,
      );
      const failEvents = turnEventsForUnit(failed, turn);
      const failTypes = failEvents.map((e) => e.type);
      expect(
        failTypes.slice(failTypes.indexOf(GameEventType.PSRTriggered)),
      ).toEqual([
        GameEventType.PSRTriggered,
        GameEventType.PSRResolved,
        GameEventType.MovementDeclared,
        GameEventType.MovementLocked,
        GameEventType.UnitFell,
        GameEventType.DamageApplied,
        GameEventType.DamageApplied,
        GameEventType.PilotHit,
      ]);
      expect(failEvents.some((e) => e.type === GameEventType.UnitStood)).toBe(
        false,
      );
      expect(movementPayloadsForTurn(failed, turn)).toEqual([
        expect.objectContaining({
          from,
          to: from,
          facing: Facing.North,
          mpUsed: 2,
          heatGenerated: 1,
          hexesMoved: 0,
          standUpAttempt: true,
          standUpSucceeded: false,
        }),
      ]);
      expect(failed.currentState.units['unit-player']).toMatchObject({
        position: from,
        facing: Facing.North,
        prone: true,
      });
      expect(
        deriveFoldedState(failed.id, failed.events).units['unit-player'],
      ).toMatchObject({
        position: from,
        facing: Facing.North,
        prone: true,
      });
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s executes in-place stand-up when BotPlayer returns null (Walk 2/2 pass & fail, 1-MP Mek Run stand)',
    (_label, runRoute) => {
      const session = createMovementSession({ prone: true });
      const from = session.currentState.units['unit-player'].position;
      const south1 = hexNeighbor(from, Facing.South);
      const grid = openOnlyGrid(session, [south1]);
      const turn = session.currentState.turn;

      // Walk 2/2 pass -> BotPlayer returns null (0 remaining MP), engine runs in-place stand-up.
      const walk2PassDice = countingD6Roller(6);
      const walk2Pass = runRoute(
        session,
        grid,
        { walkMP: 2, runMP: 2, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
        walk2PassDice.roller,
      );
      expect(walk2PassDice.calls()).toBe(2);
      expect(
        turnEventsForUnit(walk2Pass, turn).some(
          (e) => e.type === GameEventType.UnitStood,
        ),
      ).toBe(true);
      expect(movementPayloadsForTurn(walk2Pass, turn)).toEqual([
        expect.objectContaining({
          from,
          to: from,
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 2,
          heatGenerated: 1,
          hexesMoved: 0,
          standUpAttempt: true,
          standUpSucceeded: true,
        }),
      ]);
      expect(walk2Pass.currentState.units['unit-player'].prone).toBe(false);

      // Walk 2/2 fail -> falls again in place.
      const walk2FailDice = countingD6Roller(1);
      const walk2Fail = runRoute(
        session,
        grid,
        { walkMP: 2, runMP: 2, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
        walk2FailDice.roller,
      );
      expect(
        turnEventsForUnit(walk2Fail, turn).some(
          (e) => e.type === GameEventType.UnitStood,
        ),
      ).toBe(false);
      expect(movementPayloadsForTurn(walk2Fail, turn)).toEqual([
        expect.objectContaining({
          from,
          to: from,
          mpUsed: 2,
          standUpAttempt: true,
          standUpSucceeded: false,
        }),
      ]);
      expect(walk2Fail.currentState.units['unit-player']).toMatchObject({
        prone: true,
        pilotWounds: 1,
      });

      // 1-MP Mek (Walk 1 / Run 1): GET_UP costs 1 MP and uses Run (MoveStep.java:2680-2685).
      const oneMpDice = countingD6Roller(6);
      const oneMp = runRoute(
        session,
        grid,
        { walkMP: 1, runMP: 1, jumpMP: 0 },
        new RealMoveBot('unit-player', 13),
        oneMpDice.roller,
      );
      expect(oneMpDice.calls()).toBe(2);
      expect(movementPayloadsForTurn(oneMp, turn)).toEqual([
        expect.objectContaining({
          from,
          to: from,
          movementType: MovementType.Run,
          mpUsed: 1,
          heatGenerated: 2,
          standUpAttempt: true,
          standUpSucceeded: true,
        }),
      ]);
      expect(oneMp.currentState.units['unit-player'].prone).toBe(false);
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s blocks impossible stand-up (stuck, destroyed gyro, leg+both arms, 0 walk MP, non-Mek, prone Jump, over-budget) with 0 dice draws',
    (_label, runRoute) => {
      const walk4: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

      const blockedCases: readonly {
        readonly label: string;
        readonly session: IGameSession;
        readonly capability: IMovementCapability;
        readonly bot: BotPlayer;
      }[] = [
        {
          label: 'stuck prone Mek',
          session: createMovementSession({ prone: true, stuck: true }),
          capability: { walkMP: 4, runMP: 6, jumpMP: 4 },
          bot: new RealMoveBot('unit-player', 13),
        },
        {
          label: 'destroyed standard gyro',
          session: createMovementSession({ prone: true, gyroHits: 2 }),
          capability: walk4,
          bot: new RealMoveBot('unit-player', 13),
        },
        {
          label: 'BipedMek destroyed leg + both arms',
          session: createMovementSession({
            prone: true,
            destroyedLocations: ['left_leg', 'left_arm', 'right_arm'],
          }),
          capability: walk4,
          bot: new RealMoveBot('unit-player', 13),
        },
        {
          label: '0 ground MP with jump jets',
          session: createMovementSession({ prone: true }),
          capability: { walkMP: 0, runMP: 0, jumpMP: 4 },
          bot: new RealMoveBot('unit-player', 13),
        },
        {
          label: 'non-Mek vehicle',
          session: createMovementSession({ prone: true, vehicle: true }),
          capability: {
            walkMP: 4,
            runMP: 6,
            jumpMP: 0,
            movementMode: 'tracked',
            movementHeatProfile: 'none',
          },
          bot: new RealMoveBot('unit-player', 13),
        },
      ];

      for (const testCase of blockedCases) {
        const from =
          testCase.session.currentState.units['unit-player'].position;
        const north1 = hexNeighbor(from, Facing.North);
        const turn = testCase.session.currentState.turn;
        const dice = countingD6Roller(6);

        const next = runRoute(
          testCase.session,
          openOnlyGrid(testCase.session, [north1]),
          testCase.capability,
          testCase.bot,
          dice.roller,
        );
        expect(dice.calls()).toBe(0);
        expect(movementPayloadsForTurn(next, turn)).toEqual([]);
        expect(
          turnEventsForUnit(next, turn).some(
            (e) =>
              e.type === GameEventType.PSRTriggered ||
              e.type === GameEventType.UnitStood,
          ),
        ).toBe(false);
        expect(next.currentState.units['unit-player'].prone).toBe(true);
        expect(next.currentState.units['unit-player'].position).toEqual(from);
      }

      // Scripted prone Jump and scripted over-budget move rejected with 0 dice draws.
      const proneSession = createMovementSession({ prone: true });
      const from = proneSession.currentState.units['unit-player'].position;
      const north1 = hexNeighbor(from, Facing.North);
      const north2 = hexNeighbor(north1, Facing.North);
      const grid = openOnlyGrid(proneSession, [north1, north2]);
      const turn = proneSession.currentState.turn;

      const jumpDice = countingD6Roller(6);
      const proneJump = runRoute(
        proneSession,
        grid,
        { walkMP: 4, runMP: 6, jumpMP: 4 },
        new ScriptedMoveBot('unit-player', {
          to: north1,
          facing: Facing.North,
          movementType: MovementType.Jump,
        }),
        jumpDice.roller,
      );
      expect(jumpDice.calls()).toBe(0);
      expect(movementPayloadsForTurn(proneJump, turn)).toEqual([]);
      expect(proneJump.currentState.units['unit-player'].prone).toBe(true);

      const overBudgetDice = countingD6Roller(6);
      const proneOverBudget = runRoute(
        proneSession,
        grid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new ScriptedMoveBot('unit-player', {
          to: north2,
          facing: Facing.North,
          movementType: MovementType.Walk,
        }),
        overBudgetDice.roller,
      );
      expect(overBudgetDice.calls()).toBe(0);
      expect(movementPayloadsForTurn(proneOverBudget, turn)).toEqual([]);
      expect(proneOverBudget.currentState.units['unit-player'].prone).toBe(
        true,
      );
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s auto-stands intact QuadMek without dice draw and avoids double-charging already-stood unit',
    (_label, runRoute) => {
      // Intact QuadMek auto-stands (Entity.java:9096-9102): 0 dice draws, UnitStood emitted, single 2-MP charge.
      const quadSession = createMovementSession({ prone: true });
      const qFrom = quadSession.currentState.units['unit-player'].position;
      const qSouth1 = hexNeighbor(qFrom, Facing.South);
      const qTurn = quadSession.currentState.turn;
      const quadDice = countingD6Roller(1);
      const quadNext = runRoute(
        quadSession,
        openOnlyGrid(quadSession, [qSouth1]),
        {
          walkMP: 3,
          runMP: 3,
          jumpMP: 0,
          mekLegProfile: 'quad',
          standUpCapability: { standUpLegProfile: 'quad' },
        },
        new RealMoveBot('unit-player', 13),
        quadDice.roller,
      );
      expect(quadDice.calls()).toBe(0);
      expect(
        turnEventsForUnit(quadNext, qTurn).some(
          (e) => e.type === GameEventType.PSRTriggered,
        ),
      ).toBe(false);
      expect(
        turnEventsForUnit(quadNext, qTurn).some(
          (e) => e.type === GameEventType.UnitStood,
        ),
      ).toBe(true);
      expect(movementPayloadsForTurn(quadNext, qTurn)).toEqual([
        expect.objectContaining({
          to: qSouth1,
          facing: Facing.South,
          mpUsed: 3,
          standUpAttempt: true,
          standUpSucceeded: true,
        }),
      ]);
      expect(quadNext.currentState.units['unit-player'].prone).toBe(false);

      // The full 3 MP budget still includes 2 spent on the standalone stand.
      // Keep free initial turns without rolling a second stand check.
      const stoodSession = createMovementSession({ stoodThisTurn: true });
      const sFrom = stoodSession.currentState.units['unit-player'].position;
      const sSouth1 = hexNeighbor(sFrom, Facing.South);
      const sTurn = stoodSession.currentState.turn;
      const stoodDice = countingD6Roller(6);
      const stoodNext = runRoute(
        stoodSession,
        openOnlyGrid(stoodSession, [sSouth1]),
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        new RealMoveBot('unit-player', 7),
        stoodDice.roller,
      );
      expect(stoodDice.calls()).toBe(0);
      expect(
        turnEventsForUnit(stoodNext, sTurn).filter(
          (e) => e.type === GameEventType.UnitStood,
        ),
      ).toHaveLength(1);
      expect(movementPayloadsForTurn(stoodNext, sTurn)).toEqual([
        expect.objectContaining({
          to: sSouth1,
          facing: Facing.South,
          mpUsed: 3,
        }),
      ]);
    },
  );

  it.each([
    ['GameEngine.phases', runComplete],
    ['InteractiveSession.ai', runInteractive],
  ])(
    '%s refuses a second full budget or jump after a standalone stand',
    (_name, run) => {
      const session = createMovementSession({ stoodThisTurn: true });
      const unit = session.currentState.units['unit-player'];
      const north = hexNeighbor(unit.position, Facing.North);
      const grid = openOnlyGrid(session, [north]);
      for (const movementType of [MovementType.Walk, MovementType.Jump]) {
        const dice = countingD6Roller(6);
        const next = run(
          session,
          grid,
          { walkMP: 2, runMP: 2, jumpMP: 3 },
          new ScriptedMoveBot(unit.id, {
            to: north,
            facing: Facing.North,
            movementType,
          }),
          dice.roller,
        );
        expect(dice.calls()).toBe(0);
        expect(
          movementPayloadsForTurn(next, session.currentState.turn),
        ).toEqual([]);
        expect(next.currentState.units[unit.id].position).toEqual(
          unit.position,
        );
      }
    },
  );

  it('clears hullDown (and hullDownEnteredBackwards) in SimulationRunnerState and event replay for Mek and Tank exits while keeping rejected moves hull-down', () => {
    const runRunnerCase = (
      unitOverrides: Partial<IUnitGameState>,
      capability: IMovementCapability,
      move: { to: IHexCoordinate; facing: Facing; movementType: MovementType },
    ) => {
      const unit: IUnitGameState = {
        ...createMinimalUnitState('player-1', GameSide.Player, { q: 0, r: 0 }),
        facing: Facing.North,
        secondaryFacing: Facing.North,
        ...unitOverrides,
      };
      const initial: IGameState = {
        gameId: 'runner-hd-exit-test',
        status: GameStatus.Active,
        turn: 2,
        phase: GamePhase.Movement,
        activationIndex: 0,
        units: { 'player-1': unit },
        turnEvents: [],
      };
      const events: IGameEvent[] = [];
      const next = runMovementUnitTurn({
        currentState: initial,
        unitId: 'player-1',
        botPlayer: new ScriptedMoveBot('player-1', move),
        grid: createMinimalGrid(4),
        events,
        gameId: initial.gameId,
        movementCapabilitiesByUnit: new Map([['player-1', capability]]),
        d6Roller: () => 6,
      });
      return { initial, next, events };
    };

    // Hull-down Mek exiting to SE(1) at Walk 3.
    const mekExit = runRunnerCase(
      { hullDown: true, hullDownEnteredBackwards: true, prone: false },
      { walkMP: 3, runMP: 5, jumpMP: 0 },
      {
        to: { q: 1, r: 0 },
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
      },
    );
    expect(mekExit.next.units['player-1'].hullDown).toBe(false);
    expect(mekExit.next.units['player-1'].hullDownEnteredBackwards).toBe(false);
    const replayedMek = mekExit.events.reduce(applyEvent, mekExit.initial);
    expect(replayedMek.units['player-1'].hullDown).toBe(false);
    expect(replayedMek.units['player-1'].hullDownEnteredBackwards).toBe(false);

    // Hull-down Tracked Tank driving out to N(1) at Walk 2.
    const tankExit = runRunnerCase(
      { hullDown: true, prone: false, unitType: UnitType.VEHICLE },
      {
        walkMP: 2,
        runMP: 3,
        jumpMP: 0,
        movementMode: 'tracked',
        movementHeatProfile: 'none',
      },
      {
        to: { q: 0, r: -1 },
        facing: Facing.North,
        movementType: MovementType.Walk,
      },
    );
    expect(tankExit.next.units['player-1'].hullDown).toBe(false);
    const replayedTank = tankExit.events.reduce(applyEvent, tankExit.initial);
    expect(replayedTank.units['player-1'].hullDown).toBe(false);

    // Rejected over-budget hull-down move leaves unit hullDown: true.
    const rejected = runRunnerCase(
      { hullDown: true, prone: false },
      { walkMP: 3, runMP: 5, jumpMP: 0 },
      {
        to: { q: 0, r: 2 },
        facing: Facing.South,
        movementType: MovementType.Walk,
      },
    );
    expect(rejected.next.units['player-1'].hullDown).toBe(true);
    expect(
      rejected.events.reduce(applyEvent, rejected.initial).units['player-1']
        .hullDown,
    ).toBe(true);
  });
});
