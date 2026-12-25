import type {
  Facing,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
  MovementMotiveMode,
} from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement';

import { Facing as FacingEnum, MovementType } from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { getMaxMP } from '@/utils/gameplay/movement';

import type { IMove } from '../../ai/types';

import { getValidMoveCandidates as candidatesWithPaths } from '../../ai/MoveAI.movement';
import { SeededRandom } from '../../core/SeededRandom';
import { moveCandidatesAtBase } from './moveCandidatesAtBase.test-helpers';
import {
  evaluateCorrectedMoveCandidatesOracle,
  isUnchangedCandidateDomain,
} from './moveCandidatesCorrectedOracle.test-helpers';

/**
 * The candidates without the route kept for a building on the way, which the
 * two oracles do not know. Each route must lead step by step to its move's hex.
 */
function getValidMoveCandidates(
  ...input: Parameters<typeof candidatesWithPaths>
): readonly IMove[] {
  return candidatesWithPaths(...input).map(({ path, ...move }) => {
    if (path) {
      const steps = path.slice(1).map((hex, i) => hexDistance(path[i]!, hex));
      expect(steps.every((step) => step === 1)).toBe(true);
      expect([path[0], path.at(-1)]).toEqual([
        input[1].coord,
        move.destination,
      ]);
    }
    return move;
  });
}

/**
 * Dual-control equivalence suite for `getValidMoveCandidates`:
 *
 * 1. **Unchanged domain (frozen `bc5090609` byte-equality):**
 *    Stationary, Jump, and standing bipeds (`movementMode: undefined | 'walk'`
 *    without capability-level terrain/water/height/turn overrides) MUST remain
 *    byte-identical to untouched frozen `moveCandidatesAtBase`.
 * 2. **Corrected non-Mech & context domain (independent MegaMek oracle):**
 *    Every comparison across all 7 board kinds, 6 movement types, 14 motive
 *    modes, and 10 cost contexts MUST deep-equal the independent
 *    MegaMek-grounded oracle (`evaluateCorrectedMoveCandidatesOracle`), which
 *    computes motive mode resolution, capability context merge, R1/R2 step
 *    guards, and bucket-by-MP turn-aware `(coord, facing)` Dijkstra without
 *    importing production search/mode/pricing orchestrators.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - L2 (Per-motive legality/costs): `Hex.java:677-683`,
 *   `Terrain.java:404-465`, `Tank.java:780,831-934`,
 *   `MoveStep.java:650-655,1745,3410`
 * - L3 (Capability cost context): `MoveStep.java:3414-3465`
 * - L4 (Turn-aware `(coord, facing)` shortest path): `MovePathFinder.java:55`,
 *   `ShortestPathFinder.java:100-106`, `MovePathMPCostComparator.java:46-49`,
 *   `TurnStep.java:76-79`
 * - R1 (Walk-mode Run/Sprint/Evade Nightwalker & water running):
 *   `MoveStep.java:3332,4089-4103`, `TWRulesMovement.java:70-83`,
 *   `SpaCatalog.java:118`
 * - R2 (Explicit `isFirstStep: false` preserved on step 1):
 *   `MoveStep.java:938-943,4089-4103`
 *
 * Default run: one board per kind, four origins (centre, corner, edge
 * midpoint, one seeded hex) and every movement type, with motive modes and
 * contexts rotated so each kind covers all of them. `P6_CORPUS_FULL=1` runs
 * the full corpus: three boards per kind, thirteen origins, two seeded
 * draws per movement type. Each test asserts its classes were all covered.
 */

const FULL = process.env.P6_CORPUS_FULL === '1';
const RADIUS = 7;
const BOARDS_PER_KIND = 3;

type BoardKind =
  | 'clear'
  | 'wooded'
  | 'mixed'
  | 'elevation'
  | 'water'
  | 'urban'
  | 'roads';

