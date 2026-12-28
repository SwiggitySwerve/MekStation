/** Sessions, grids and the whole-phase route of the AI posture suites. */
import type {
  IGameConfig,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { Facing, GamePhase, GameSide, MovementType } from '@/types/gameplay';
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
  declareMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { runMovementPhase } from '../GameEngine.phases';

export function makeConfig(): IGameConfig {
  return {
    mapRadius: 7,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

/** A tracked vehicle's armor and structure, new on each call. */
export function vehiclePoints() {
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
  return { armor, structure };
}

export function opponentUnit(): IGameUnit {
  return {
    id: 'unit-opponent',
    name: 'Marauder',
    side: GameSide.Opponent,
    unitRef: 'marauder-mad-3r',
    pilotRef: 'pilot-opponent',
    gunnery: 4,
    piloting: 5,
  };
}

export function advanceToNextMovementPhase(
  session: IGameSession,
): IGameSession {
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

/**
 * Start the game, reach Turn 1 Movement and face `unit-player` North, so the
 * directional hexes (N1, S1, S2, SE1) are uniform.
 */
export function openFirstMovement(created: IGameSession): IGameSession {
  let session = startGame(created, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session);
  return appendEvent(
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
}

export function declareHullDown(
  session: IGameSession,
  pos: IHexCoordinate,
): IGameSession {
  return declareMovement(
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

/** Lost locations, a conversion, then a fall and a stand, as asked. */
export function applyPostureEvents(
  opened: IGameSession,
  options: {
    readonly destroyedLocations?: readonly string[];
    readonly conversionMode?: 'tracked';
    readonly prone?: boolean;
    readonly stoodThisTurn?: boolean;
  },
): IGameSession {
  let session = opened;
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

export function openOnlyGrid(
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

export type RunRoute = (
  session: IGameSession,
  grid: IHexGrid,
  capability: IMovementCapability,
  bot: BotPlayer,
  d6Roller?: D6Roller,
) => IGameSession;

export const runComplete: RunRoute = (
  session,
  grid,
  capability,
  bot,
  d6Roller,
) =>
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
