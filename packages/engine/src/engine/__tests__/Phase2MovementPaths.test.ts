/**
 * Phase 2.1 independent movement examples: the same hand-worked move
 * submitted through every production movement path, checked for MP spent,
 * hexes entered (distance) and the target movement modifier (TMM) that the
 * to-hit calculation reads before any dice roll.
 *
 * Rule sources (no published page was verified in this checkout, so every
 * rule is cited from pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587,
 * `goalPins.megamek` in config/reference-policy/derivation.json):
 * - 1 MP to enter a hex: `common/moves/MoveStep.java:3293` (`mp = 1`).
 * - Depth-1 water costs a standing Mek +1 MP (wading, not submerged):
 *   `MoveStep.java:3457-3458`; running into it is prohibited
 *   (`MoveStep.java:766-775`), so that example walks.
 * - Each level of elevation change costs +1 MP: `MoveStep.java:3575`.
 * - Each facing change costs 1 MP (0 while jumping):
 *   `common/moves/TurnStep.java:77-79`.
 * - Distance grows by 1 per hex entered and never for a turn:
 *   `MoveStep.java:580` (`addDistance(1)` in `compileMove`).
 * - TMM reads that distance (`entity.delta_distance`):
 *   `common/compute/Compute.java:3056-3060`; 0 hexes and not jumped gives
 *   no modifier (`:3102-3104`); 3-4 hexes give +1 (`:3124-3125`).
 *
 * Unit: a 5/8/3 BattleMech starting at the player start hex facing North.
 * All offsets are axial (q, r) from that start; North is (0, -1).
 */
import { describe, expect, it } from '@jest/globals';

import type {
  IMovementEvent,
  IRetreatEvent,
} from '@/simulation/ai/AIPlayerEvents';
import type { IAIUnitState } from '@/simulation/ai/types';

import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  type IGameConfig,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';

import { runMovementPhase } from '../GameEngine.phases';
import { applyInteractiveSessionMovement } from '../InteractiveSession.actions';
import { runInteractiveSessionAITurn } from '../InteractiveSession.ai';

const MEK: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 3 };
const UNIT_ID = 'unit-player';
const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

type Offset = readonly [number, number];

interface IHexSetup {
  readonly at: Offset;
  readonly terrain: string;
  readonly elevation: number;
}

interface IMovementExample {
  readonly name: string;
  /** Full path from the start hex (first entry is [0, 0]). */
  readonly offsets: readonly Offset[];
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly hexes?: readonly IHexSetup[];
  /** Hand-worked MP spent. */
  readonly mpUsed: number;
  /** Hand-worked hexes entered (MegaMek delta_distance). */
  readonly hexesMoved: number;
  /** Hand-worked TMM from Compute.java brackets. */
  readonly tmm: number;
}

const STRAIGHT_NORTH_4: readonly Offset[] = [
  [0, 0],
  [0, -1],
  [0, -2],
  [0, -3],
  [0, -4],
];

/**
 * The hand-worked examples. Every move below except the turn in place
 * enters the same 4 hexes, so TMM is +1 for all of them while the MP spent
 * differs (4, 5, 5, 6). A path that counts MP as distance moves the last
 * three into the 5-6 bracket (+2), and a turn in place to +1.
 */