const BOARD_KINDS: readonly BoardKind[] = [
  'clear',
  'wooded',
  'mixed',
  'elevation',
  'water',
  'urban',
  'roads',
];

const MOVEMENT_TYPES: readonly MovementType[] = [
  MovementType.Stationary,
  MovementType.Walk,
  MovementType.Run,
  MovementType.Sprint,
  MovementType.Evade,
  MovementType.Jump,
];

const MOTIVE_MODES: readonly MovementMotiveMode[] = [
  'walk',
  'tracked',
  'wheeled',
  'hover',
  'vtol',
  'naval',
  'hydrofoil',
  'submarine',
  'umu',
  'biped_swim',
  'quad_swim',
  'wige',
  'rail',
  'maglev',
];

const CONTEXTS: readonly (IMovementCostContext | undefined)[] = [
  undefined,
  { pilotAbilities: ['tm_mountaineer', 'tm_forest_ranger'] },
  { movementTerrainProfile: 'infantry' },
  {
    movementTerrainProfile: 'infantry',
    pavementRoadBonusProfile: 'tacops_infantry',
  },
  { waterCapability: { fullyAmphibious: true } },
  {
    waterCapability: { limitedAmphibious: true, frogmanSpecialist: true },
    pilotAbilities: ['tm_frogman'],
  },
  { waterCapability: { flotationHull: true } },
  { declaredMovementType: MovementType.Run, isFirstStep: false },
  {
    environmentalConditions: createEnvironmentalConditions({ light: 'night' }),
    optionalRules: ['tacops_run_through_woods'],
    pilotAbilities: ['tm_nightwalker'],
  },
  { unitHeight: 2, pilotAbilities: ['tm_swamp_beast'] },
];

function terrain(...features: [string, number][]): string {
  if (features.length === 1 && features[0][1] === 1) return features[0][0];
  return JSON.stringify(features.map(([type, level]) => ({ type, level })));
}

function pick<T>(random: SeededRandom, items: readonly T[]): T {
  return items[random.nextInt(items.length)];
}

function hexFor(
  kind: BoardKind,
  random: SeededRandom,
): Pick<IHex, 'terrain' | 'elevation'> {
  const roll = random.next();
  switch (kind) {
    case 'clear':
      return { terrain: 'clear', elevation: 0 };
    case 'wooded':
      return {
        terrain:
          roll < 0.35
            ? 'light_woods'
            : roll < 0.6
              ? 'heavy_woods'
              : roll < 0.65
                ? terrain(['heavy_woods', 3])
                : 'clear',
        elevation: 0,
      };
    case 'mixed':
      return {
        terrain: pick(random, [
          'clear',
          'clear',
          'rough',
          'rubble',
          'sand',
          'mud',
          'snow',
          'ice',
          'swamp',
          'planted_field',
          'light_woods',
          terrain(['rough', 1], ['light_woods', 1]),
          terrain(['water', 1], ['ice', 1]),
          'heavy_industrial',
        ]),
        elevation: random.nextInt(2),
      };
    case 'elevation':
      return {
        terrain: roll < 0.2 ? 'light_woods' : 'clear',
        elevation: random.nextInt(7) - 2,
      };
    case 'water': {
      if (roll < 0.45) {
        const depth = 1 + random.nextInt(3);
        return { terrain: terrain(['water', depth]), elevation: -depth };
      }
      return { terrain: roll < 0.55 ? 'swamp' : 'clear', elevation: 0 };
    }
    case 'urban':
      return roll < 0.4
        ? {
            terrain: terrain(['building', 1 + random.nextInt(3)]),
            elevation: 0,
          }
        : {
            terrain: roll < 0.8 ? 'pavement' : 'rubble',
            elevation: 0,
          };
    case 'roads':
      return {
        terrain:
          roll < 0.3 ? 'heavy_woods' : roll < 0.5 ? 'rough' : 'light_woods',
        elevation: random.nextInt(2),
      };
  }
}

