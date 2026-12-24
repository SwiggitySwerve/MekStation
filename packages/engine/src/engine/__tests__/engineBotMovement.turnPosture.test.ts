/**
 * Narrow engine-adapter tests verifying that `GameEngine.helpers.ts`
 * (`toAIUnitState`), `GameEngine.phases.ts` (`runMovementPhase`), and
 * `InteractiveSession.ai.ts` (`runInteractiveSessionAITurn`) bridge
 * authoritative unit state and runtime movement capability into `BotPlayer`:
 * - Tripod leg integrity (`isTripod`, `destroyedLocations`)
 * - Hull-down Mek vs tracked vehicle (and converted QuadVee runtime capability)
 * - Prone posture (including no double-count when `prone` and `hullDown` overlap)
 * - Just-stood state (`hasJustStood` via `hasPendingStandaloneStandUp`)
 * - Unchanged default standing undamaged biped snapshots
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - Free turns (`hasJustStood`, BA / ConvInfantry without active field artillery):
 *   `megamek/src/megamek/common/moves/TurnStep.java:76-79`
 * - Tripod consecutive turns & leg integrity:
 *   `megamek/src/megamek/common/units/TripodMek.java:111-113`,
 *   `megamek/src/megamek/common/moves/TurnStep.java:90-96`,
 *   `megamek/src/megamek/common/units/Mek.java:1397-1404`
 * - Standing up (`GET_UP` / `CAREFUL_STAND`) cost & `hasJustStood`:
 *   `megamek/src/megamek/common/moves/GetUpStep.java:62-63`,
 *   `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:575,1002,3180-3182`
 * - Tanks drive out of hull-down without `GET_UP`; Meks must stand:
 *   `megamek/src/megamek/common/moves/MoveStep.java:2441-2446`
 */

import { describe, expect, it } from '@jest/globals';

