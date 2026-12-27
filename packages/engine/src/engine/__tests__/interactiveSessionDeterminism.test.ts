/**
 * `add-sp-combat-determinism` task 3.1 — two fresh sessions of the same seed
 * and inputs must record deep-equal normalized event streams (design D6).
 * No golden sequences are asserted, only run-to-run equality.
 *
 * D7: the optional MaxTech heat-scale rule gates dice the default rules never
 * roll, so the pair also runs with it. The bot trims its fire to a heat budget,
 * so that fixture heats the units another way: every hex is fire terrain, whose
 * 5 heat a turn counts whatever the bot fires, and the units have no heat
 * sinks. Its heat-critical assertion keeps the coverage from being vacuous.
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  Facing,
  MovementType,
  type IHex,
  type IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import type { InteractiveSession } from '../InteractiveSession';
import type { IAdaptedUnit, IGameEngineConfig } from '../types';

import { GameEngine } from '../GameEngine';
import { createMinimalGrid } from '../GameEngine.helpers';
import { makeUnmountedLaser } from './attackSessionFixtures';

const DEFAULT_MAP_RADIUS = 6;
const DEFAULT_TURN_LIMIT = 8;
// 6 phases/turn * TURN_LIMIT, plus generous headroom so a legitimately
// slow-to-resolve battle isn't mistaken for a hung driver.
const DEFAULT_SAFETY_BOUND = 100;

const HEAT_MAP_RADIUS = 6;
const HEAT_TURN_LIMIT = 10;
const HEAT_SAFETY_BOUND = 120;

const DEFAULT_SEED = 704511;
const HEAT_SEED = 552019;

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: 0, r: -3 } : { q: 0, r: 3 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {
      head: 9,
      center_torso: 31,
      left_torso: 22,
      right_torso: 22,
      left_arm: 17,
      right_arm: 17,
      left_leg: 21,
      right_leg: 21,
    },
    structure: {
      head: 3,
      center_torso: 21,
      left_torso: 14,
      right_torso: 14,
      left_arm: 11,
      right_arm: 11,
      left_leg: 14,
      right_leg: 14,
    },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    weapons: [makeUnmountedLaser(`${id}-medium-laser`)],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeGameUnits(
  overrides: Partial<IGameUnit> = {},
): readonly IGameUnit[] {
  return [
    {
      id: 'player-1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'player-1',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
      ...overrides,
    },
    {
      id: 'opponent-1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'opponent-1',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
      ...overrides,
    },
  ];
}

function createFireGrid(radius: number): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map<string, IHex>();
  for (const [key, hex] of Array.from(base.hexes.entries())) {
    hexes.set(key, { ...hex, terrain: 'fire' });
  }
  return { config: base.config, hexes };
}

/**
 * Drive a fresh spectator-mode interactive session (bot AI on both
 * sides) to completion, bounded by `safetyBound` phase-advances so a
 * genuinely hung driver fails loudly instead of timing out the whole
 * suite.
 */
function driveSpectatorSessionToCompletion(
  session: InteractiveSession,
  safetyBound: number,
): void {
  let iterations = 0;
  while (!session.isGameOver() && iterations < safetyBound) {
    session.runAITurn(GameSide.Player);
    session.runAITurn(GameSide.Opponent);
    session.advancePhase();
    iterations += 1;
  }
  if (iterations >= safetyBound) {
    throw new Error(
      'driveSpectatorSessionToCompletion exceeded its safety bound — the ' +
        'session never reached game-over. Raise the bound only after ' +
        'confirming this is a legitimately slow battle, not a hung driver.',
    );
  }
}

/**
 * Strip the non-deterministic generated-id / wall-clock event fields
 * before comparison (R3): `id` (uuidv4, per-run random), `timestamp`
 * (wall-clock), and `gameId`: the two launches compared here pass no
 * session id, so their generated ids differ. Every other field — sequence,
 * turn, phase, type, actorId, visibility, side, and every roll-bearing
 * payload — stays in scope.
 */
function normalizeEventsForComparison(
  events: readonly IGameEvent[],
): readonly unknown[] {
  return events.map(
    ({ id: _id, timestamp: _timestamp, gameId: _gameId, ...rest }) => rest,
  );
}

/** Count normalized events that are a Heat-phase critical hit — the
 * MaxTech heat-scale location-roller's signature (the only OTHER
 * Heat-phase `CriticalHit` producer is the ammo-explosion path, which
 * this fixture's energy-only, `ammoPerTon: -1` weapons never reach). */
function countHeatCriticalHits(normalizedEvents: readonly unknown[]): number {
  return normalizedEvents.filter(
    (event) =>
      (event as { type?: string; phase?: string }).type ===
        GameEventType.CriticalHit &&
      (event as { type?: string; phase?: string }).phase === GamePhase.Heat,
  ).length;
}

/**
 * Run two engines of one config to the end, each on its own session and units:
 * both must finish and record the same normalized stream, which is returned.
 */
function expectSameRuns(
  config: IGameEngineConfig,
  safetyBound: number,
  overrides: Partial<IGameUnit> = {},
): readonly unknown[] {
  const engineA = new GameEngine(config);
  const engineB = new GameEngine(config);
  const launch = (engine: GameEngine) =>
    engine.createInteractiveSession(
      [makeAdaptedUnit('player-1', GameSide.Player)],
      [makeAdaptedUnit('opponent-1', GameSide.Opponent)],
      makeGameUnits(overrides),
    );
  const sessionA = launch(engineA);
  const sessionB = launch(engineB);

  driveSpectatorSessionToCompletion(sessionA, safetyBound);
  driveSpectatorSessionToCompletion(sessionB, safetyBound);

  expect(sessionA.isGameOver()).toBe(true);
  expect(sessionB.isGameOver()).toBe(true);

  const normA = normalizeEventsForComparison(sessionA.getSession().events);
  const normB = normalizeEventsForComparison(sessionB.getSession().events);

  // No golden values (design D6) — run-to-run equality only.
  expect(normA.length).toBeGreaterThan(0);
  expect(normA).toEqual(normB);
  return normA;
}

describe('InteractiveSession fresh-session determinism (add-sp-combat-determinism D6/D7, task 3.1)', () => {
  it('same seed, default rules: two fresh spectator sessions produce identical normalized event streams', () => {
    expectSameRuns(
      {
        seed: DEFAULT_SEED,
        mapRadius: DEFAULT_MAP_RADIUS,
        turnLimit: DEFAULT_TURN_LIMIT,
        grid: createMinimalGrid(DEFAULT_MAP_RADIUS),
      },
      DEFAULT_SAFETY_BOUND,
    );
  });

  it('same seed, maxtech-heat-scale rule: two fresh spectator sessions produce identical normalized event streams, including the heat-crit dice path', () => {
    const normA = expectSameRuns(
      {
        seed: HEAT_SEED,
        mapRadius: HEAT_MAP_RADIUS,
        turnLimit: HEAT_TURN_LIMIT,
        grid: createFireGrid(HEAT_MAP_RADIUS),
        optionalRules: ['maxtech-heat-scale'],
      },
      HEAT_SAFETY_BOUND,
      { heatSinks: 0 },
    );

    // Coverage sanity (not vacuous): the fire-terrain fixture must have
    // actually pushed heat past the MaxTech critical-location threshold
    // (36) at least once, or this variant proves nothing beyond the
    // default-rules run. A count of 0 here means the fixture stopped
    // reaching the rule-gated code — tighten the fixture, don't delete
    // the assertion.
    expect(countHeatCriticalHits(normA)).toBeGreaterThan(0);
  });
});