const MOVEMENT_EXAMPLES: readonly IMovementExample[] = [
  {
    // 4 hexes x 1 MP, no turn. Clear control.
    name: 'clear, straight 4 hexes, no turn',
    offsets: STRAIGHT_NORTH_4,
    facing: Facing.North,
    movementType: MovementType.Run,
    mpUsed: 4,
    hexesMoved: 4,
    tmm: 1,
  },
  {
    // 4 hexes x 1 MP + 1 facing change (North -> Northwest) = 5 MP.
    name: 'clear, straight 4 hexes, then one final turn',
    offsets: STRAIGHT_NORTH_4,
    facing: Facing.Northwest,
    movementType: MovementType.Run,
    mpUsed: 5,
    hexesMoved: 4,
    tmm: 1,
  },
  {
    // Walking (running into water is prohibited): 1 + (1 + 1 water) + 1 + 1
    // = 5 MP, exactly the walk MP.
    name: 'walk through one depth-1 water hex',
    offsets: STRAIGHT_NORTH_4,
    facing: Facing.North,
    movementType: MovementType.Walk,
    hexes: [{ at: [0, -2], terrain: WATER_1, elevation: 0 }],
    mpUsed: 5,
    hexesMoved: 4,
    tmm: 1,
  },
  {
    // 1 + (1 + 1 up) + 1 + (1 + 1 down) = 6 MP.
    name: 'one level up and back down across the 4 hexes',
    offsets: STRAIGHT_NORTH_4,
    facing: Facing.North,
    movementType: MovementType.Run,
    hexes: [
      { at: [0, -2], terrain: '', elevation: 1 },
      { at: [0, -3], terrain: '', elevation: 1 },
    ],
    mpUsed: 6,
    hexesMoved: 4,
    tmm: 1,
  },
  {
    // North -> South is 3 facing changes = 3 MP; no hex entered, TMM 0.
    name: 'turn in place North to South',
    offsets: [[0, 0]],
    facing: Facing.South,
    movementType: MovementType.Walk,
    mpUsed: 3,
    hexesMoved: 0,
    tmm: 0,
  },
];

