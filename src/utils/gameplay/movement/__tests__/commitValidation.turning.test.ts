/**
 * Lock In (`validateCommittedMovement`) prices a supplied ground path's
 * facing changes through the shared turning owner
 * (`calculateGroundPathTurningMpCost`), the same rule the projection, the
 * composer router, `validateMovement` and MoveAI use.
 *
 * Pin: MegaMek `TurnStep.java:76-79` charges 1 MP per facing change, free
 * while jumping; a final facing is more TURN steps, priced the same way.
 */
import type { IGameUnit } from '@/types/gameplay';

import {
  finalFacingTurningMpCost,
  resolveIntentHoverPreview,
  resolveWaypointClick,
} from '@/components/gameplay/pages/gameSession/GameSessionPage.movementIntent';
import {
  appendWaypointReducer,
  intentToMovementDeclaration,
  resetCompositionReducer,
  selectBudgetOptions,
  selectLedgerTotalMp,
  setFinalFacingReducer,
} from '@/stores/useGameplayStore.movementIntent';
import { GameSide, type ILocomotionLeg } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  hydrateGameSessionFromEvents,
  replayToSequence,
  startGame,
} from '@/utils/gameplay/gameSession';
import { hexDistance, hexEquals } from '@/utils/gameplay/hexMath';