function seededBoard(kind: BoardKind, seed: number): IHexGrid {
  const random = new SeededRandom(seed);
  const hexes = new Map<string, IHex>();
  for (let q = -RADIUS; q <= RADIUS; q++) {
    for (let r = -RADIUS; r <= RADIUS; r++) {
      if (Math.abs(q + r) > RADIUS) continue;
      const roadLine = kind === 'roads' && (q === 0 || r === 1 || q + r === -2);
      const base = hexFor(kind, random);
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: random.next() < 0.15 ? `occupant-${q},${r}` : null,
        terrain: roadLine
          ? random.next() < 0.5
            ? 'road'
            : 'pavement'
          : base.terrain,
        elevation: base.elevation,
      });
    }
  }
  return { config: { radius: RADIUS }, hexes };
}

/** Centre, every corner and edge midpoint of the map, and seeded hexes. */
function originsFor(grid: IHexGrid, random: SeededRandom): IHexCoordinate[] {
  const R = RADIUS;
  const fixed: IHexCoordinate[] = [
    { q: 0, r: 0 },
    { q: R, r: 0 },
    { q: -R, r: 0 },
    { q: 0, r: R },
    { q: 0, r: -R },
    { q: R, r: -R },
    { q: -R, r: R },
    { q: 3, r: -R },
    { q: -R, r: 4 },
  ];
  const keys = [...grid.hexes.keys()];
  for (let i = 0; i < 4; i++) {
    const [q, r] = pick(random, keys).split(',').map(Number);
    fixed.push({ q, r });
  }
  return fixed;
}

/** The moving unit occupies its own hex, as `gridWithUnitOccupants` places it. */
function withMover(grid: IHexGrid, origin: IHexCoordinate): IHexGrid {
  const key = `${origin.q},${origin.r}`;
  const hex = grid.hexes.get(key);
  if (!hex) throw new Error(`origin ${key} is off the board`);
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...hex, occupantId: 'mover' });
  return { ...grid, hexes };
}

interface IComparison {
  readonly grid: IHexGrid;
  readonly position: IUnitPosition;
  readonly movementType: MovementType;
  readonly capability: IMovementCapability;
  readonly context: IMovementCostContext | undefined;
}

function comparisonsFor(kind: BoardKind): IComparison[] {
  const comparisons: IComparison[] = [];
  for (let board = 0; board < BOARDS_PER_KIND; board++) {
    const seed = 6_000 + BOARD_KINDS.indexOf(kind) * 100 + board;
    const random = new SeededRandom(seed + 50);
    const grid = seededBoard(kind, seed);
    for (const origin of originsFor(grid, random)) {
      const boardWithMover = withMover(grid, origin);
      for (const movementType of MOVEMENT_TYPES) {
        for (let facingDraw = 0; facingDraw < 2; facingDraw++) {
          const walkMP = 1 + random.nextInt(7);
          const capability: IMovementCapability = {
            walkMP,
            runMP: Math.ceil(walkMP * 1.5),
            jumpMP: random.nextInt(7),
            movementMode: pick(random, MOTIVE_MODES),
            ...(random.next() < 0.3 ? { movementHeatProfile: 'none' } : {}),
            ...(random.next() < 0.2 ? { partialWingJumpBonus: 1 } : {}),
          };
          comparisons.push({
            grid: boardWithMover,
            position: {
              unitId: 'mover',
              coord: origin,
              facing: random.nextInt(6) as Facing,
              prone: false,
            },
            movementType,
            capability,
            context: pick(random, CONTEXTS),
          });
        }
      }
    }
  }
  return comparisons;
}

/**
 * One board per kind, four origins, every movement type. Motive modes and
 * contexts rotate with the comparison index, so each kind covers all of them.
 */