function makeConfig(): IGameConfig {
  return {
    mapRadius: 8,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function makeUnits(): readonly IGameUnit[] {
  return [
    {
      id: UNIT_ID,
      name: 'Player Mek',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'unit-opponent',
      name: 'Opponent Mek',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function createMovementPhaseSession(): IGameSession {
  let session = createGameSession(makeConfig(), makeUnits());
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return advancePhase(session);
}

function at(start: IHexCoordinate, [dq, dr]: Offset): IHexCoordinate {
  return { q: start.q + dq, r: start.r + dr };
}

function buildGrid(
  start: IHexCoordinate,
  setups: readonly IHexSetup[] = [],
): IHexGrid {
  const grid = createHexGrid({ radius: 8 });
  const hexes = new Map(grid.hexes);
  for (const setup of setups) {
    const key = coordToKey(at(start, setup.at));
    const hex = hexes.get(key);
    if (!hex) throw new Error(`Missing test hex ${key}`);
    hexes.set(key, {
      ...hex,
      terrain: setup.terrain,
      elevation: setup.elevation,
    });
  }
  return { ...grid, hexes };
}

class ScriptedMoveBot extends BotPlayer {
  constructor(
    private readonly to: IHexCoordinate,
    private readonly facing: Facing,
    private readonly movementType: MovementType,
  ) {
    super(new SeededRandom(2101));
  }

  override evaluateRetreat(): IRetreatEvent | null {
    return null;
  }

  override playMovementPhase(unit: IAIUnitState): IMovementEvent | null {
    if (unit.unitId !== UNIT_ID) return null;
    return {
      type: GameEventType.MovementDeclared,
      payload: {
        unitId: unit.unitId,
        from: unit.position,
        to: this.to,
        facing: this.facing,
        movementType: this.movementType,
        // Both AI paths recompute MP; this value is never read.
        mpUsed: 0,
        heatGenerated: 0,
      },
    };
  }
}

type MovementSubmission =
  | 'player with explicit path'
  | 'player with destination only'
  | 'interactive AI'
  | 'complete-game AI';

interface IMovementObservation {
  readonly payload: IMovementDeclaredPayload | undefined;
  readonly hexesMovedThisTurn: number;
  readonly tmm: number;
}

function latestMovementPayload(
  session: IGameSession,
): IMovementDeclaredPayload | undefined {
  const event = [...session.events]
    .reverse()
    .find((entry) => entry.type === GameEventType.MovementDeclared);
  return event?.payload as IMovementDeclaredPayload | undefined;
}

function submitExample(
  example: IMovementExample,
  submission: MovementSubmission,
): IMovementObservation {
  const session = createMovementPhaseSession();
  const unit = session.currentState.units[UNIT_ID];
  if (unit.facing !== Facing.North) {
    throw new Error(`Expected the start facing North, got ${unit.facing}`);
  }
  const start = unit.position;
  const path = example.offsets.map((offset) => at(start, offset));
  const to = path[path.length - 1];
  const grid = buildGrid(start, example.hexes);
  const movementByUnit = new Map([[UNIT_ID, MEK]]);

  let next: IGameSession;
  switch (submission) {
    case 'player with explicit path':
    case 'player with destination only':
      next = applyInteractiveSessionMovement({
        session,
        grid,
        movementByUnit,
        unitId: UNIT_ID,
        to,
        facing: example.facing,
        movementType: example.movementType,
        path: submission === 'player with explicit path' ? path : undefined,
        // Every check on the way passes, so the move is walked in full.
        diceRoller: diceRollerFromD6(() => 6),
      });
      break;
    case 'interactive AI': {
      let current = session;
      runInteractiveSessionAITurn(
        {
          side: GameSide.Player,
          getSession: () => current,
          setSession: (value) => {
            current = value;
          },
          appendAndPersistEvent: (event: IGameEvent) => {
            current = appendEvent(current, event);
          },
          weaponsByUnit: new Map(),
          movementByUnit,
          gunneryByUnit: new Map(),
          pilotingByUnit: new Map(),
          tonnageByUnit: new Map(),
          grid,
          botPlayer: new ScriptedMoveBot(
            to,
            example.facing,
            example.movementType,
          ),
          d6Roller: () => 6,
        },
        UNIT_ID,
      );
      next = current;
      break;
    }
    case 'complete-game AI':
      next = runMovementPhase(
        session,
        grid,
        new ScriptedMoveBot(to, example.facing, example.movementType),
        new Map(),
        movementByUnit,
        new Map(),
        () => 6,
      );
      break;
  }

  const moved = next.currentState.units[UNIT_ID];
  const target = buildWeaponAttackTargetToHitState(moved, false);
  return {
    payload: latestMovementPayload(next),
    hexesMovedThisTurn: moved.hexesMovedThisTurn,
    tmm: calculateTMM(target.movementType, target.hexesMoved).value,
  };
}

const SUBMISSIONS: readonly MovementSubmission[] = [
  'player with explicit path',
  'player with destination only',
  'interactive AI',
  'complete-game AI',
];

/**
 * Expected red at d5b4184e8 plus the Phase 1 tree, by owner:
 * - Both AI paths declare without `hexesMoved` (InteractiveSession.ai.ts:208-219,
 *   GameEngine.phases.ts:195-205), so the reducer stores MP as distance
 *   (packages/engine/src/utils/gameplay/gameState/actionLocking.ts:77): final turn, water and
 *   turn in place gain +1 TMM.
 * - Destination only drops the final turn
 *   (packages/engine/src/utils/gameplay/movement/commitValidation.ts:207-208).
 * - Up-and-down elevation: the projection takes an 8 MP detour and
 *   validateMovement prices 9 MP, so the AI does not move at all.
 * The clear control passes everywhere because its MP equals its distance.
 */
describe('Phase 2.1 movement: every submission path gives the hand-worked MP, distance and TMM', () => {
  for (const example of MOVEMENT_EXAMPLES) {
    describe(example.name, () => {
      it.each(SUBMISSIONS)('%s', (submission) => {
        const observed = submitExample(example, submission);

        expect({
          mpUsed: observed.payload?.mpUsed,
          hexesMovedThisTurn: observed.hexesMovedThisTurn,
          tmm: observed.tmm,
        }).toEqual({
          mpUsed: example.mpUsed,
          hexesMovedThisTurn: example.hexesMoved,
          tmm: example.tmm,
        });
      });
    });
  }
});

/**
 * Movement and replay: preserve old recordings and require explicit
 * distance on new events. Old events without the field still fold to
 * `mpUsed`, so the field, not the state, carries the fact through replay.
 */
describe('Phase 2.1 movement: each new movement event records its distance', () => {
  it.each(SUBMISSIONS)('%s, clear control', (submission) => {
    const observed = submitExample(MOVEMENT_EXAMPLES[0], submission);

    expect(observed.payload?.hexesMoved).toBe(MOVEMENT_EXAMPLES[0].hexesMoved);
  });
});
