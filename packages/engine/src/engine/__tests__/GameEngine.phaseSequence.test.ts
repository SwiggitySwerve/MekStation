/**
 * Wave 4 C3 PR1 — `runToCompletion` drives the phase loop with six
 * hard-coded `advancePhase` calls. This pins that its PhaseChanged stream
 * is exactly the shared GamePhase table, turn after turn, so the loop and
 * the table cannot drift apart.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IInitiativeRolledPayload,
  IPhaseChangedPayload,
} from '@/types/gameplay';

import { gameUnit } from '@/__tests__/helpers/roster';
import {
  GAME_PHASE_ORDER,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  TerrainType,
} from '@/types/gameplay';
import { Facing, MovementType } from '@/types/gameplay/HexGridInterfaces';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';
import { makeGrid } from './attackSessionFixtures';

const WEAPON: IWeapon = {
  id: 'ml',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
};

function unit(
  id: string,
  side: GameSide,
  position: { q: number; r: number },
): IAdaptedUnit {
  return {
    id,
    side,
    position,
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
    weapons: [{ ...WEAPON, id: `${id}-ml` }],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

describe('GameEngine.runToCompletion phase sequence', () => {
  it('emits PhaseChanged edges that are exactly the GamePhase table, every turn', () => {
    const session = new GameEngine({ seed: 42, turnLimit: 2 }).runToCompletion(
      [unit('player-1', GameSide.Player, { q: 0, r: -4 })],
      [unit('opponent-1', GameSide.Opponent, { q: 0, r: 4 })],
      [
        gameUnit('player-1', GameSide.Player),
        gameUnit('opponent-1', GameSide.Opponent),
      ],
    );

    const changes = session.events
      .filter((event) => event.type === GameEventType.PhaseChanged)
      .map((event) => ({
        turn: event.turn,
        ...(event.payload as IPhaseChangedPayload),
      }));

    // Turn 1 runs the full cycle (six edges, ending End -> Initiative). The
    // final turn stops at the turn limit before that closing advance, so it
    // has five edges: 6 + 5.
    expect(changes.length).toBe(GAME_PHASE_ORDER.length * 2 - 1);

    changes.forEach((change, index) => {
      expect(change.toPhase).toBe(nextPhase(change.fromPhase));
      expect(change.fromPhase).toBe(GAME_PHASE_ORDER[index % 6]);
      if (index > 0) {
        expect(change.fromPhase).toBe(changes[index - 1].toPhase);
      }
    });

    // Turn number bumps exactly on the End -> Initiative edge.
    const turns = changes.map((change) => change.turn);
    expect(turns).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2]);
    expect(changes[5].toPhase).toBe(GamePhase.Initiative);
  });
});

it('lets the side the initiative put first act first in every phase', () => {
  const engine = new GameEngine({ seed: 3, mapRadius: 5, turnLimit: 12 });
  const { events } = engine.runToCompletion(
    [
      unit('p1', GameSide.Player, { q: 0, r: 2 }),
      unit('p2', GameSide.Player, { q: 1, r: 2 }),
    ],
    [
      unit('o1', GameSide.Opponent, { q: 0, r: -2 }),
      unit('o2', GameSide.Opponent, { q: 1, r: -2 }),
    ],
    [
      gameUnit('p1', GameSide.Player),
      gameUnit('p2', GameSide.Player),
      gameUnit('o1', GameSide.Opponent),
      gameUnit('o2', GameSide.Opponent),
    ],
  );
  const led = events.flatMap(({ type, turn, payload }) => {
    if (type !== GameEventType.InitiativeRolled) return [];
    const { movesFirst } = payload as IInitiativeRolledPayload;
    return [GameEventType.MovementLocked, GameEventType.AttackLocked].flatMap(
      (lock) => {
        const first = events.find(
          (event) => event.type === lock && event.turn === turn,
        )?.actorId;
        return first ? [{ movesFirst, first: first[0] }] : [];
      },
    );
  });
  // Both sides lead in some turn, and the one that leads acts first.
  expect(new Set(led.map(({ movesFirst }) => movesFirst)).size).toBe(2);
  expect(
    led.filter(({ movesFirst, first }) => movesFirst[0] !== first),
  ).toEqual([]);
});

it('checks for a breach after ammunition explodes from heat in thin air', () => {
  const grid = makeGrid(4);
  const terrain = JSON.stringify([{ type: TerrainType.Fire, level: 1 }]);
  for (const [key, hex] of Array.from(grid.hexes)) {
    grid.hexes.set(key, { ...hex, terrain });
  }
  const b = unit('b', GameSide.Opponent, { q: 0, r: 2 });
  // No heat sinks in a fire, with one AC/2 round left to cook off.
  const hot = {
    ...gameUnit('b', GameSide.Opponent),
    heatSinks: 0,
    armorByLocation: { ...b.armor, right_torso_rear: 0 },
    ammoConstruction: [
      {
        binId: 'rt-last-round',
        weaponType: 'AC/2',
        location: 'right_torso',
        maxRounds: 1,
        damagePerRound: 2,
        isExplosive: true,
      },
    ],
  };
  const { events } = new GameEngine({
    seed: 3,
    turnLimit: 8,
    grid,
    environmentalConditions: createEnvironmentalConditions({
      atmosphere: 'trace',
    }),
    sequencedTurns: false,
  }).runToCompletion(
    [unit('a', GameSide.Player, { q: 0, r: -2 })],
    [b],
    [gameUnit('a', GameSide.Player), hot],
  );

  const at = events.findIndex(
    ({ type }) => type === GameEventType.AmmoExplosion,
  );
  expect(events[at]).toMatchObject({
    phase: GamePhase.Heat,
    payload: { location: 'right_torso' },
  });
  const breached = events.flatMap(({ type, turn, payload }) =>
    type === GameEventType.LocationBreached && turn === events[at].turn
      ? [(payload as { location: string }).location]
      : [],
  );
  expect(breached).toEqual(['right_torso', 'right_arm']);
});
