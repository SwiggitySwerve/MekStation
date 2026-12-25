/**
 * P3/P4 equivalence corpus: the heap A*, the per-projection search cache and
 * its floods must give exactly what the pre-change code gave. The reference is
 * the frozen origin/main copy in this directory (`reference*.test-helpers.ts`),
 * loaded in an isolated module registry so the reference projection runs the
 * old ground projection with the old linear-scan A*. A test-only search
 * supplies a different path only when including turns proves it cheaper.
 *
 * Coverage classes: 8 board kinds, 16 travel modes, 15 movers, 9 cost-context
 * classes and 8 projection-context classes. The default run rotates through
 * them so every class gets at least one board; `P34_CORPUS_FULL=1` runs the
 * cross products instead. Each test asserts its classes were all covered.
 */
import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementRangeHex,
  IUnitGameState,
  StandUpMode,
} from '@/types/gameplay';
import type { IMovementProjectionRuleOptions } from '@/utils/gameplay/movement/reachableProjectionTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
} from '@/utils/gameplay/hexMath';
import {
  calculatePathMovementCost,
  getMaxMP,
  movementCostContextForCapability,
} from '@/utils/gameplay/movement/calculations';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';
import {
  createPathSearchSpace,
  findPath,
  findPathInSearchSpace,
  floodSearchSpace,
  type IFindPathOptions,
} from '@/utils/gameplay/movement/pathfinding';
import {
  deriveMovementRangeHexForDestination,
  deriveReachableHexes,
} from '@/utils/gameplay/movement/reachable';
import { roadBonusOn } from '@/utils/gameplay/movement/roadBonus';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';

import { makeUnitAtOrigin } from '../reachable.test-helpers';
import { findPath as referenceFindPath } from './referencePathfinding.test-helpers';
import {
  BOARD_KINDS,
  corpusBoard,
  corpusMovers,
  corpusUnit,
  integer,
  OVERLAY_CONTEXT_CLASSES,
  PATH_CONTEXT_CLASSES,
  pick,
  seededRandom,
  TRAVEL_MODES,
  type BoardKind,
  type ICorpusMover,
  type IOverlayContextClass,
  type Random,
} from './searchCorpus.test-helpers';
import {
  oracleGroundPathTurningMpCost,
  oracleTurnOptionsForProjection,
  projectionSearch,
  type IOracleProjectionTurnOptions,
  type IOracleTurnOptions,
} from './turnCostOracle.test-helpers';

type DeriveReachable = typeof deriveReachableHexes;

interface IReferenceProjectionResult {
  readonly hexes: readonly IMovementRangeHex[];
  readonly turnOptions: IOracleProjectionTurnOptions;
  readonly cheaper: number;
  readonly newlyReachable: number;
}

interface IReferenceProjectionHarness {
  readonly derive: DeriveReachable;
  readonly evaluate: (
    args: Parameters<DeriveReachable>,
    tallyBucket?: string,
  ) => IReferenceProjectionResult;
}