function defaultComparisonsFor(kind: BoardKind): IComparison[] {
  const kindIndex = BOARD_KINDS.indexOf(kind);
  const seed = 6_000 + kindIndex * 100;
  const random = new SeededRandom(seed + 50);
  const grid = seededBoard(kind, seed);
  const [q, r] = pick(random, [...grid.hexes.keys()])
    .split(',')
    .map(Number);
  const origins: IHexCoordinate[] = [
    { q: 0, r: 0 },
    { q: RADIUS, r: -RADIUS },
    { q: 3, r: -RADIUS },
    { q, r },
  ];
  const comparisons: IComparison[] = [];
  for (const origin of origins) {
    const boardWithMover = withMover(grid, origin);
    for (const movementType of MOVEMENT_TYPES) {
      const index = kindIndex + comparisons.length;
      const walkMP = 1 + random.nextInt(7);
      comparisons.push({
        grid: boardWithMover,
        position: {
          unitId: 'mover',
          coord: origin,
          facing: random.nextInt(6) as Facing,
          prone: false,
        },
        movementType,
        capability: {
          walkMP,
          runMP: Math.ceil(walkMP * 1.5),
          jumpMP: 1 + random.nextInt(6),
          movementMode: MOTIVE_MODES[index % MOTIVE_MODES.length],
          ...(index % 3 === 0 ? { movementHeatProfile: 'none' } : {}),
          ...(index % 5 === 0 ? { partialWingJumpBonus: 1 } : {}),
        },
        context: CONTEXTS[index % CONTEXTS.length],
      });
    }
  }
  return comparisons;
}

function isEdgeHex(coord: IHexCoordinate): boolean {
  return (
    Math.max(
      Math.abs(coord.q),
      Math.abs(coord.r),
      Math.abs(coord.q + coord.r),
    ) === RADIUS
  );
}

/** Another unit stands within maxMP of the origin, so occupancy can matter. */
function hasOccupantInReach(c: IComparison): boolean {
  const maxMP = getMaxMP(c.capability, c.movementType);
  for (const hex of c.grid.hexes.values()) {
    if (hex.occupantId === null || hex.occupantId === 'mover') continue;
    const distance = hexDistance(c.position.coord, hex.coord);
    if (distance > 0 && distance <= maxMP) return true;
  }
  return false;
}

/** Per-kind, per-class counts, printed after the run and checked for gaps. */
const counts: Record<string, Record<string, number>> = {};
function tally(kind: string, cls: string, by = 1): void {
  const row = (counts[kind] ??= {});
  row[cls] = (row[cls] ?? 0) + by;
}

/** In-bounds, unoccupied hexes of the candidate square with no move in `moves`. */
function countOpenDestinationsWithoutMove(
  c: IComparison,
  moves: readonly IMove[],
): number {
  const maxMP = getMaxMP(c.capability, c.movementType);
  const withMove = new Set(
    moves.map((m) => `${m.destination.q},${m.destination.r}`),
  );
  let count = 0;
  for (let dq = -maxMP; dq <= maxMP; dq++) {
    for (let dr = -maxMP; dr <= maxMP; dr++) {
      const key = `${c.position.coord.q + dq},${c.position.coord.r + dr}`;
      const hex = c.grid.hexes.get(key);
      if (!hex || hex.occupantId !== null || withMove.has(key)) continue;
      count++;
    }
  }
  return count;
}

function smallGrid(
  radius: number,
  overrides: Readonly<Record<string, { terrain?: string; elevation?: number }>>,
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q++) {
    for (let r = -radius; r <= radius; r++) {
      if (Math.abs(q + r) > radius) continue;
      const key = `${q},${r}`;
      const patch = overrides[key];
      hexes.set(key, {
        coord: { q, r },
        terrain: patch?.terrain ?? 'clear',
        elevation: patch?.elevation ?? 0,
        occupantId: q === 0 && r === 0 ? 'mover' : null,
      });
    }
  }
  return { config: { radius }, hexes };
}