import {
  calculateFinalFacingTurningMpCost,
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from '../eventPath';
import { routeLeg } from '../intentRouting';
import {
  Facing,
  MovementType,
  TerrainType,
  createHexGrid,
  deriveReachableHexes,
  makeUnitAtOrigin,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
} from './reachable.test-helpers';

const N = (n: number): IHexCoordinate => ({ q: 0, r: -n });
const WATER = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

/** Water at N2 and N3 forces the composed route around them. */
function detourGrid(): IHexGrid {
  return setHex(setHex(createHexGrid({ radius: 8 }), N(2), WATER), N(3), WATER);
}

/** The composer's path for clicks N1 then N4 (row 2.5.27 repro): 5 hexes, 3 turns. */
const DETOUR_PATH: readonly IHexCoordinate[] = [
  { q: 0, r: 0 },
  N(1),
  { q: 1, r: -2 },
  { q: 1, r: -3 },
  { q: 1, r: -4 },
  N(4),
];

function lockIn(input: {
  readonly grid?: IHexGrid;
  readonly unit?: IUnitGameState;
  readonly path: readonly IHexCoordinate[];
  readonly facing?: Facing;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
}) {
  const unit = input.unit ?? makeUnitAtOrigin();
  return validateCommittedMovement({
    grid: input.grid ?? createHexGrid({ radius: 8 }),
    unit,
    to: input.path[input.path.length - 1],
    facing: input.facing ?? facingForPathEnd(input.path, unit.facing),
    movementType: input.movementType,
    capability: input.capability,
    path: input.path,
  });
}

describe('Lock In charges turning on a supplied path', () => {
  it('commits the detour at its full 8 MP: 5 hexes + 3 turns (was 5)', () => {
    const result = lockIn({
      grid: detourGrid(),
      path: DETOUR_PATH,
      movementType: MovementType.Run,
      capability: { walkMP: 3, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 8 });
    expect(result.valid && result.path).toEqual(DETOUR_PATH);
  });

  it('keeps refusing the detour as a Run at 7 MP (the projection path is the detour)', () => {
    expect(
      lockIn({
        grid: detourGrid(),
        path: DETOUR_PATH,
        movementType: MovementType.Run,
        capability: { walkMP: 3, runMP: 7, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 8 });
  });

  it('refuses a turning detour the projection reaches straight (water at N2)', () => {
    // Projection to N3: straight through the water, 1 + 2 + 1 = 4 MP, no turns.
    // Supplied: around the water, 4 terrain MP + 3 turns = 7 MP.
    const grid = setHex(createHexGrid({ radius: 8 }), N(2), WATER);
    const path = [{ q: 0, r: 0 }, N(1), { q: 1, r: -2 }, { q: 1, r: -3 }, N(3)];

    expect(
      lockIn({
        grid,
        path,
        movementType: MovementType.Walk,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }),
    ).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 7,
      details:
        'Committed movement path costs 7 MP including turning +3, but only 4 MP is available',
    });
    expect(
      lockIn({
        grid,
        path,
        movementType: MovementType.Run,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 7 });
    expect(
      lockIn({
        grid,
        path,
        movementType: MovementType.Run,
        capability: { walkMP: 4, runMP: 7, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 7 });
  });

  it('leaves a straight path with no turns unchanged', () => {
    const result = lockIn({
      path: [{ q: 0, r: 0 }, N(1), N(2), N(3)],
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('refuses a two-turn path whose terrain fits but terrain plus turns does not', () => {
    // N, NE, N: 3 hexes + 2 turns = 5 MP.
    const path = [{ q: 0, r: 0 }, N(1), { q: 1, r: -2 }, { q: 1, r: -3 }];

    expect(
      lockIn({
        path,
        movementType: MovementType.Walk,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }),
    ).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 5,
      details:
        'Committed movement path costs 5 MP including turning +2, but only 4 MP is available',
    });
    expect(
      lockIn({
        path,
        movementType: MovementType.Walk,
        capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('charges the turn to the declared final facing at the destination', () => {
    const path = [{ q: 0, r: 0 }, N(1), N(2)];
    const capability = { walkMP: 4, runMP: 6, jumpMP: 0 };

    // Arrive facing North, then turn to South: 2 hexes + 3 turns = 5 MP.
    expect(
      lockIn({
        path,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability,
      }),
    ).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
      mpCost: 5,
      details:
        'Committed movement path costs 5 MP including turning +3, but only 4 MP is available',
    });
    expect(
      lockIn({
        path,
        facing: Facing.Northeast,
        movementType: MovementType.Walk,
        capability,
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('charges a facing change in place', () => {
    expect(
      lockIn({
        path: [{ q: 0, r: 0 }],
        facing: Facing.Southeast,
        movementType: MovementType.Walk,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('keeps turns before the first hex free after standing up', () => {
    // Prone, facing North, one hex Southeast: stand 2 + 1 hex; the two turns
    // after GET_UP and before the first step are free (pin hasJustStood).
    const result = lockIn({
      unit: { ...makeUnitAtOrigin(), prone: true },
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('still charges a turn after the first hex when standing up', () => {
    // Prone, facing North: stand 2 + N, NE (2 hexes) + 1 turn after moving.
    const result = lockIn({
      unit: { ...makeUnitAtOrigin(), prone: true },
      path: [{ q: 0, r: 0 }, N(1), { q: 1, r: -2 }],
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('keeps turning free while jumping', () => {
    const path = [
      { q: 0, r: 0 },
      { q: 1, r: -1 },
      { q: 1, r: -2 },
    ];
    const result = lockIn({
      path,
      facing: Facing.South,
      movementType: MovementType.Jump,
      capability: { walkMP: 4, runMP: 6, jumpMP: 2 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('keeps the Mek hull-down exit relief: GET_UP, then a free turn before the first hex', () => {
    // Hull-down, facing North, one hex Northeast at Walk 4: hull-down exit 2
    // + 1 hex; the turn before the first hex is free (exit is a GET_UP).
    const result = lockIn({
      unit: { ...makeUnitAtOrigin(), hullDown: true },
      path: [
        { q: 0, r: 0 },
        { q: 1, r: -1 },
      ],
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 3 });
  });

  it('keeps a turn in place free after standing up', () => {
    // Prone, stands (2 MP) and turns to Southeast without leaving the hex.
    const result = lockIn({
      unit: { ...makeUnitAtOrigin(), prone: true },
      path: [{ q: 0, r: 0 }],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('grants no free turns for a pending conversion reserve (only standing does)', () => {
    // 1 MP conversion reserve + 2 turns + 1 hex Southeast; the reserve is not
    // a GET_UP, so the turns before the first hex are charged.
    const result = lockIn({
      unit: {
        ...makeUnitAtOrigin(),
        pendingConversionStepCount: 1,
        pendingConversionMpCost: 1,
      },
      path: [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
      ],
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 4 });
  });
});

describe('Lock In turns: infantry and BattleArmor turn for free (TurnStep.java:76-79)', () => {
  const INFANTRY_CAPABILITY: IMovementCapability = {
    walkMP: 1,
    runMP: 1,
    jumpMP: 0,
    movementTerrainProfile: 'infantry',
    movementHeatProfile: 'none',
    turnsAreFree: true,
  };

  it('accepts conventional infantry moving 1 hex and turning to a final facing at Walk 1', () => {
    const result = lockIn({
      path: [{ q: 0, r: 0 }, N(1)],
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      capability: INFANTRY_CAPABILITY,
    });

    expect(result).toMatchObject({ valid: true, mpCost: 1 });
  });

  it('charges BattleArmor nothing for a facing change in place', () => {
    const result = lockIn({
      path: [{ q: 0, r: 0 }],
      facing: Facing.Northeast,
      movementType: MovementType.Walk,
      capability: { ...INFANTRY_CAPABILITY, jumpMP: 3 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 0 });
  });

  it('charges BattleArmor only the hexes on a turning path', () => {
    // N, then Southeast (2 hexsides), then final facing South (1 hexside).
    const result = lockIn({
      path: [{ q: 0, r: 0 }, N(1), { q: 1, r: -1 }],
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { ...INFANTRY_CAPABILITY, walkMP: 2, runMP: 2 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('still charges a BattleMech the same turning path', () => {
    const result = lockIn({
      path: [{ q: 0, r: 0 }, N(1), { q: 1, r: -1 }],
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 5, runMP: 8, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 5 });
  });
});

describe('Lock In turns: a tripod pays only the first of consecutive turns (TurnStep.java:90-96)', () => {
  const TRIPOD = (): IUnitGameState => ({
    ...makeUnitAtOrigin(),
    isTripod: true,
  });

  it('accepts 1 hex then a 3-hexside final facing at Walk 3 for 2 MP', () => {
    const result = lockIn({
      unit: TRIPOD(),
      path: [{ q: 0, r: 0 }, N(1)],
      facing: Facing.South,
      movementType: MovementType.Walk,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
    });

    expect(result).toMatchObject({ valid: true, mpCost: 2 });
  });

  it('pays 1 MP for each separate run of turns', () => {
    // N, Southeast (2 hexsides: 1 MP), final facing South (1 hexside: 1 MP).
    const path = [{ q: 0, r: 0 }, N(1), { q: 1, r: -1 }];

    expect(
      lockIn({
        unit: TRIPOD(),
        path,
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: true, mpCost: 4 });
  });

  it.each(['left_leg', 'center_leg'])(
    'pays every turn once a leg is destroyed (%s)',
    (leg) => {
      const result = lockIn({
        unit: { ...TRIPOD(), destroyedLocations: [leg] },
        path: [{ q: 0, r: 0 }, N(1)],
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: { walkMP: 8, runMP: 12, jumpMP: 0 },
      });

      expect(result).toMatchObject({ valid: true, mpCost: 4 });
    },
  );

  it('pays every turn when the unit is not a tripod', () => {
    expect(
      lockIn({
        path: [{ q: 0, r: 0 }, N(1)],
        facing: Facing.South,
        movementType: MovementType.Walk,
        capability: { walkMP: 3, runMP: 5, jumpMP: 0 },
      }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP', mpCost: 4 });
  });
});

describe('the turning owner stays byte-identical for callers that do not opt in', () => {
  const PATH = [{ q: 0, r: 0 }, N(1), { q: 1, r: -1 }];

  it('charges every hexside without turn rules', () => {
    expect(
      calculateGroundPathTurningMpCost({
        path: PATH,
        fromFacing: Facing.North,
        toFacing: Facing.South,
      }),
    ).toBe(3);
  });

  it('applies only the rules a caller passes', () => {
    expect(
      calculateGroundPathTurningMpCost({
        path: PATH,
        fromFacing: Facing.North,
        toFacing: Facing.South,
        turnRules: {
          turnsAreFree: true,
          onlyFirstOfConsecutiveTurnsCosts: false,
        },
      }),
    ).toBe(0);
    expect(
      calculateGroundPathTurningMpCost({
        path: PATH,
        fromFacing: Facing.North,
        toFacing: Facing.South,
        turnRules: {
          turnsAreFree: false,
          onlyFirstOfConsecutiveTurnsCosts: true,
        },
      }),
    ).toBe(2);
  });
});

describe('Lock In agrees with the projection on its own cheapest path', () => {
  const FACINGS: readonly Facing[] = [
    Facing.North,
    Facing.Northeast,
    Facing.Southeast,
    Facing.South,
    Facing.Southwest,
    Facing.Northwest,
  ];

  function lcg(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  const TERRAINS = [
    terrainStringFromFeatures([{ type: TerrainType.LightWoods, level: 1 }]),
    terrainStringFromFeatures([{ type: TerrainType.Rough, level: 1 }]),
    WATER,
  ];

  function randomGrid(random: () => number): IHexGrid {
    let grid = createHexGrid({ radius: 6 });
    for (const hex of grid.hexes.values()) {
      if (hex.coord.q === 0 && hex.coord.r === 0) continue;
      const roll = random();
      if (roll < 0.3) {
        grid = setHex(
          grid,
          hex.coord,
          TERRAINS[Math.floor(random() * TERRAINS.length)],
        );
      } else if (roll < 0.4) {
        grid = setHex(grid, hex.coord, '', 1);
      }
    }
    return grid;
  }

  it('accepts every sampled envelope hex at the projection cost (seeded)', () => {
    const random = lcg(0x2527);
    const capability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const mismatches: string[] = [];
    let turningSamples = 0;
    let samples = 0;

    for (let trial = 0; trial < 12; trial++) {
      const grid = randomGrid(random);
      const unit = {
        ...makeUnitAtOrigin(),
        facing: FACINGS[Math.floor(random() * FACINGS.length)],
      };
      for (const movementType of [MovementType.Walk, MovementType.Run]) {
        const envelope = deriveReachableHexes(
          unit,
          movementType,
          grid,
          capability,
        );
        for (const hex of envelope) {
          if (!hex.reachable || !hex.path || hex.path.length < 2) continue;
          if (random() > 0.35) continue;
          samples++;
          const facing = facingForPathEnd(hex.path, unit.facing);
          if (
            calculateGroundPathTurningMpCost({
              path: hex.path,
              fromFacing: unit.facing,
              toFacing: facing,
            }) > 0
          ) {
            turningSamples++;
          }
          const result = validateCommittedMovement({
            grid,
            unit,
            to: hex.hex,
            facing,
            movementType,
            capability,
            path: hex.path,
          });
          if (!result.valid || result.mpCost !== hex.mpCost) {
            mismatches.push(
              `trial ${trial} ${movementType} (${hex.hex.q},${hex.hex.r}) projection ${hex.mpCost} lockIn ${
                result.valid ? result.mpCost : result.details
              }`,
            );
          }
        }
      }
    }

    expect(samples).toBeGreaterThan(100);
    expect(turningSamples).toBeGreaterThan(50);
    expect(mismatches).toEqual([]);
  });

  it('composer ledger, budgets and Lock In agree on random final facings (seeded)', () => {
    // The composer flow: route a leg from the unit, pick a random final
    // facing (priced by the ledger), then Lock In each candidate mode. Each
    // budget is checked against its own ledger total: Jump turns free.
    const random = lcg(0x2528);
    const capability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    const mismatches: string[] = [];
    let pricedFacings = 0;
    let jumpSamples = 0;
    let jumpPricedFacings = 0;
    let refusals = 0;
    let samples = 0;

    for (let trial = 0; trial < 12; trial++) {
      const grid = randomGrid(random);
      const unit = {
        ...makeUnitAtOrigin(),
        facing: FACINGS[Math.floor(random() * FACINGS.length)],
      };
      const route = (to: IHexCoordinate, mode: MovementType) =>
        routeLeg({
          unitId: unit.id,
          grid,
          from: { hex: unit.position, facing: unit.facing },
          to,
          mode,
          capability,
          currentHeat: 0,
          consumedMp: 0,
          startsMove: true,
        });
      /** Compose `leg` + `finalFacing`, then Lock In each of `modes`. */
      const lockInEachBudget = (
        leg: ILocomotionLeg,
        finalFacing: Facing,
        modes: readonly MovementType[],
      ): number => {
        const path = [unit.position, ...leg.path];
        const facingMp = calculateFinalFacingTurningMpCost({
          path,
          fromFacing: unit.facing,
          toFacing: finalFacing,
        });
        const intent = setFinalFacingReducer(
          appendWaypointReducer(
            resetCompositionReducer(),
            leg,
            facingForPathEnd(path, unit.facing),
          ),
          finalFacing,
          facingMp,
        );
        const budgets = selectBudgetOptions(intent, {
          capability,
          currentHeat: 0,
        }).filter((budget) => modes.includes(budget.mode));
        expect(budgets.map((budget) => budget.mode)).toEqual(modes);

        for (const budget of budgets) {
          const declaration = intentToMovementDeclaration(
            intent,
            budget.mode,
            unit.position,
            unit.facing,
          );
          if (!declaration) throw new Error('no declaration');
          const result = validateCommittedMovement({
            grid,
            unit,
            to: declaration.destination,
            facing: declaration.facing,
            movementType: declaration.movementType,
            capability,
            path: declaration.path,
          });
          if (!result.valid) refusals++;
          const agrees = budget.affordable
            ? result.valid && result.mpCost === budget.ledgerMp
            : !result.valid;
          if (!agrees) {
            mismatches.push(
              `trial ${trial} ${budget.mode} (${leg.to.hex.q},${leg.to.hex.r}) facing ${finalFacing} ledger ${budget.ledgerMp} affordable ${budget.affordable} lockIn ${
                result.valid ? result.mpCost : result.details
              }`,
            );
          }
        }
        return facingMp;
      };

      const envelope = deriveReachableHexes(
        unit,
        MovementType.Run,
        grid,
        capability,
      );
      for (const hex of envelope) {
        if (!hex.reachable || !hex.path || hex.path.length < 2) continue;
        if (random() > 0.35) continue;
        const leg = route(hex.hex, MovementType.Run);
        if (!leg) continue;
        samples++;
        const finalFacing = FACINGS[Math.floor(random() * FACINGS.length)];
        if (
          lockInEachBudget(leg, finalFacing, [
            MovementType.Walk,
            MovementType.Run,
          ]) > 0
        ) {
          pricedFacings++;
        }
      }

      // Jump on a Jump-routed leg. A ground-routed leg, or a jump leg the
      // composer charges ground turns for, is priced unlike a Jump before any
      // facing is picked (pre-existing), so only legs priced as Lock In prices
      // a jump (1 MP per hex of distance) are compared.
      for (const hex of deriveReachableHexes(
        unit,
        MovementType.Jump,
        grid,
        capability,
      )) {
        if (!hex.reachable || hexEquals(hex.hex, unit.position)) continue;
        const jumpLeg = route(hex.hex, MovementType.Jump);
        if (
          !jumpLeg ||
          jumpLeg.mpCost !== hexDistance(unit.position, hex.hex)
        ) {
          continue;
        }
        jumpSamples++;
        const finalFacing = FACINGS[Math.floor(random() * FACINGS.length)];
        if (lockInEachBudget(jumpLeg, finalFacing, [MovementType.Jump]) > 0) {
          jumpPricedFacings++;
        }
      }
    }

    expect(samples).toBeGreaterThan(50);
    expect(pricedFacings).toBeGreaterThan(30);
    expect(jumpSamples).toBeGreaterThan(30);
    expect(jumpPricedFacings).toBeGreaterThan(20);
    expect(refusals).toBeGreaterThan(10);
    expect(mismatches).toEqual([]);
  });

  it('a hex added after a picked final facing is accepted, previewed and Locked In as appended (seeded)', () => {
    // The composer flow, row 2.5.35: click a hex, pick a random final facing,
    // click one more hex. Appending resets the facing to the new path end, so
    // the click is accepted exactly when it is without the pick, the hover
    // total is the appended ledger, and every budget agrees with Lock In.
    const random = lcg(0x2535);
    const capability = { walkMP: 4, runMP: 6, jumpMP: 0 };
    const budgetContext = { capability, currentHeat: 0 };
    const mismatches: string[] = [];
    let samples = 0;
    let appended = 0;
    let rescued = 0;
    let compared = 0;

    for (let trial = 0; trial < 12; trial++) {
      const grid = randomGrid(random);
      const unit = {
        ...makeUnitAtOrigin(),
        facing: FACINGS[Math.floor(random() * FACINGS.length)],
      };
      const click = (
        intent: ReturnType<typeof resetCompositionReducer>,
        to: IHexCoordinate,
      ) =>
        resolveWaypointClick({
          intent,
          unit,
          unitId: unit.id,
          capability,
          grid,
          budgetContext,
          clickedHex: to,
          routeCache: new Map(),
        });

      const envelope = deriveReachableHexes(
        unit,
        MovementType.Run,
        grid,
        capability,
      );
      for (const hex of envelope) {
        // Leave MP for a second leg.
        if (!hex.reachable || hex.mpCost > 4) continue;
        if (hexEquals(hex.hex, unit.position)) continue;
        const first = click(resetCompositionReducer(), hex.hex);
        if (first.kind !== 'append') continue;
        const routed = appendWaypointReducer(
          resetCompositionReducer(),
          first.leg,
          first.finalFacing,
        );
        const finalFacing = FACINGS[Math.floor(random() * FACINGS.length)];
        const faced = setFinalFacingReducer(
          routed,
          finalFacing,
          finalFacingTurningMpCost(routed, unit, capability, finalFacing),
        );
        const to = [...grid.hexes.values()]
          .map((cell) => cell.coord)
          .filter((coord) => {
            const distance = hexDistance(hex.hex, coord);
            return distance >= 1 && distance <= 2;
          });
        const next = to[Math.floor(random() * to.length)];
        samples++;

        const control = click(routed, next);
        const result = click(faced, next);
        const label = `trial ${trial} (${hex.hex.q},${hex.hex.r}) facing ${finalFacing} then (${next.q},${next.r})`;
        if (control.kind !== 'append') {
          if (result.kind === 'append') {
            mismatches.push(`${label}: appended only with the facing`);
          }
          continue;
        }
        if (
          result.kind !== 'append' ||
          result.leg.mpCost !== control.leg.mpCost ||
          result.finalFacing !== control.finalFacing
        ) {
          mismatches.push(
            `${label}: ${result.kind}, without the facing append`,
          );
          continue;
        }
        appended++;
        if (selectLedgerTotalMp(faced) + result.leg.mpCost > capability.runMP) {
          rescued++;
        }

        const intent = appendWaypointReducer(
          faced,
          result.leg,
          result.finalFacing,
        );
        const preview = resolveIntentHoverPreview({
          intent: faced,
          unit,
          capability,
          grid,
          budgetContext,
          hoveredHex: next,
          routeCache: new Map(),
          unitId: unit.id,
        });
        if (preview?.cumulativeMpCost !== selectLedgerTotalMp(intent)) {
          mismatches.push(
            `${label}: hover ${preview?.cumulativeMpCost} ledger ${selectLedgerTotalMp(intent)}`,
          );
        }

        // Lock In refuses a destination its projection prices above the
        // budget, and the projection picks a path by hexes before it adds
        // turns. A two-leg path it prices above the ledger is refused with or
        // without a picked facing (pre-existing), so it is not compared.
        const projected = envelope.find((cell) => hexEquals(cell.hex, next));
        const ledger = selectLedgerTotalMp(intent);
        if (
          ledger <= capability.runMP &&
          (!projected?.reachable || projected.mpCost > ledger)
        ) {
          continue;
        }
        compared++;

        for (const budget of selectBudgetOptions(intent, budgetContext)) {
          const declaration = intentToMovementDeclaration(
            intent,
            budget.mode,
            unit.position,
            unit.facing,
          );
          if (!declaration) throw new Error('no declaration');
          const lockIn = validateCommittedMovement({
            grid,
            unit,
            to: declaration.destination,
            facing: declaration.facing,
            movementType: declaration.movementType,
            capability,
            path: declaration.path,
          });
          const agrees = budget.affordable
            ? lockIn.valid && lockIn.mpCost === budget.ledgerMp
            : !lockIn.valid;
          if (!agrees) {
            mismatches.push(
              `${label}: ${budget.mode} ledger ${budget.ledgerMp} affordable ${budget.affordable} lockIn ${
                lockIn.valid ? lockIn.mpCost : lockIn.details
              }`,
            );
          }
        }
      }
    }

    expect(samples).toBeGreaterThan(100);
    expect(appended).toBeGreaterThan(25);
    // Clicks the picked facing's turn used to push past every budget.
    expect(rescued).toBeGreaterThan(10);
    expect(compared).toBeGreaterThan(20);
    expect(mismatches).toEqual([]);
  });
});

describe('replay never re-validates committed movement (D-8)', () => {
  const OLD_DETOUR_PATH: readonly IHexCoordinate[] = [
    { q: 0, r: 0 },
    N(1),
    { q: 1, r: -2 },
    { q: 1, r: -3 },
    N(3),
  ];
  const units: IGameUnit[] = [
    {
      id: 'unit-1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7d',
      pilotRef: 'pilot-1',
      gunnery: 4,
      piloting: 5,
    },
  ];

  it('folds an old under-charged turning detour to the recorded state', () => {
    let session = createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        victoryConditions: ['destruction'],
        optionalRules: [],
      },
      units,
    );
    session = startGame(session, GameSide.Player);
    session = advancePhase(session);
    // Exactly what Lock In wrote before row 2.5.27: the turning detour
    // around water at N2, committed as a Walk at 4 terrain MP.
    session = declareMovement(
      session,
      'unit-1',
      { q: 0, r: 0 },
      N(3),
      Facing.Northwest,
      MovementType.Walk,
      4,
      1,
      OLD_DETOUR_PATH,
    );

    // The recorded move is one Lock In now refuses (7 MP > 4).
    expect(
      lockIn({
        grid: setHex(createHexGrid({ radius: 8 }), N(2), WATER),
        path: OLD_DETOUR_PATH,
        movementType: MovementType.Walk,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      }).valid,
    ).toBe(false);

    const recorded = JSON.parse(JSON.stringify(session.events));
    const hydrated = hydrateGameSessionFromEvents(session.id, recorded);
    const replayed = replayToSequence(session, session.events.length - 1);

    for (const state of [hydrated.currentState, replayed]) {
      expect(state).toEqual(session.currentState);
      expect(state.units['unit-1']).toMatchObject({
        position: N(3),
        facing: Facing.Northwest,
        hexesMovedThisTurn: 4,
        movementThisTurn: MovementType.Walk,
      });
    }
    expect(hydrated.events.at(-1)?.payload).toMatchObject({
      mpUsed: 4,
      path: OLD_DETOUR_PATH,
    });
  });
});