function loadReferenceProjection(): IReferenceProjectionHarness {
  let derive: DeriveReachable | undefined;
  let findGroundPath: ReturnType<typeof projectionSearch>;
  let activeTurnOptions: IOracleTurnOptions | undefined;
  jest.isolateModules(() => {
    const actualEventPath = jest.requireActual<
      typeof import('@/utils/gameplay/movement/eventPath')
    >('@/utils/gameplay/movement/eventPath');
    jest.doMock('@/utils/gameplay/movement/eventPath', () => ({
      ...actualEventPath,
      // Independent test-only turning cost (MegaMek 48fcb2f64 TurnStep.java:76-96,
      // MoveStep.java:575,1002); never delegates to production eventPath.ts.
      calculateGroundPathTurningMpCost: (
        params: Parameters<
          typeof actualEventPath.calculateGroundPathTurningMpCost
        >[0],
      ) => oracleGroundPathTurningMpCost(params, activeTurnOptions),
    }));
    jest.doMock('@/utils/gameplay/movement/pathfinding', () => ({
      ...jest.requireActual<object>('@/utils/gameplay/movement/pathfinding'),
      findPath: jest.requireActual<{ findPath: typeof findPath }>(
        './referencePathfinding.test-helpers',
      ).findPath,
    }));
    // Only the isolated overlay uses this adapter. The A* and flood checks
    // below still compare directly with the frozen search.
    jest.doMock('./referencePathfinding.test-helpers', () => ({
      findPath: (request: Parameters<typeof findGroundPath>[0]) =>
        findGroundPath(request),
    }));
    jest.doMock('@/utils/gameplay/movement/reachableGround', () =>
      jest.requireActual('./referenceReachableGround.test-helpers'),
    );
    derive = jest.requireActual<{ deriveReachableHexes: DeriveReachable }>(
      './referenceReachableEnvelope.test-helpers',
    ).deriveReachableHexes;
  });

  const evaluate = (
    args: Parameters<DeriveReachable>,
    tallyBucket?: string,
  ): IReferenceProjectionResult => {
    const [
      unit,
      mpType,
      grid,
      initialCapability,
      standUpMode = 'normal',
      ruleOptions = {},
    ] = args;
    const capability =
      resolveRuntimeMovementCapability(unit, initialCapability) ??
      initialCapability;
    const turnOptions = oracleTurnOptionsForProjection(
      unit,
      capability,
      mpType,
      standUpMode,
      ruleOptions,
    );
    if (mpType === MovementType.Jump && turnOptions.startsAfterStanding) {
      throw new Error('Jump must never enable startsAfterStanding');
    }

    findGroundPath = referenceFindPath;
    activeTurnOptions = undefined;
    const frozen = new Map(
      derive!(...args).map((cell) => [coordToKey(cell.hex), cell]),
    );
    findGroundPath = projectionSearch(unit.facing, turnOptions);
    activeTurnOptions = turnOptions;
    const rawExpected = derive!(...args);
    activeTurnOptions = undefined;

    // Frozen referenceReachableEnvelope (438598bd9) predates ruleOptions.hasJustStood
    // and the rule that a move off the road gets no road bonus, so it enumerates extra unreachable outer-ring
    // candidates beyond (mp - standingCost + roadBonus). Verify every trimmed cell is
    // unreachable before aligning to the tightened candidate envelope.
    let expected = rawExpected;
    if (mpType !== MovementType.Jump && mpType !== MovementType.Stationary) {
      const mp = getMaxMP(
        capability,
        mpType,
        getHeatMovementPenalty(unit.heat),
      );
      const pathBudget = Math.max(0, mp - turnOptions.standingCost);
      const roadBonus = roadBonusOn(
        grid,
        [unit.position],
        movementModeForPath(mpType, capability),
        movementCostContextForCapability(mpType, capability, {
          environmentalConditions: ruleOptions.environmentalConditions,
          optionalRules: ruleOptions.optionalRules,
          pilotAbilities: unit.abilities,
        }),
      );
      const candidateRange = pathBudget + roadBonus;
      for (const cell of rawExpected) {
        if (hexDistance(unit.position, cell.hex) > candidateRange) {
          if (cell.reachable) {
            throw new Error(
              'Expected outer-ring cell beyond the candidate range to be unreachable',
            );
          }
        }
      }
      expected = rawExpected.filter(
        (cell) => hexDistance(unit.position, cell.hex) <= candidateRange,
      );
    }

    const isDefaultTurnRule =
      !turnOptions.startsAfterStanding &&
      !turnOptions.turnRules.turnsAreFree &&
      !turnOptions.turnRules.onlyFirstOfConsecutiveTurnsCosts;
    let cheaper = 0;
    let newlyReachable = 0;
    for (const cell of expected) {
      const old = frozen.get(coordToKey(cell.hex));
      if (!old)
        throw new Error('Unexpected destination in turn-aware projection');
      if (cell.mpCost < old.mpCost) {
        cheaper++;
        if (tallyBucket) {
          tally(tallyBucket, 'cheaper');
          if (isDefaultTurnRule) {
            tally(tallyBucket, 'defaultCheaper');
          } else if (turnOptions.startsAfterStanding) {
            tally(tallyBucket, 'postureCheaper');
          }
        }
      }
      if (cell.reachable && !old.reachable) {
        newlyReachable++;
        if (tallyBucket) {
          tally(tallyBucket, 'newlyReachable');
          if (isDefaultTurnRule) {
            tally(tallyBucket, 'defaultNewlyReachable');
          } else if (turnOptions.startsAfterStanding) {
            tally(tallyBucket, 'postureNewlyReachable');
          }
        }
      }
    }
    if (tallyBucket) {
      if (isDefaultTurnRule) tally(tallyBucket, 'defaultProjections');
      if (turnOptions.startsAfterStanding)
        tally(tallyBucket, 'postureProjections');
      if (
        mpType === MovementType.Jump &&
        (unit.prone || unit.hullDown || ruleOptions.hasJustStood === true)
      ) {
        tally(tallyBucket, 'jumpNoStandingOverrideProjections');
      }
    }
    return { hexes: expected, turnOptions, cheaper, newlyReachable };
  };

  return {
    derive: (...args) => evaluate(args, 'overlay').hexes,
    evaluate,
  };
}

const referenceProjection = loadReferenceProjection();
const referenceDeriveReachableHexes = referenceProjection.derive;

const FULL = process.env.P34_CORPUS_FULL === '1';
const SEED = 20261118;
const MOVER_LABELS = corpusMovers(seededRandom(0)).map((mover) => mover.label);

/** Per-test, per-class counts, printed after the run and checked for gaps. */
const counts: Record<string, Record<string, number>> = {};
function tally(test: string, cls: string, by = 1): void {
  const row = (counts[test] ??= {});
  row[cls] = (row[cls] ?? 0) + by;
}
function expectEveryClass(
  test: string,
  prefix: string,
  labels: readonly string[],
): void {
  const missing = labels.filter((l) => !counts[test]?.[`${prefix}:${l}`]);
  expect({ test, prefix, missing }).toEqual({ test, prefix, missing: [] });
}

function withOccupant(grid: IHexGrid, unit: IUnitGameState): IHexGrid {
  const key = coordToKey(unit.position);
  const hex = grid.hexes.get(key);
  if (!hex || hex.occupantId) return grid;
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...hex, occupantId: unit.id });
  return { ...grid, hexes };
}

interface IOverlayScenario {
  readonly kind: BoardKind;
  readonly radius: number;
  readonly moverIndex: number;
  readonly contextIndex: number;
}

/**
 * Default: each mover on three boards whose kind and context rotate, plus four
 * harness-sized radius-19 boards. Full: mover x kind x context at radius 9,
 * then the same at radius 12 and 19 for the original Mek and vehicle movers.
 */