describe('bounded move candidate search equals the unbounded search at bc5090609', () => {
  afterAll(() => {
    process.stdout.write(
      `[moveCandidateSearch] ${FULL ? 'FULL' : 'default'} ${JSON.stringify(counts)}\n`,
    );
  });

  it.each(
    BOARD_KINDS.map(
      (kind) =>
        [
          kind,
          FULL ? comparisonsFor(kind) : defaultComparisonsFor(kind),
        ] as const,
    ),
  )(
    '%s boards: ordered candidate lists match frozen baseline on unchanged domains and independent MegaMek oracle on corrected domains',
    (kind, comparisons) => {
      let movesCompared = 0;
      let openDestinationsWithoutMove = 0;
      for (const c of comparisons) {
        tally(kind, 'lists');
        tally(kind, `movement:${c.movementType}`);
        tally(kind, `motive:${c.capability.movementMode}`);
        tally(kind, `context:${CONTEXTS.indexOf(c.context)}`);
        tally(kind, `origin:${isEdgeHex(c.position.coord) ? 'edge' : 'inner'}`);
        if (c.movementType !== MovementType.Jump && hasOccupantInReach(c)) {
          tally(kind, 'groundWithOccupantInReach');
        }
        const base = moveCandidatesAtBase(
          c.grid,
          c.position,
          c.movementType,
          c.capability,
          c.context,
        );
        const oracle = evaluateCorrectedMoveCandidatesOracle(c, base);
        const actual = getValidMoveCandidates(
          c.grid,
          c.position,
          c.movementType,
          c.capability,
          c.context,
        );

        if (oracle.isUnchangedDomain) {
          // Strict byte-equality against untouched frozen bc5090609.
          expect(actual).toStrictEqual(base);
          expect(oracle.moves).toStrictEqual(base);
          tally(kind, 'unchangedMatchedBase');
          if (
            c.capability.movementMode === 'walk' &&
            c.movementType !== MovementType.Stationary &&
            c.movementType !== MovementType.Jump
          ) {
            tally(kind, 'walkUnchanged');
          }
        } else {
          tally(kind, 'correctedDomain');
        }

        // Full ordered candidate list matches independent MegaMek oracle on
        // every comparison (unchanged and corrected alike).
        expect(actual).toStrictEqual(oracle.moves);
        if (oracle.motiveOrContextChanged) tally(kind, 'correctedMotive');
        if (oracle.turnAwareImproved) tally(kind, 'correctedTurnAware');

        movesCompared += oracle.moves.length;
        if (c.movementType !== MovementType.Jump) {
          openDestinationsWithoutMove += countOpenDestinationsWithoutMove(
            c,
            oracle.moves,
          );
        }
      }
      tally(kind, 'moves', movesCompared);
      tally(kind, 'openDestinationsWithoutMove', openDestinationsWithoutMove);
      expect(comparisons.length).toBe(
        FULL
          ? BOARDS_PER_KIND * 13 * MOVEMENT_TYPES.length * 2
          : 4 * MOVEMENT_TYPES.length,
      );
      expect(movesCompared).toBeGreaterThan(0);
      // The boards exercise the skip: open hexes in the candidate square that
      // the unbounded search priced and found no move for.
      expect(openDestinationsWithoutMove).toBeGreaterThan(0);
      const row = counts[kind];
      const missing = [
        ...MOVEMENT_TYPES.map((t) => `movement:${t}`),
        ...MOTIVE_MODES.map((m) => `motive:${m}`),
        ...CONTEXTS.map((_, i) => `context:${i}`),
        'origin:edge',
        'origin:inner',
        'groundWithOccupantInReach',
        'unchangedMatchedBase',
        'correctedDomain',
        'correctedMotive',
        'correctedTurnAware',
      ].filter((cls) => !row[cls]);
      expect({ kind, missing }).toEqual({ kind, missing: [] });
    },
  );
});