import type {
  IMovementEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';
import type {
  IGameConfig,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { resolveAIMoveTurnOptions } from '@/simulation/ai/BotPlayerMovementDecision';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createDamageAppliedEvent,
  createFacingChangedEvent,
  createRuntimeMovementStateChangedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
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
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';

import { toAIUnitState } from '../GameEngine.helpers';
import { runMovementPhase } from '../GameEngine.phases';
import {
  runInteractiveSessionAITurn,
  type IInteractiveSessionAIContext,
} from '../InteractiveSession.ai';

interface ISpiedMoveDecision {
  readonly aiUnit: IAIUnitState;
  readonly capability: IMovementCapability;
  readonly decision: IMovementEvent | null;
}

/**
 * Delegates directly to real `BotPlayer.playMovementPhase` while capturing
 * the exact `IAIUnitState`, `IMovementCapability`, and returned move proposal
 * for the target unit.
 */
class SpyingMoveBot extends BotPlayer {
  readonly recorded: ISpiedMoveDecision[] = [];

  constructor(
    private readonly watchedUnitId: string,
    seed = 7,
  ) {
    super(new SeededRandom(seed));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(
    unit: IAIUnitState,
    grid: IHexGrid,
    capability: IMovementCapability,
  ): IMovementEvent | null {
    if (unit.unitId !== this.watchedUnitId) return null;
    const decision = super.playMovementPhase(unit, grid, capability);
    this.recorded.push({ aiUnit: unit, capability, decision });
    return decision;
  }
}

interface ISessionFixtureOptions {
  readonly isTripod?: boolean;
  readonly vehicle?: boolean;
  readonly destroyedLocations?: readonly string[];
  readonly hullDown?: boolean;
  readonly prone?: boolean;
  readonly stoodThisTurn?: boolean;
  readonly stoodPreviousTurn?: boolean;
  readonly conversionMode?: 'tracked';
}

function makeConfig(): IGameConfig {
  return {
    mapRadius: 7,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(options: ISessionFixtureOptions): readonly IGameUnit[] {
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
  const playerUnit: IGameUnit = {
    id: 'unit-player',
    name: options.vehicle ? 'AC-2 Carrier' : 'Ares',
    side: GameSide.Player,
    unitRef: options.vehicle ? 'ac2-carrier' : 'ares-ars-v1a',
    pilotRef: 'pilot-player',
    gunnery: 4,
    piloting: 5,
    ...(options.isTripod ? { isTripod: true } : {}),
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
  };

  return [
    playerUnit,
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
  // Movement -> WeaponAttack -> PhysicalAttack -> Heat -> End -> Initiative -> Movement
  for (let i = 0; i < 6; i++) {
    if (current.currentState.phase === GamePhase.Initiative) {
      current = rollInitiative(current, GameSide.Player, () => 6);
    }
    current = advancePhase(current);
    if (current.currentState.phase === GamePhase.Movement) {
      return current;
    }
  }
  throw new Error(
    `Failed to reach next Movement phase (ended at ${current.currentState.phase})`,
  );
}

function createEventSourcedMovementSession(
  options: ISessionFixtureOptions = {},
): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits(options));
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session);

  // Align unit-player to Facing.North so directional hexes (N1, S1, S2, SE1) are uniform.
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

  // If we need hull-down or previous-turn UnitStood on a fresh unlocked turn,
  // apply them in Turn 1 Movement and advance cleanly to Turn 2 Movement.
  if (options.hullDown || options.stoodPreviousTurn) {
    const pos = session.currentState.units['unit-player'].position;
    if (options.stoodPreviousTurn) {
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
    if (options.hullDown) {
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
    }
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

function movementPayloadsForTurn(
  session: IGameSession,
  turn: number,
  unitId = 'unit-player',
): readonly IMovementDeclaredPayload[] {
  return session.events
    .filter(
      (event) =>
        event.type === GameEventType.MovementDeclared &&
        event.turn === turn &&
        event.actorId === unitId,
    )
    .map((event) => event.payload as IMovementDeclaredPayload);
}

function runCompleteMovement(
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability,
  seed = 7,
): { readonly session: IGameSession; readonly bot: SpyingMoveBot } {
  const bot = new SpyingMoveBot('unit-player', seed);
  const next = runMovementPhase(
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
  );
  return { session: next, bot };
}

function runInteractiveMovement(
  initialSession: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability,
  seed = 7,
): { readonly session: IGameSession; readonly bot: SpyingMoveBot } {
  let current = initialSession;
  const bot = new SpyingMoveBot('unit-player', seed);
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
      ['unit-player', 135],
      ['unit-opponent', 75],
    ]),
    grid,
    botPlayer: bot,
  };
  runInteractiveSessionAITurn(context, 'unit-player');
  return { session: current, bot };
}

describe('GameEngine.helpers toAIUnitState turn & posture adapter', () => {
  it('propagates isTripod, defensive destroyedLocations copy, hullDown, prone, and hasJustStood', () => {
    const mutableDestroyed = ['center_leg'];
    const unit: IUnitGameState = {
      ...createMinimalUnitState('unit-1', GameSide.Player, { q: 0, r: 0 }),
      isTripod: true,
      destroyedLocations: mutableDestroyed,
      hullDown: true,
      prone: false,
    };

    const aiState = toAIUnitState(unit, [], 4, { hasJustStood: true });
    mutableDestroyed.push('left_leg');

    expect(aiState.isTripod).toBe(true);
    expect(aiState.destroyedLocations).toEqual(['center_leg']);
    expect(aiState.hullDown).toBe(true);
    expect(aiState.prone).toBe(false);
    expect(aiState.hasJustStood).toBe(true);
  });

  it('suppresses hasJustStood when the unit is currently prone', () => {
    const unit: IUnitGameState = {
      ...createMinimalUnitState('unit-prone', GameSide.Player, { q: 0, r: 0 }),
      prone: true,
    };

    const aiState = toAIUnitState(unit, [], 4, { hasJustStood: true });

    expect(aiState.prone).toBe(true);
    expect(aiState.hasJustStood).toBeUndefined();
    expect('hasJustStood' in aiState).toBe(false);
  });

  it('keeps default standing undamaged biped snapshots free of optional turn/posture keys', () => {
    const unit = createMinimalUnitState('unit-default', GameSide.Player, {
      q: 0,
      r: 0,
    });
    const aiState = toAIUnitState(unit, [], 4);

    expect(aiState.prone).toBe(false);
    expect('isTripod' in aiState).toBe(false);
    expect('hullDown' in aiState).toBe(false);
    expect('hasJustStood' in aiState).toBe(false);
    expect('destroyedLocations' in aiState).toBe(false);
    expect(
      resolveAIMoveTurnOptions(
        aiState,
        { walkMP: 4, runMP: 6, jumpMP: 0 },
        MovementType.Walk,
      ),
    ).toBeUndefined();
  });
});

describe('Engine complete & interactive bot tripod leg integrity', () => {
  const walk2: IMovementCapability = { walkMP: 2, runMP: 2, jumpMP: 0 };
  const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };

  it.each([
    ['complete GameEngine.phases', runCompleteMovement],
    ['interactive InteractiveSession.ai', runInteractiveMovement],
  ])(
    '%s commits intact and non-leg-damaged TripodMek S(1) at Walk 2',
    (_label, runMode) => {
      for (const destroyedLocations of [[], ['left_arm']] as const) {
        const session = createEventSourcedMovementSession({
          isTripod: true,
          destroyedLocations,
        });
        const from = session.currentState.units['unit-player'].position;
        const south1 = hexNeighbor(from, Facing.South);
        const grid = openOnlyGrid(session, [south1]);
        const turn = session.currentState.turn;

        const { session: next, bot } = runMode(session, grid, walk2);

        expect(bot.recorded).toHaveLength(1);
        expect(bot.recorded[0].aiUnit.isTripod).toBe(true);
        expect(bot.recorded[0].decision?.payload).toMatchObject({
          to: south1,
          facing: Facing.South,
          mpUsed: 2,
        });
        expect(movementPayloadsForTurn(next, turn)).toEqual([
          expect.objectContaining({
            unitId: 'unit-player',
            to: south1,
            facing: Facing.South,
            mpUsed: 2,
          }),
        ]);
      }
    },
  );

  it.each([
    ['complete GameEngine.phases', runCompleteMovement],
    ['interactive InteractiveSession.ai', runInteractiveMovement],
  ])(
    '%s strips tripod consecutive-turn discount when any leg is destroyed',
    (_label, runMode) => {
      for (const destroyedLeg of ['center_leg', 'left_leg', 'right_leg']) {
        const session = createEventSourcedMovementSession({
          isTripod: true,
          destroyedLocations: [destroyedLeg],
        });
        const from = session.currentState.units['unit-player'].position;
        const south1 = hexNeighbor(from, Facing.South);
        const grid = openOnlyGrid(session, [south1]);
        const turn = session.currentState.turn;

        const { session: next, bot } = runMode(session, grid, walk3, 11);

        expect(bot.recorded).toHaveLength(1);
        expect(bot.recorded[0].aiUnit.isTripod).toBe(true);
        expect(bot.recorded[0].aiUnit.destroyedLocations).toEqual([
          destroyedLeg,
        ]);
        // Turning round costs 3 turns + 1 entry = 4 MP > Walk 3, so the bot
        // backs into the hex for 1 MP. A 'Mech without a leg cannot run, and
        // only a walk goes backwards.
        const backwards = {
          to: south1,
          facing: Facing.North,
          backward: true,
          mpUsed: 1,
        };
        expect(bot.recorded[0].decision?.payload).toMatchObject(backwards);
        expect(movementPayloadsForTurn(next, turn)).toEqual([
          expect.objectContaining(backwards),
        ]);
      }
    },
  );
});

describe('Engine complete & interactive bot just-stood movement', () => {
  const walk1: IMovementCapability = { walkMP: 1, runMP: 1, jumpMP: 0 };
  const walk2: IMovementCapability = { walkMP: 2, runMP: 2, jumpMP: 0 };
  const walk3: IMovementCapability = { walkMP: 3, runMP: 3, jumpMP: 0 };

  it.each([
    ['complete GameEngine.phases', runCompleteMovement],
    ['interactive InteractiveSession.ai', runInteractiveMovement],
  ])(
    '%s threads hasJustStood from current Movement-phase UnitStood and reserves 2 MP before entering S(1)',
    (_label, runMode) => {
      const session = createEventSourcedMovementSession({
        stoodThisTurn: true,
      });
      expect(session.currentState.units['unit-player'].prone).toBe(false);
      const from = session.currentState.units['unit-player'].position;
      const south1 = hexNeighbor(from, Facing.South);
      const grid = openOnlyGrid(session, [south1]);
      const turn = session.currentState.turn;

      // GET_UP costs 2 MP. The first turn is free until entry, after which
      // any additional turn costs more than the 3 MP total budget.
      const exhausted = runMode(session, grid, walk1, 7);
      expect(exhausted.bot.recorded[0].decision).toBeNull();
      expect(movementPayloadsForTurn(exhausted.session, turn)).toEqual([]);
      const { session: next, bot } = runMode(session, grid, walk3, 7);

      expect(bot.recorded).toHaveLength(1);
      expect(bot.recorded[0].aiUnit.hasJustStood).toBe(true);
      expect(bot.recorded[0].decision?.payload).toMatchObject({
        to: south1,
        facing: Facing.South,
        mpUsed: 3,
      });
      expect(movementPayloadsForTurn(next, turn)).toEqual([
        expect.objectContaining({
          unitId: 'unit-player',
          to: south1,
          facing: Facing.South,
          mpUsed: 3,
        }),
      ]);

      // Control: a previous-turn UnitStood must NOT grant free initial turns this turn.
      const staleSession = createEventSourcedMovementSession({
        stoodPreviousTurn: true,
      });
      const staleFrom = staleSession.currentState.units['unit-player'].position;
      const staleSouth1 = hexNeighbor(staleFrom, Facing.South);
      const staleGrid = openOnlyGrid(staleSession, [staleSouth1]);
      const staleTurn = staleSession.currentState.turn;

      const staleResult = runMode(staleSession, staleGrid, walk2, 7);
      expect(staleResult.bot.recorded[0].aiUnit.hasJustStood).toBeUndefined();
      expect(staleResult.bot.recorded[0].decision).toBeNull();
      expect(movementPayloadsForTurn(staleResult.session, staleTurn)).toEqual(
        [],
      );
    },
  );
});

describe('Engine complete & interactive bot hull-down, prone, and runtime capability decisions', () => {
  it.each([
    ['complete GameEngine.phases', runCompleteMovement],
    ['interactive InteractiveSession.ai', runInteractiveMovement],
  ])(
    '%s bridges Mek hull-down exit (Walk 3 S(1) @ 3 MP, Walk 2 exhaustion) and prone stand-up',
    (_label, runMode) => {
      // Hull-down Mek at Walk 3 with only S(1) open: 2 exit + 0 free initial turn + 1 entry = 3 MP.
      const hdSession = createEventSourcedMovementSession({ hullDown: true });
      expect(hdSession.currentState.units['unit-player'].hullDown).toBe(true);
      const hdFrom = hdSession.currentState.units['unit-player'].position;
      const hdSouth1 = hexNeighbor(hdFrom, Facing.South);
      const hdGrid = openOnlyGrid(hdSession, [hdSouth1]);

      const hullDownWalk3 = runMode(
        hdSession,
        hdGrid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        13,
      );
      expect(hullDownWalk3.bot.recorded[0].aiUnit.hullDown).toBe(true);
      expect(hullDownWalk3.bot.recorded[0].decision?.payload).toMatchObject({
        to: hdSouth1,
        facing: Facing.South,
        mpUsed: 3,
      });

      // Hull-down Mek at Walk 2: 2 MP exit leaves 0 MP -> no non-stationary move.
      const hullDownWalk2 = runMode(
        hdSession,
        hdGrid,
        { walkMP: 2, runMP: 2, jumpMP: 0 },
        13,
      );
      expect(hullDownWalk2.bot.recorded[0].aiUnit.hullDown).toBe(true);
      expect(hullDownWalk2.bot.recorded[0].decision).toBeNull();

      // Prone Mek at Walk 3 with only S(1) open: single 2-MP stand-up + free initial turn
      // + 1 entry = 3 MP (any non-South final facing costs >= 4 MP > 3); Walk 2 returns null.
      const proneSession = createEventSourcedMovementSession({ prone: true });
      expect(proneSession.currentState.units['unit-player'].prone).toBe(true);
      const proneFrom = proneSession.currentState.units['unit-player'].position;
      const proneSouth1 = hexNeighbor(proneFrom, Facing.South);
      const proneGrid = openOnlyGrid(proneSession, [proneSouth1]);

      const proneWalk3 = runMode(
        proneSession,
        proneGrid,
        { walkMP: 3, runMP: 3, jumpMP: 0 },
        13,
      );
      expect(proneWalk3.bot.recorded[0].aiUnit.prone).toBe(true);
      expect(proneWalk3.bot.recorded[0].decision?.payload).toMatchObject({
        to: proneSouth1,
        facing: Facing.South,
        mpUsed: 3,
      });

      const proneWalk2 = runMode(
        proneSession,
        proneGrid,
        { walkMP: 2, runMP: 2, jumpMP: 0 },
        13,
      );
      expect(proneWalk2.bot.recorded[0].decision).toBeNull();

      // Default standing undamaged biped control: optional turn/posture keys remain absent.
      const bipedSession = createEventSourcedMovementSession();
      const bipedFrom = bipedSession.currentState.units['unit-player'].position;
      const bipedNorth1 = hexNeighbor(bipedFrom, Facing.North);
      const bipedResult = runMode(
        bipedSession,
        openOnlyGrid(bipedSession, [bipedNorth1]),
        { walkMP: 4, runMP: 6, jumpMP: 0 },
        7,
      );
      const bipedAi = bipedResult.bot.recorded[0].aiUnit;
      expect(bipedAi.prone).toBe(false);
      expect('isTripod' in bipedAi).toBe(false);
      expect('hullDown' in bipedAi).toBe(false);
      expect('hasJustStood' in bipedAi).toBe(false);
      expect('destroyedLocations' in bipedAi).toBe(false);
      expect(bipedResult.bot.recorded[0].decision?.payload).toMatchObject({
        to: bipedNorth1,
        facing: Facing.North,
        mpUsed: 1,
      });
    },
  );

  it.each([
    ['complete GameEngine.phases', runCompleteMovement],
    ['interactive InteractiveSession.ai', runInteractiveMovement],
  ])(
    '%s treats hull-down tracked vehicles and vehicle-mode QuadVees as 0-MP drive-out without free turns',
    (_label, runMode) => {
      const tankWalk2: IMovementCapability = {
        walkMP: 2,
        runMP: 2,
        jumpMP: 0,
        movementMode: 'tracked',
        movementHeatProfile: 'none',
      };

      const tankSession = createEventSourcedMovementSession({
        vehicle: true,
        hullDown: true,
      });
      expect(tankSession.currentState.units['unit-player'].hullDown).toBe(true);
      const from = tankSession.currentState.units['unit-player'].position;
      const north1 = hexNeighbor(from, Facing.North);
      const se1 = hexNeighbor(from, Facing.Southeast);
      const turn = tankSession.currentState.turn;

      // Forward N(1): 0 exit + 1 entry = 1 MP (committed end-to-end).
      const tankForward = runMode(
        tankSession,
        openOnlyGrid(tankSession, [north1]),
        tankWalk2,
        3,
      );
      expect(tankForward.bot.recorded[0].aiUnit.hullDown).toBe(true);
      expect(tankForward.bot.recorded[0].decision?.payload).toMatchObject({
        to: north1,
        facing: Facing.North,
        mpUsed: 1,
      });
      expect(movementPayloadsForTurn(tankForward.session, turn)).toEqual([
        expect.objectContaining({
          to: north1,
          facing: Facing.North,
          mpUsed: 1,
        }),
      ]);

      // SE(1) forwards: 2 turns + 1 entry = 3 MP > Walk 2 because tanks get no
      // GET_UP free turns. Backwards the rear needs 1 turn: 2 MP.
      const tankBacksOut = runMode(
        tankSession,
        openOnlyGrid(tankSession, [se1]),
        tankWalk2,
        3,
      );
      const backedOut = {
        to: se1,
        facing: Facing.Northwest,
        backward: true,
        mpUsed: 2,
      };
      expect(tankBacksOut.bot.recorded[0].decision?.payload).toMatchObject(
        backedOut,
      );
      expect(movementPayloadsForTurn(tankBacksOut.session, turn)).toEqual([
        expect.objectContaining(backedOut),
      ]);

      // Converted QuadVee in tracked vehicle mode: resolveRuntimeMovementCapability
      // flips movementMode from 'walk' to 'tracked' so BotPlayer drives out at 1 MP.
      const quadVeeSession = createEventSourcedMovementSession({
        hullDown: true,
        conversionMode: 'tracked',
      });
      const qvFrom = quadVeeSession.currentState.units['unit-player'].position;
      const qvNorth1 = hexNeighbor(qvFrom, Facing.North);
      const quadVeeBaseCap: IMovementCapability = {
        walkMP: 2,
        runMP: 2,
        jumpMP: 0,
        movementMode: 'walk',
        unitHeight: 1,
        unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
      };
      const quadVeeVehicleMode = runMode(
        quadVeeSession,
        openOnlyGrid(quadVeeSession, [qvNorth1]),
        quadVeeBaseCap,
        3,
      );
      expect(quadVeeVehicleMode.bot.recorded[0].capability.movementMode).toBe(
        'tracked',
      );
      expect(
        quadVeeVehicleMode.bot.recorded[0].decision?.payload,
      ).toMatchObject({
        to: qvNorth1,
        facing: Facing.North,
        mpUsed: 1,
      });
    },
  );
});