function overlayScenarios(): IOverlayScenario[] {
  const scenarios: IOverlayScenario[] = [];
  const kinds = BOARD_KINDS.length;
  const contexts = OVERLAY_CONTEXT_CLASSES.length;
  if (!FULL) {
    MOVER_LABELS.forEach((_, moverIndex) => {
      for (let b = 0; b < 3; b++) {
        scenarios.push({
          kind: BOARD_KINDS[(moverIndex * 3 + b) % kinds],
          radius: 9,
          moverIndex,
          contextIndex: (moverIndex + b * 3) % contexts,
        });
      }
    });
    scenarios.push(
      { kind: 'clear', radius: 19, moverIndex: 0, contextIndex: 0 },
      { kind: 'wooded', radius: 19, moverIndex: 1, contextIndex: 0 },
      { kind: 'urban', radius: 19, moverIndex: 3, contextIndex: 2 },
      { kind: 'mixed', radius: 19, moverIndex: 2, contextIndex: 3 },
    );
    return scenarios;
  }
  MOVER_LABELS.forEach((_, moverIndex) => {
    BOARD_KINDS.forEach((kind) => {
      OVERLAY_CONTEXT_CLASSES.forEach((__, contextIndex) => {
        scenarios.push({ kind, radius: 9, moverIndex, contextIndex });
      });
    });
  });
  for (const radius of [12, 19]) {
    for (let moverIndex = 0; moverIndex < 6; moverIndex++) {
      BOARD_KINDS.forEach((kind, k) => {
        scenarios.push({
          kind,
          radius,
          moverIndex,
          contextIndex: (moverIndex + k) % contexts,
        });
      });
    }
  }
  return scenarios;
}

function overlayInputs(
  random: Random,
  scenario: IOverlayScenario,
): {
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly mover: ICorpusMover;
  readonly context: IOverlayContextClass;
} {
  const board = corpusBoard(
    random,
    scenario.kind,
    scenario.radius,
    integer(random, 0, 8),
  );
  const context = OVERLAY_CONTEXT_CLASSES[scenario.contextIndex];
  const baseUnit = corpusUnit(random, board);
  const unit = context.abilities
    ? { ...baseUnit, abilities: context.abilities }
    : baseUnit;
  const base = corpusMovers(random)[scenario.moverIndex];
  return {
    unit,
    grid: withOccupant(board.grid, unit),
    mover: {
      ...base,
      capability: { ...base.capability, ...context.capability },
    },
    context,
  };
}

interface IPathScenario {
  readonly kind: BoardKind;
  readonly modeIndex: number;
  readonly contextIndex: number;
}

/** Default: one board per travel mode, kinds and contexts rotating. Full: two cross products. */
function pathScenarios(offset: number): IPathScenario[] {
  const kinds = BOARD_KINDS.length;
  const contexts = PATH_CONTEXT_CLASSES.length;
  const scenarios: IPathScenario[] = [];
  TRAVEL_MODES.forEach((_, modeIndex) => {
    if (!FULL) {
      scenarios.push({
        kind: BOARD_KINDS[(modeIndex + offset) % kinds],
        modeIndex,
        contextIndex: (modeIndex + offset) % contexts,
      });
      return;
    }
    BOARD_KINDS.forEach((kind, k) =>
      scenarios.push({
        kind,
        modeIndex,
        contextIndex: (modeIndex + k) % contexts,
      }),
    );
    PATH_CONTEXT_CLASSES.forEach((__, contextIndex) =>
      scenarios.push({
        kind: BOARD_KINDS[(modeIndex + contextIndex) % kinds],
        modeIndex,
        contextIndex,
      }),
    );
  });
  return scenarios;
}

function tallyPathScenario(
  test: string,
  scenario: IPathScenario,
  by: number,
): void {
  tally(test, `kind:${scenario.kind}`, by);
  tally(test, `mode:${TRAVEL_MODES[scenario.modeIndex]}`, by);
  tally(
    test,
    `context:${PATH_CONTEXT_CLASSES[scenario.contextIndex].label}`,
    by,
  );
}