describe('independent discriminating controls for R1, R2, L2-L4 move candidate rules', () => {
  it('R1 (MoveStep.java:3332, SpaCatalog.java:118): movementMode="walk" blocks Run/Sprint/Evade under Nightwalker low-light and matches frozen baseline', () => {
    const grid = smallGrid(2, {});
    const position: IUnitPosition = {
      unitId: 'mover',
      coord: { q: 0, r: 0 },
      facing: FacingEnum.North,
      prone: false,
    };
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'walk',
    };
    const nightContext: IMovementCostContext = {
      environmentalConditions: createEnvironmentalConditions({
        light: 'night',
      }),
      pilotAbilities: ['tm_nightwalker'],
    };

    for (const movementType of [
      MovementType.Run,
      MovementType.Sprint,
      MovementType.Evade,
    ]) {
      const comparison: IComparison = {
        grid,
        position,
        movementType,
        capability,
        context: nightContext,
      };
      expect(isUnchangedCandidateDomain(comparison)).toBe(true);
      const base = moveCandidatesAtBase(
        grid,
        position,
        movementType,
        capability,
        nightContext,
      );
      const oracle = evaluateCorrectedMoveCandidatesOracle(comparison, base);
      const actual = getValidMoveCandidates(
        grid,
        position,
        movementType,
        capability,
        nightContext,
      );

      // Only the 6 in-place facings at origin are legal; all displacing moves
      // are prohibited by Nightwalker low-light rules.
      expect(base).toHaveLength(6);
      expect(oracle.moves).toStrictEqual(base);
      expect(actual).toStrictEqual(base);
      expect(
        actual.every((m) => m.destination.q === 0 && m.destination.r === 0),
      ).toBe(true);
    }
  });

  it('R1 (MoveStep.java:4089-4103, TWRulesMovement.java:70-83): Sprint and Evade block step-2+ water entry for walk, swim, and flotationHull vehicles', () => {
    const water1 = terrain(['water', 1]);
    // Origin (0,0) -> (0,-1) clear step 1 -> (0,-2) depth-1 water step 2.
    const dryThenWaterGrid = smallGrid(2, {
      '0,-2': { terrain: water1, elevation: -1 },
    });
    // All-water lane so biped_swim/quad_swim can enter (0,-1) on step 1,
    // while step 2 into (0,-2) MUST be blocked on Sprint/Evade.
    const allWaterGrid = smallGrid(2, {
      '0,0': { terrain: water1, elevation: -1 },
      '0,-1': { terrain: water1, elevation: -1 },
      '0,-2': { terrain: water1, elevation: -1 },
    });
    const position: IUnitPosition = {
      unitId: 'mover',
      coord: { q: 0, r: 0 },
      facing: FacingEnum.North,
      prone: false,
    };

    const cases: readonly {
      readonly label: string;
      readonly grid: IHexGrid;
      readonly capability: IMovementCapability;
      readonly context?: IMovementCostContext;
    }[] = [
      {
        label: 'compendium walk mech',
        grid: dryThenWaterGrid,
        capability: { walkMP: 4, runMP: 6, jumpMP: 0, movementMode: 'walk' },
      },
      {
        label: 'tracked with flotationHull',
        grid: dryThenWaterGrid,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'tracked',
          movementHeatProfile: 'none',
          waterCapability: { flotationHull: true },
        },
      },
      {
        label: 'biped_swim mech',
        grid: allWaterGrid,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'biped_swim',
        },
      },
      {
        label: 'quad_swim mech',
        grid: allWaterGrid,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'quad_swim',
        },
      },
    ];

    for (const entry of cases) {
      for (const movementType of [MovementType.Sprint, MovementType.Evade]) {
        const comparison: IComparison = {
          grid: entry.grid,
          position,
          movementType,
          capability: entry.capability,
          context: entry.context,
        };
        const oracle = evaluateCorrectedMoveCandidatesOracle(comparison);
        const actual = getValidMoveCandidates(
          entry.grid,
          position,
          movementType,
          entry.capability,
          entry.context,
        );
        expect(
          oracle.moves.some(
            (m) => m.destination.q === 0 && m.destination.r === -2,
          ),
        ).toBe(false);
        expect(actual).toStrictEqual(oracle.moves);
      }
    }
  });

  it('L3 (MoveStep.java:3414-3465): capability-level waterCapability, movementTerrainProfile, and unitHeight merge without clobbering explicit caller fields', () => {
    const water1 = terrain(['water', 1]);
    const waterLowBridge = terrain(['water', 1], ['bridge', 2]);
    const position: IUnitPosition = {
      unitId: 'mover',
      coord: { q: 0, r: 0 },
      facing: FacingEnum.North,
      prone: false,
    };

    const scenarios: readonly IComparison[] = [
      {
        // Fully amphibious tracked vehicle enters water when caller omits waterCapability.
        grid: smallGrid(2, { '0,-1': { terrain: water1, elevation: -1 } }),
        position,
        movementType: MovementType.Walk,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'tracked',
          movementHeatProfile: 'none',
          waterCapability: { fullyAmphibious: true },
        },
        context: { pilotAbilities: undefined },
      },
      {
        // Naval vessel blocked by low bridge clearance when capability.unitHeight=2.
        grid: smallGrid(2, {
          '0,0': { terrain: water1, elevation: 0 },
          '0,-1': { terrain: waterLowBridge, elevation: 0 },
        }),
        position,
        movementType: MovementType.Walk,
        capability: {
          walkMP: 3,
          runMP: 5,
          jumpMP: 0,
          movementMode: 'naval',
          movementHeatProfile: 'none',
          unitHeight: 2,
        },
        context: undefined,
      },
      {
        // Explicit caller waterCapability overrides capability default when defined.
        grid: smallGrid(2, { '0,-1': { terrain: water1, elevation: -1 } }),
        position,
        movementType: MovementType.Walk,
        capability: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'tracked',
          movementHeatProfile: 'none',
          waterCapability: { fullyAmphibious: true },
        },
        context: { waterCapability: { fullyAmphibious: false } },
      },
    ];

    for (const c of scenarios) {
      expect(isUnchangedCandidateDomain(c)).toBe(false);
      const oracle = evaluateCorrectedMoveCandidatesOracle(c);
      const actual = getValidMoveCandidates(
        c.grid,
        c.position,
        c.movementType,
        c.capability,
        c.context,
      );
      expect(actual).toStrictEqual(oracle.moves);
    }
  });

  it('R2 (MoveStep.java:938-943,4089-4103): explicit isFirstStep=false blocks step-1 running water entry for walk and swim motives', () => {
    const water1 = terrain(['water', 1]);
    const grid = smallGrid(2, {
      '0,0': { terrain: water1, elevation: -1 },
      '0,-1': { terrain: water1, elevation: -1 },
    });
    const position: IUnitPosition = {
      unitId: 'mover',
      coord: { q: 0, r: 0 },
      facing: FacingEnum.North,
      prone: false,
    };
    const laterStepContext: IMovementCostContext = {
      declaredMovementType: MovementType.Run,
      isFirstStep: false,
    };

    for (const movementMode of ['walk', 'biped_swim', 'quad_swim'] as const) {
      const capability: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementMode,
      };
      for (const movementType of [
        MovementType.Run,
        MovementType.Sprint,
        MovementType.Evade,
      ]) {
        const comparison: IComparison = {
          grid,
          position,
          movementType,
          capability,
          context: laterStepContext,
        };
        const oracle = evaluateCorrectedMoveCandidatesOracle(comparison);
        const actual = getValidMoveCandidates(
          grid,
          position,
          movementType,
          capability,
          laterStepContext,
        );
        expect(
          oracle.moves.some(
            (m) => m.destination.q === 0 && m.destination.r === -1,
          ),
        ).toBe(false);
        expect(actual).toStrictEqual(oracle.moves);
      }
    }
  });
});