describe('P3/P4 movement search equivalence corpus', () => {
  afterAll(() => {
    process.stdout.write(
      `[searchEquivalence] ${FULL ? 'FULL' : 'default'} ${JSON.stringify(counts)}\n`,
    );
  });

  it('projects the same range hexes, in the same order, as the reference', () => {
    const test = 'overlay';
    const random = seededRandom(SEED + 1);
    for (const scenario of overlayScenarios()) {
      const { unit, grid, mover, context } = overlayInputs(random, scenario);
      for (const mpType of mover.mpTypes) {
        const standUpMode = random() < 0.5 ? 'normal' : 'careful';
        const args = [
          unit,
          mpType,
          grid,
          mover.capability,
          standUpMode,
          context.ruleOptions,
        ] as const;
        const actual = deriveReachableHexes(...args);
        const expected = referenceDeriveReachableHexes(...args);
        expectSameProjection(actual, expected, {
          board: `${scenario.kind} r${scenario.radius}`,
          mover: mover.label,
          context: context.label,
          mpType,
          position: unit.position,
        });
        tally(test, 'projections');
        tally(test, 'rangeHexes', expected.length);
        tally(
          test,
          'reachableHexes',
          expected.filter((h) => h.reachable).length,
        );
        tally(test, `kind:${scenario.kind}`);
        tally(test, `radius:${scenario.radius}`);
        tally(test, `mover:${mover.label}`);
        tally(test, `context:${context.label}`);
        tally(test, `mpType:${mpType}`);
      }
    }
    if (!FULL) {
      expect(counts[test]).toMatchObject({
        projections: 107,
        rangeHexes: 15824,
        cheaper: 618,
        defaultCheaper: 510,
        postureCheaper: 108,
        // 79 of these are hexes the entry-only search's path reached only by
        // taking the road bonus off the road, once turns were priced.
        newlyReachable: 214,
        defaultNewlyReachable: 198,
        postureNewlyReachable: 16,
        defaultProjections: 95,
        postureProjections: 12,
        jumpNoStandingOverrideProjections: 1,
      });
    }
    expectEveryClass(test, 'kind', BOARD_KINDS);
    expectEveryClass(test, 'mover', MOVER_LABELS);
    expectEveryClass(
      test,
      'context',
      OVERLAY_CONTEXT_CLASSES.map((c) => c.label),
    );
  });

  it('finds the same path as the reference A* for sampled origin and destination pairs', () => {
    const test = 'paths';
    const random = seededRandom(SEED + 2);
    for (const scenario of pathScenarios(0)) {
      const board = corpusBoard(
        random,
        scenario.kind,
        12,
        integer(random, 0, 10),
      );
      const cells = hexesInRange({ q: 0, r: 0 }, board.radius);
      const movementType = TRAVEL_MODES[scenario.modeIndex];
      const { context } = PATH_CONTEXT_CLASSES[scenario.contextIndex];
      const origins = FULL ? 1 : 3;
      const pairs = FULL ? 12 : 24;
      for (let originIndex = 0; originIndex < origins; originIndex++) {
        const start = pick(random, cells);
        const space = createPathSearchSpace(
          board.grid,
          start,
          movementType,
          context,
        );
        for (let pairIndex = 0; pairIndex < pairs; pairIndex++) {
          const end =
            pairIndex % 8 === 0
              ? start
              : pick(random, hexesInRange(start, integer(random, 1, 14)));
          const maxCost = pick(random, [
            Infinity,
            Number.MAX_SAFE_INTEGER,
            integer(random, 1, 6),
            integer(random, 4, 16),
          ]);
          const options: IFindPathOptions | undefined =
            random() < 0.3
              ? { requirePavementRoadBonusSurface: true }
              : undefined;
          const request = {
            grid: board.grid,
            start,
            end,
            maxCost,
            movementType,
            context,
            options,
          };
          const expected = referenceFindPath(request);
          const label = {
            board: board.kind,
            start,
            end,
            maxCost,
            movementType,
            options,
          };
          expect({ label, path: findPath(request) }).toEqual({
            label,
            path: expected,
          });
          expect({
            label,
            path: findPathInSearchSpace(space, end, maxCost, options),
          }).toEqual({
            label,
            path: expected,
          });
          tally(test, 'pairs');
          if (expected) tally(test, 'pathsFound');
        }
      }
      tallyPathScenario(test, scenario, origins * pairs);
    }
    expectEveryClass(test, 'mode', TRAVEL_MODES);
    expectEveryClass(test, 'kind', BOARD_KINDS);
    expectEveryClass(
      test,
      'context',
      PATH_CONTEXT_CLASSES.map((c) => c.label),
    );
  });

  // Keep this test: it is the only one that sees the occupied-hex rule (an
  // occupied hex may end a path but is never passed through). The overlay
  // cannot show it, because the pre-path projection rejects occupied
  // destinations before any search (review N3).
  it('floods reach exactly the destinations the reference A* reaches, at the A* path cost', () => {
    const test = 'flood';
    const random = seededRandom(SEED + 4);
    for (const scenario of pathScenarios(3)) {
      const board = corpusBoard(
        random,
        scenario.kind,
        9,
        integer(random, 2, 8),
      );
      const start = pick(random, hexesInRange({ q: 0, r: 0 }, 6));
      const movementType = TRAVEL_MODES[scenario.modeIndex];
      const { context } = PATH_CONTEXT_CLASSES[scenario.contextIndex];
      const space = createPathSearchSpace(
        board.grid,
        start,
        movementType,
        context,
      );
      const bounds: { maxCost: number; options?: IFindPathOptions }[] = [
        { maxCost: integer(random, 2, 9) },
        {
          maxCost: integer(random, 3, 10),
          options: { requirePavementRoadBonusSurface: true },
        },
        { maxCost: Number.MAX_SAFE_INTEGER },
      ];
      let checks = 0;
      for (const { maxCost, options } of bounds) {
        const flood = floodSearchSpace(space, maxCost, options);
        for (const end of hexesInRange(start, FULL ? 6 : 7)) {
          if (!board.grid.hexes.has(coordToKey(end))) continue;
          const expected = referenceFindPath({
            grid: board.grid,
            start,
            end,
            maxCost,
            movementType,
            context,
            options,
          });
          const label = {
            board: board.kind,
            start,
            end,
            maxCost,
            movementType,
            options,
          };
          const cost = expected
            ? calculatePathMovementCost(
                board.grid,
                expected,
                movementType,
                context,
              )
            : undefined;
          expect({ label, cost: flood.get(coordToKey(end)) }).toEqual({
            label,
            cost,
          });
          checks++;
          if (expected) tally(test, 'reachable');
        }
      }
      tally(test, 'checks', checks);
      tallyPathScenario(test, scenario, checks);
    }
    expectEveryClass(test, 'mode', TRAVEL_MODES);
    expectEveryClass(test, 'kind', BOARD_KINDS);
    expectEveryClass(
      test,
      'context',
      PATH_CONTEXT_CLASSES.map((c) => c.label),
    );
  });

  // Review B1: the A* and the flood share one entry rule (classifyNeighbourEntry
  // + enteredCost), so they must agree with each other whatever that rule says.
  // A change to the shared rule fails the reference tests above but not this
  // one; a change to only one search fails this one.
  it('the live flood and the live A* agree, and the cached overlay equals per-destination projection', () => {
    const test = 'live';
    const random = seededRandom(SEED + 6);
    for (const scenario of pathScenarios(5)) {
      const board = corpusBoard(
        random,
        scenario.kind,
        9,
        integer(random, 2, 8),
      );
      const start = pick(random, hexesInRange({ q: 0, r: 0 }, 6));
      const movementType = TRAVEL_MODES[scenario.modeIndex];
      const { context } = PATH_CONTEXT_CLASSES[scenario.contextIndex];
      const space = createPathSearchSpace(
        board.grid,
        start,
        movementType,
        context,
      );
      for (const options of [
        undefined,
        { requirePavementRoadBonusSurface: true },
      ]) {
        const maxCost = integer(random, 3, 12);
        const flood = floodSearchSpace(space, maxCost, options);
        for (const end of hexesInRange(start, 7)) {
          if (!board.grid.hexes.has(coordToKey(end))) continue;
          const path = findPath({
            grid: board.grid,
            start,
            end,
            maxCost,
            movementType,
            context,
            options,
          });
          const label = {
            board: board.kind,
            start,
            end,
            maxCost,
            movementType,
            options,
          };
          expect({ label, reach: flood.has(coordToKey(end)) }).toEqual({
            label,
            reach: path !== null,
          });
          tally(test, 'floodChecks');
        }
      }
    }
    for (const scenario of overlayScenarios().filter((s) => s.radius === 9)) {
      const { unit, grid, mover, context } = overlayInputs(random, scenario);
      const mpType = pick(random, mover.mpTypes);
      const overlay = deriveReachableHexes(
        unit,
        mpType,
        grid,
        mover.capability,
        'normal',
        context.ruleOptions,
      );
      for (const hex of overlay) {
        const single = deriveMovementRangeHexForDestination(
          unit,
          mpType,
          grid,
          mover.capability,
          hex.hex,
          'normal',
          context.ruleOptions,
        );
        expect({ mover: mover.label, hex: single }).toStrictEqual({
          mover: mover.label,
          hex,
        });
        tally(test, 'overlayHexes');
      }
    }
    expect(counts[test].floodChecks).toBeGreaterThan(1000);
    expect(counts[test].overlayHexes).toBeGreaterThan(1000);
  });

  // L5 hygiene (O1-O4): dedicated nonzero coverage of every turn-rule branch
  // not reached by the 107-projection seeded corpus, plus strict unchanged-
  // domain locks against the independent MegaMek 48fcb2f64 oracle.
  it('matches the independent turn-cost oracle across turnsAreFree, intact vs leg-destroyed tripod, hasJustStood, Jump guards, and unchanged domains', () => {
    const test = 'turnRules';
    const random = seededRandom(SEED + 8);
    const boards = (['clear', 'wooded', 'mixed', 'elevation'] as const).map(
      (kind) => corpusBoard(random, kind, 7, integer(random, 0, 4)),
    );
    const clearBoard = createHexGrid({ radius: 5 });

    const assertMatchesOracleAndPerDestination = (
      label: {
        readonly board: string;
        readonly mover: string;
        readonly context: string;
        readonly mpType: MovementType;
        readonly position: IHexCoordinate;
      },
      unit: IUnitGameState,
      mpType: MovementType,
      grid: IHexGrid,
      capability: IMovementCapability,
      standUpMode: StandUpMode = 'normal',
      ruleOptions: IMovementProjectionRuleOptions = {},
    ) => {
      const args: Parameters<typeof deriveReachableHexes> = [
        unit,
        mpType,
        grid,
        capability,
        standUpMode,
        ruleOptions,
      ];
      const actual = deriveReachableHexes(...args);
      const ref = referenceProjection.evaluate(args);
      expectSameProjection(actual, ref.hexes, label);
      for (const cell of actual) {
        const single = deriveMovementRangeHexForDestination(
          unit,
          mpType,
          grid,
          capability,
          cell.hex,
          standUpMode,
          ruleOptions,
        );
        expect({ label, hex: single }).toStrictEqual({ label, hex: cell });
      }
      return { actual, ref };
    };

    // 1. turnsAreFree: true (BattleArmor / ConvInfantry without active field artillery;
    //    MegaMek 48fcb2f64 TurnStep.java:76-79).
    const freeCap: IMovementCapability = {
      walkMP: 3,
      runMP: 5,
      jumpMP: 0,
      movementMode: 'walk',
      movementTerrainProfile: 'infantry',
      turnsAreFree: true,
    };
    const standardInfCap: IMovementCapability = {
      ...freeCap,
      turnsAreFree: false,
    };
    for (const board of boards) {
      const unit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        position: { q: 0, r: 0 },
        facing: 0 as Facing,
      };
      const grid = withOccupant(board.grid, unit);
      for (const mpType of [MovementType.Walk, MovementType.Run] as const) {
        const { actual, ref } = assertMatchesOracleAndPerDestination(
          {
            board: `${board.kind} r7`,
            mover: 'turnsAreFree infantry',
            context: 'turnsAreFree',
            mpType,
            position: unit.position,
          },
          unit,
          mpType,
          grid,
          freeCap,
        );
        expect(ref.turnOptions.turnRules.turnsAreFree).toBe(true);
        expect(ref.turnOptions.startsAfterStanding).toBe(false);
        for (const cell of actual) {
          if (cell.reachable) expect(cell.turningCost).toBeUndefined();
        }
        const std = deriveReachableHexes(unit, mpType, grid, standardInfCap);
        const stdByKey = new Map(std.map((c) => [coordToKey(c.hex), c]));
        for (const cell of actual) {
          const base = stdByKey.get(coordToKey(cell.hex));
          if (base && cell.mpCost < base.mpCost) {
            tally(test, 'freeVsStandardCheaper');
          }
          if (base && cell.reachable && !base.reachable) {
            tally(test, 'freeVsStandardNewlyReachable');
          }
        }
        tally(test, 'turnsAreFreeProjections');
        tally(test, 'turnsAreFreeCheaper', ref.cheaper);
        tally(test, 'turnsAreFreeNewlyReachable', ref.newlyReachable);
      }
    }

    // 2. Intact TripodMek (onlyFirstOfConsecutiveTurnsCosts: true; TurnStep.java:90-96,
    //    Mek.java:1397-1404, TripodMek.java:101-103) vs leg-destroyed TripodMek.
    const tripodCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };
    for (const [idx, board] of boards.entries()) {
      const nonLegDamage = idx % 2 === 1 ? (['left_arm'] as const) : [];
      const intactTripod: IUnitGameState = {
        ...makeUnitAtOrigin(),
        position: { q: 0, r: 0 },
        facing: 0 as Facing,
        isTripod: true,
        destroyedLocations: [...nonLegDamage],
      };
      const standardBiped: IUnitGameState = {
        ...intactTripod,
        isTripod: false,
      };
      const grid = withOccupant(board.grid, intactTripod);
      for (const mpType of [MovementType.Walk, MovementType.Run] as const) {
        const { actual, ref } = assertMatchesOracleAndPerDestination(
          {
            board: `${board.kind} r7`,
            mover:
              nonLegDamage.length > 0 ? 'tripod (arm lost)' : 'tripod intact',
            context: 'tripodIntact',
            mpType,
            position: intactTripod.position,
          },
          intactTripod,
          mpType,
          grid,
          tripodCap,
        );
        expect(ref.turnOptions.turnRules.onlyFirstOfConsecutiveTurnsCosts).toBe(
          true,
        );
        const biped = deriveReachableHexes(
          standardBiped,
          mpType,
          grid,
          tripodCap,
        );
        const bipedByKey = new Map(biped.map((c) => [coordToKey(c.hex), c]));
        for (const cell of actual) {
          const base = bipedByKey.get(coordToKey(cell.hex));
          if (base && cell.mpCost < base.mpCost) {
            tally(test, 'tripodVsStandardCheaper');
          }
          if (base && cell.reachable && !base.reachable) {
            tally(test, 'tripodVsStandardNewlyReachable');
          }
        }
        tally(test, 'tripodIntactProjections');
        tally(test, 'tripodIntactCheaper', ref.cheaper);
        tally(test, 'tripodIntactNewlyReachable', ref.newlyReachable);
      }
    }

    // Crisp clear-board check: intact tripod still pays 1 MP for a 60deg turn,
    // and pays 1 MP (not 3 MP) for a 180deg turn.
    const clearTripod: IUnitGameState = {
      ...makeUnitAtOrigin(),
      position: { q: 0, r: 0 },
      facing: 0 as Facing,
      isTripod: true,
      destroyedLocations: [],
    };
    const clearTripodGrid = withOccupant(clearBoard, clearTripod);
    const clearTripodWalk = assertMatchesOracleAndPerDestination(
      {
        board: 'clear r5',
        mover: 'tripod intact clear',
        context: 'tripodTurnDiscrimination',
        mpType: MovementType.Walk,
        position: clearTripod.position,
      },
      clearTripod,
      MovementType.Walk,
      clearTripodGrid,
      tripodCap,
    ).actual;
    const oneTurnCell = clearTripodWalk.find(
      (c) => c.hex.q === 1 && c.hex.r === -1,
    );
    const reverseCell = clearTripodWalk.find(
      (c) => c.hex.q === 0 && c.hex.r === 1,
    );
    expect(oneTurnCell).toMatchObject({
      reachable: true,
      turningCost: 1,
      mpCost: 2,
    });
    expect(reverseCell).toMatchObject({
      reachable: true,
      turningCost: 1,
      mpCost: 2,
    });
    tally(test, 'tripodSingleTurnPaid');
    tally(test, 'tripodMultiTurnDiscounted');

    // Leg-destroyed TripodMek strict unchanged-domain lock across all 3 leg locations.
    for (const leg of ['center_leg', 'left_leg', 'right_leg'] as const) {
      const badLegTripod: IUnitGameState = {
        ...makeUnitAtOrigin(),
        position: { q: 0, r: 0 },
        facing: 0 as Facing,
        isTripod: true,
        destroyedLocations: [leg],
      };
      const nonTripodCounterpart: IUnitGameState = {
        ...badLegTripod,
        isTripod: false,
      };
      const grid = withOccupant(boards[2].grid, badLegTripod);
      for (const mpType of [MovementType.Walk, MovementType.Run] as const) {
        const { actual, ref } = assertMatchesOracleAndPerDestination(
          {
            board: `${boards[2].kind} r7`,
            mover: `tripod destroyed ${leg}`,
            context: 'tripodBadLegUnchanged',
            mpType,
            position: badLegTripod.position,
          },
          badLegTripod,
          mpType,
          grid,
          tripodCap,
        );
        expect(ref.turnOptions.turnRules.onlyFirstOfConsecutiveTurnsCosts).toBe(
          false,
        );
        expect(actual).toStrictEqual(
          deriveReachableHexes(nonTripodCounterpart, mpType, grid, tripodCap),
        );
        tally(test, 'tripodBadLegProjections');
      }
    }

    // 3. ruleOptions.hasJustStood: true (standalone stand-up earlier in Movement phase;
    //    GetUpStep.java:62-63, TurnStep.java:77-79, MoveStep.java:575,1002).
    const stoodCap: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 4,
      movementHeatProfile: 'mek',
    };
    for (const board of boards) {
      const unit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        position: { q: 0, r: 0 },
        facing: 0 as Facing,
      };
      const grid = withOccupant(board.grid, unit);
      for (const mpType of [MovementType.Walk, MovementType.Run] as const) {
        const { ref } = assertMatchesOracleAndPerDestination(
          {
            board: `${board.kind} r7`,
            mover: 'stood-earlier biped',
            context: 'hasJustStood',
            mpType,
            position: unit.position,
          },
          unit,
          mpType,
          grid,
          stoodCap,
          'normal',
          { hasJustStood: true },
        );
        expect(ref.turnOptions.startsAfterStanding).toBe(true);
        expect(ref.turnOptions.stoodEarlierInPhase).toBe(true);
        expect(ref.turnOptions.standingCost).toBe(2);
        tally(test, 'hasJustStoodProjections');
        tally(test, 'hasJustStoodCheaper', ref.cheaper);
        tally(test, 'hasJustStoodNewlyReachable', ref.newlyReachable);
      }
    }

    // Crisp clear-board check: hasJustStood grants free 180deg turn before step 1,
    // and clears after step 1 so a step-2 60deg turn charges +1 MP (MoveStep.java:575).
    const stoodClearUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      position: { q: 0, r: 0 },
      facing: 0 as Facing,
    };
    const stoodClearGrid = withOccupant(clearBoard, stoodClearUnit);
    const stoodClearRun = assertMatchesOracleAndPerDestination(
      {
        board: 'clear r5',
        mover: 'stood-earlier biped clear',
        context: 'hasJustStoodStep1Clear',
        mpType: MovementType.Run,
        position: stoodClearUnit.position,
      },
      stoodClearUnit,
      MovementType.Run,
      stoodClearGrid,
      stoodCap,
      'normal',
      { hasJustStood: true },
    ).actual;
    const straightBehind = stoodClearRun.find(
      (c) => c.hex.q === 0 && c.hex.r === 2,
    );
    const turnAfterStep1 = stoodClearRun.find(
      (c) => c.hex.q === 1 && c.hex.r === 1,
    );
    expect(straightBehind).toMatchObject({
      reachable: true,
      turningCost: undefined,
      mpCost: 4, // 2 standing + 2 entry + 0 initial 180deg turn
    });
    expect(turnAfterStep1).toMatchObject({
      reachable: true,
      turningCost: 1,
      mpCost: 5, // 2 standing + 2 entry + 0 initial turn + 1 post-step-1 turn
    });
    tally(test, 'hasJustStoodInitialTurnFree');
    tally(test, 'hasJustStoodPostStepTurnCharged');

    // 4. No Jump standing override (O3; MoveStep.java:2276-2285, StartJumpStep.java:61).
    const jumpCases: readonly {
      readonly label: string;
      readonly unit: IUnitGameState;
      readonly ruleOptions: IMovementProjectionRuleOptions;
      readonly expectedReason: string;
    }[] = [
      {
        label: 'prone jump',
        unit: { ...makeUnitAtOrigin(), facing: 0 as Facing, prone: true },
        ruleOptions: {},
        expectedReason: 'Unit is prone and must stand before jumping',
      },
      {
        label: 'hull-down jump',
        unit: { ...makeUnitAtOrigin(), facing: 0 as Facing, hullDown: true },
        ruleOptions: {},
        expectedReason: 'Unit is hull-down and must stand before jumping',
      },
      {
        label: 'hasJustStood jump',
        unit: { ...makeUnitAtOrigin(), facing: 0 as Facing },
        ruleOptions: { hasJustStood: true },
        expectedReason: 'Unit cannot jump after standing up this turn',
      },
    ];
    for (const jumpCase of jumpCases) {
      const grid = withOccupant(clearBoard, jumpCase.unit);
      const { actual, ref } = assertMatchesOracleAndPerDestination(
        {
          board: 'clear r5',
          mover: jumpCase.label,
          context: 'noJumpStandingOverride',
          mpType: MovementType.Jump,
          position: jumpCase.unit.position,
        },
        jumpCase.unit,
        MovementType.Jump,
        grid,
        stoodCap,
        'normal',
        jumpCase.ruleOptions,
      );
      expect(ref.turnOptions.startsAfterStanding).toBe(false);
      expect(actual.length).toBeGreaterThan(0);
      for (const cell of actual) {
        expect(cell.reachable).toBe(false);
        expect(cell.blockedReason).toBe(jumpCase.expectedReason);
      }
      tally(test, 'jumpNoStandingOverrideProjections');
    }

    // 5. Strict unchanged-domain locks: non-Mek hull-down (MoveStep.java:2441-2445)
    //    and standing standard biped (zero spurious turn-rule overrides).
    const nonMekCaps: readonly {
      readonly label: string;
      readonly cap: IMovementCapability;
    }[] = [
      {
        label: 'hover hull-down',
        cap: { walkMP: 5, runMP: 8, jumpMP: 0, movementMode: 'hover' },
      },
      {
        label: 'heat-free hull-down',
        cap: {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'walk',
          movementHeatProfile: 'none',
        },
      },
    ];
    for (const { label, cap } of nonMekCaps) {
      const hullDownUnit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        facing: 0 as Facing,
        hullDown: true,
      };
      const standingUnit: IUnitGameState = {
        ...hullDownUnit,
        hullDown: false,
      };
      const grid = withOccupant(boards[1].grid, hullDownUnit);
      const { actual, ref } = assertMatchesOracleAndPerDestination(
        {
          board: `${boards[1].kind} r7`,
          mover: label,
          context: 'nonMekHullDownUnchanged',
          mpType: MovementType.Walk,
          position: hullDownUnit.position,
        },
        hullDownUnit,
        MovementType.Walk,
        grid,
        cap,
      );
      expect(ref.turnOptions.standingCost).toBe(0);
      expect(ref.turnOptions.startsAfterStanding).toBe(false);
      // Exclude origin hex (hull-down projection includes origin exit candidate) when comparing
      // against standing unit's non-origin overlay cells.
      const withoutOrigin = actual.filter(
        (c) =>
          c.hex.q !== hullDownUnit.position.q ||
          c.hex.r !== hullDownUnit.position.r,
      );
      expect(withoutOrigin).toStrictEqual(
        deriveReachableHexes(standingUnit, MovementType.Walk, grid, cap),
      );
      tally(test, 'nonMekHullDownUnchanged');
    }

    // Standard standing biped must remain strictly identical to default turning.
    const stdUnit: IUnitGameState = {
      ...makeUnitAtOrigin(),
      facing: 0 as Facing,
    };
    const stdGrid = withOccupant(boards[2].grid, stdUnit);
    const { ref: stdRef } = assertMatchesOracleAndPerDestination(
      {
        board: `${boards[2].kind} r7`,
        mover: 'standard biped',
        context: 'standardUnchanged',
        mpType: MovementType.Run,
        position: stdUnit.position,
      },
      stdUnit,
      MovementType.Run,
      stdGrid,
      tripodCap,
    );
    expect(stdRef.turnOptions).toEqual({
      turnRules: {
        turnsAreFree: false,
        onlyFirstOfConsecutiveTurnsCosts: false,
      },
      startsAfterStanding: false,
      standingCost: 0,
      stoodEarlierInPhase: false,
    });
    tally(test, 'standardDomainUnchanged');

    // Nonzero coverage locks for every L5 branch and unchanged-domain control.
    expect(counts[test].turnsAreFreeProjections).toBeGreaterThan(0);
    expect(counts[test].turnsAreFreeCheaper).toBeGreaterThan(0);
    expect(counts[test].turnsAreFreeNewlyReachable).toBeGreaterThan(0);
    expect(counts[test].freeVsStandardCheaper).toBeGreaterThan(0);
    expect(counts[test].freeVsStandardNewlyReachable).toBeGreaterThan(0);
    expect(counts[test].tripodIntactProjections).toBeGreaterThan(0);
    expect(counts[test].tripodIntactCheaper).toBeGreaterThan(0);
    expect(counts[test].tripodIntactNewlyReachable).toBeGreaterThan(0);
    expect(counts[test].tripodVsStandardCheaper).toBeGreaterThan(0);
    expect(counts[test].tripodVsStandardNewlyReachable).toBeGreaterThan(0);
    expect(counts[test].tripodSingleTurnPaid).toBeGreaterThan(0);
    expect(counts[test].tripodMultiTurnDiscounted).toBeGreaterThan(0);
    expect(counts[test].tripodBadLegProjections).toBe(6);
    expect(counts[test].hasJustStoodProjections).toBeGreaterThan(0);
    expect(counts[test].hasJustStoodCheaper).toBeGreaterThan(0);
    expect(counts[test].hasJustStoodNewlyReachable).toBeGreaterThan(0);
    expect(counts[test].hasJustStoodInitialTurnFree).toBeGreaterThan(0);
    expect(counts[test].hasJustStoodPostStepTurnCharged).toBeGreaterThan(0);
    expect(counts[test].jumpNoStandingOverrideProjections).toBe(3);
    expect(counts[test].nonMekHullDownUnchanged).toBe(2);
    expect(counts[test].standardDomainUnchanged).toBe(1);
  });
});

function expectSameProjection(
  actual: readonly IMovementRangeHex[],
  expected: readonly IMovementRangeHex[],
  label: {
    readonly board: string;
    readonly mover: string;
    readonly context: string;
    readonly mpType: MovementType;
    readonly position: IHexCoordinate;
  },
): void {
  // Labelled so a failure names the scenario, not just a diff.
  expect({ label, hexes: actual }).toStrictEqual({ label, hexes: expected });
}
