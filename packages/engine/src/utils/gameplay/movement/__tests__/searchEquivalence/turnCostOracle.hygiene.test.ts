/**
 * Focused L5 oracle-hygiene, MegaMek rule-derivation, and in-memory
 * mutant-kill tests for `turnCostOracle.test-helpers.ts` and the
 * `searchEquivalence` reference projection harness.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * - `megamek/src/megamek/common/moves/TurnStep.java:76-79,90-96`
 * - `megamek/src/megamek/common/moves/GetUpStep.java:62-63`
 * - `megamek/src/megamek/common/moves/CarefulStandStep.java:61-67`
 * - `megamek/src/megamek/common/moves/MoveStep.java:575,1002,2276-2285,2441-2445`
 * - `megamek/src/megamek/common/moves/StartJumpStep.java:61`
 * - `megamek/src/megamek/common/units/Mek.java:1397-1404`
 * - `megamek/src/megamek/common/units/TripodMek.java:101-103,354-371`
 */
import type {
  Facing,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
  StandUpMode,
} from '@/types/gameplay';
import type { IMovementProjectionRuleOptions } from '@/utils/gameplay/movement/reachableProjectionTypes';

import { MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';

import type { findPath as referenceFindPath } from './referencePathfinding.test-helpers';

import { makeUnitAtOrigin } from '../reachable.test-helpers';
import {
  oracleGroundPathTurningMpCost,
  oracleTurnOptionsForProjection,
  projectionSearch,
  type IOracleTurnOptions,
} from './turnCostOracle.test-helpers';

type DeriveReachable = typeof deriveReachableHexes;

function makeClearBoard(radius = 5): IHexGrid {
  return createHexGrid({ radius });
}

function withUnitOccupant(grid: IHexGrid, unit: IUnitGameState): IHexGrid {
  const key = coordToKey(unit.position);
  const hex = grid.hexes.get(key);
  if (!hex) return grid;
  const hexes = new Map(grid.hexes);
  hexes.set(key, { ...hex, occupantId: unit.id });
  return { ...grid, hexes };
}

function clearIsolatedMocks(): void {
  jest.dontMock('@/utils/gameplay/movement/groundTurnRules');
  jest.dontMock('@/utils/gameplay/movement/eventPath');
  jest.dontMock('@/utils/gameplay/movement/pathfinding');
  jest.dontMock('./referencePathfinding.test-helpers');
  jest.dontMock('@/utils/gameplay/movement/reachableGround');
  jest.dontMock('@/utils/gameplay/movement/standaloneStandUp');
  jest.dontMock('@/utils/gameplay/movement/turnAwareGroundSearch');
}

function loadIsolatedReferenceProjection(
  extraProductionMocks?: () => void,
): DeriveReachable {
  let derive: DeriveReachable | undefined;
  let findGroundPath: ReturnType<typeof projectionSearch>;
  let activeTurnOptions: IOracleTurnOptions | undefined;

  clearIsolatedMocks();
  try {
    jest.isolateModules(() => {
      extraProductionMocks?.();
      const actualEventPath = jest.requireActual<
        typeof import('@/utils/gameplay/movement/eventPath')
      >('@/utils/gameplay/movement/eventPath');
      jest.doMock('@/utils/gameplay/movement/eventPath', () => ({
        ...actualEventPath,
        calculateGroundPathTurningMpCost: (
          params: Parameters<
            typeof actualEventPath.calculateGroundPathTurningMpCost
          >[0],
        ) => oracleGroundPathTurningMpCost(params, activeTurnOptions),
      }));
      jest.doMock('@/utils/gameplay/movement/pathfinding', () => ({
        ...jest.requireActual<object>('@/utils/gameplay/movement/pathfinding'),
        findPath: jest.requireActual<{ findPath: typeof referenceFindPath }>(
          './referencePathfinding.test-helpers',
        ).findPath,
      }));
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
  } finally {
    clearIsolatedMocks();
  }

  return (
    unit: IUnitGameState,
    mpType: MovementType,
    grid: IHexGrid,
    capability: IMovementCapability,
    standUpMode: StandUpMode = 'normal',
    ruleOptions: IMovementProjectionRuleOptions = {},
  ) => {
    const turnOptions = oracleTurnOptionsForProjection(
      unit,
      capability,
      mpType,
      standUpMode,
      ruleOptions,
    );
    findGroundPath = projectionSearch(unit.facing, turnOptions);
    activeTurnOptions = turnOptions;
    const raw = derive!(
      unit,
      mpType,
      grid,
      capability,
      standUpMode,
      ruleOptions,
    );
    activeTurnOptions = undefined;
    if (
      turnOptions.stoodEarlierInPhase &&
      mpType !== MovementType.Jump &&
      mpType !== MovementType.Stationary
    ) {
      const mp =
        mpType === MovementType.Walk ? capability.walkMP : capability.runMP;
      const maxRange = Math.max(0, mp - turnOptions.standingCost);
      return raw.filter(
        (cell) => hexDistance(unit.position, cell.hex) <= maxRange,
      );
    }
    return raw;
  };
}

function loadMutatedLiveProjection(applyMocks: () => void): DeriveReachable {
  let derive: DeriveReachable | undefined;
  clearIsolatedMocks();
  try {
    jest.isolateModules(() => {
      applyMocks();
      derive = jest.requireActual<{ deriveReachableHexes: DeriveReachable }>(
        '@/utils/gameplay/movement/reachable',
      ).deriveReachableHexes;
    });
  } finally {
    clearIsolatedMocks();
  }
  return derive!;
}

describe('turnCostOracle independent derivation and anti-tautology controls (L5 O1-O4)', () => {
  describe('in-memory mutant kills proving O1 anti-tautology and O2/O4 sensitivity', () => {
    it('M1: mutating production groundTurnRulesForUnit is caught for turnsAreFree, intact tripod, and bad-leg tripod', () => {
      const grid = makeClearBoard(4);
      const capability: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
      };

      // Mutant M1a: disable turnsAreFree and tripod rules in production groundTurnRules.ts
      const disableTurnRulesMock = () => {
        const actual = jest.requireActual<
          typeof import('@/utils/gameplay/movement/groundTurnRules')
        >('@/utils/gameplay/movement/groundTurnRules');
        jest.doMock('@/utils/gameplay/movement/groundTurnRules', () => ({
          ...actual,
          groundTurnRulesForUnit: () => ({
            turnsAreFree: false,
            onlyFirstOfConsecutiveTurnsCosts: false,
          }),
        }));
      };
      const mutatedLive = loadMutatedLiveProjection(disableTurnRulesMock);
      // Even when the SAME production mutation is active inside the reference isolation,
      // the independent oracle MUST remain uncorrupted and catch the mutant!
      const referenceUnderSameMutation =
        loadIsolatedReferenceProjection(disableTurnRulesMock);

      const baUnit = { ...makeUnitAtOrigin(), facing: 0 as Facing };
      const baGrid = withUnitOccupant(grid, baUnit);
      const baCap: IMovementCapability = { ...capability, turnsAreFree: true };
      expect(
        deriveReachableHexes(baUnit, MovementType.Walk, baGrid, baCap),
      ).toStrictEqual(
        referenceUnderSameMutation(baUnit, MovementType.Walk, baGrid, baCap),
      );
      expect(
        mutatedLive(baUnit, MovementType.Walk, baGrid, baCap),
      ).not.toStrictEqual(
        referenceUnderSameMutation(baUnit, MovementType.Walk, baGrid, baCap),
      );

      const tripodUnit = {
        ...makeUnitAtOrigin(),
        facing: 0 as Facing,
        isTripod: true,
        destroyedLocations: [] as const,
      };
      const tripodGrid = withUnitOccupant(grid, tripodUnit);
      expect(
        deriveReachableHexes(
          tripodUnit,
          MovementType.Walk,
          tripodGrid,
          capability,
        ),
      ).toStrictEqual(
        referenceUnderSameMutation(
          tripodUnit,
          MovementType.Walk,
          tripodGrid,
          capability,
        ),
      );
      expect(
        mutatedLive(tripodUnit, MovementType.Walk, tripodGrid, capability),
      ).not.toStrictEqual(
        referenceUnderSameMutation(
          tripodUnit,
          MovementType.Walk,
          tripodGrid,
          capability,
        ),
      );

      // Mutant M1b (unchanged-domain leak): wrongly grant tripod rule when center_leg is destroyed
      const leakTripodMock = () => {
        const actual = jest.requireActual<
          typeof import('@/utils/gameplay/movement/groundTurnRules')
        >('@/utils/gameplay/movement/groundTurnRules');
        jest.doMock('@/utils/gameplay/movement/groundTurnRules', () => ({
          ...actual,
          groundTurnRulesForUnit: () => ({
            turnsAreFree: false,
            onlyFirstOfConsecutiveTurnsCosts: true,
          }),
        }));
      };
      const leakingLive = loadMutatedLiveProjection(leakTripodMock);
      const refUnderLeak = loadIsolatedReferenceProjection(leakTripodMock);
      const badLegTripod = {
        ...tripodUnit,
        destroyedLocations: ['center_leg' as const],
      };
      expect(
        deriveReachableHexes(
          badLegTripod,
          MovementType.Walk,
          tripodGrid,
          capability,
        ),
      ).toStrictEqual(
        refUnderLeak(badLegTripod, MovementType.Walk, tripodGrid, capability),
      );
      expect(
        leakingLive(badLegTripod, MovementType.Walk, tripodGrid, capability),
      ).not.toStrictEqual(
        refUnderLeak(badLegTripod, MovementType.Walk, tripodGrid, capability),
      );
    });

    it('M2: mutating production eventPath.calculateGroundPathTurningMpCost is caught under the same isolation', () => {
      const grid = makeClearBoard(4);
      const unit = { ...makeUnitAtOrigin(), facing: 0 as Facing, prone: true };
      const occupiedGrid = withUnitOccupant(grid, unit);
      const capability: IMovementCapability = {
        walkMP: 5,
        runMP: 8,
        jumpMP: 0,
      };

      const brokenTurningMock = () => {
        const actual = jest.requireActual<
          typeof import('@/utils/gameplay/movement/eventPath')
        >('@/utils/gameplay/movement/eventPath');
        jest.doMock('@/utils/gameplay/movement/eventPath', () => ({
          ...actual,
          calculateGroundPathTurningMpCost: (
            params: Parameters<
              typeof actual.calculateGroundPathTurningMpCost
            >[0],
          ) =>
            actual.calculateGroundPathTurningMpCost({
              ...params,
              startsAfterStanding: false,
              turnRules: undefined,
            }),
        }));
      };
      const mutatedLive = loadMutatedLiveProjection(brokenTurningMock);
      const reference = loadIsolatedReferenceProjection();

      expect(
        deriveReachableHexes(unit, MovementType.Walk, occupiedGrid, capability),
      ).toStrictEqual(
        reference(unit, MovementType.Walk, occupiedGrid, capability),
      );
      expect(
        mutatedLive(unit, MovementType.Walk, occupiedGrid, capability),
      ).not.toStrictEqual(
        reference(unit, MovementType.Walk, occupiedGrid, capability),
      );
    });

    it('M3: mutating standaloneStandUp startsAfterStanding on ruleOptions.hasJustStood is caught', () => {
      const grid = makeClearBoard(4);
      const unit = { ...makeUnitAtOrigin(), facing: 0 as Facing };
      const occupiedGrid = withUnitOccupant(grid, unit);
      const capability: IMovementCapability = {
        walkMP: 5,
        runMP: 8,
        jumpMP: 0,
      };
      const ruleOptions: IMovementProjectionRuleOptions = {
        hasJustStood: true,
      };

      const dropHasJustStoodTurnMock = () => {
        const actual = jest.requireActual<
          typeof import('@/utils/gameplay/movement/standaloneStandUp')
        >('@/utils/gameplay/movement/standaloneStandUp');
        jest.doMock('@/utils/gameplay/movement/standaloneStandUp', () => ({
          ...actual,
          resolveStandingPostureAccounting: (
            input: Parameters<
              typeof actual.resolveStandingPostureAccounting
            >[0],
          ) => ({
            ...actual.resolveStandingPostureAccounting(input),
            startsAfterStanding: false,
          }),
        }));
      };
      const mutatedLive = loadMutatedLiveProjection(dropHasJustStoodTurnMock);
      const referenceUnderSameMutation = loadIsolatedReferenceProjection(
        dropHasJustStoodTurnMock,
      );

      expect(
        deriveReachableHexes(
          unit,
          MovementType.Walk,
          occupiedGrid,
          capability,
          'normal',
          ruleOptions,
        ),
      ).toStrictEqual(
        referenceUnderSameMutation(
          unit,
          MovementType.Walk,
          occupiedGrid,
          capability,
          'normal',
          ruleOptions,
        ),
      );
      expect(
        mutatedLive(
          unit,
          MovementType.Walk,
          occupiedGrid,
          capability,
          'normal',
          ruleOptions,
        ),
      ).not.toStrictEqual(
        referenceUnderSameMutation(
          unit,
          MovementType.Walk,
          occupiedGrid,
          capability,
          'normal',
          ruleOptions,
        ),
      );
    });

    it('M4: mutating production TurnAwareGroundSearch is caught', () => {
      // Build a board where a straight elevated hex costs 1+1+1 = 3 MP (0 turns),
      // while a flat 2-hex detour costs 2 entry MP + 2 turns = 4 MP.
      const baseGrid = makeClearBoard(3);
      const hexes = new Map(baseGrid.hexes);
      const elevKey = coordToKey({ q: 0, r: -1 });
      hexes.set(elevKey, { ...hexes.get(elevKey)!, elevation: 1 });
      const unit: IUnitGameState = {
        ...makeUnitAtOrigin(),
        position: { q: 0, r: 0 },
        facing: 0 as Facing,
      };
      const grid = withUnitOccupant({ ...baseGrid, hexes }, unit);
      const capability: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
      };

      const disableTurnAwareMock = () => {
        const actual = jest.requireActual<
          typeof import('@/utils/gameplay/movement/turnAwareGroundSearch')
        >('@/utils/gameplay/movement/turnAwareGroundSearch');
        jest.doMock('@/utils/gameplay/movement/turnAwareGroundSearch', () => ({
          ...actual,
          findCheaperTurnAwareGroundPath: () => null,
        }));
      };
      const mutatedLive = loadMutatedLiveProjection(disableTurnAwareMock);
      const referenceUnderSameMutation =
        loadIsolatedReferenceProjection(disableTurnAwareMock);

      const expected = referenceUnderSameMutation(
        unit,
        MovementType.Walk,
        grid,
        capability,
      );
      expect(
        deriveReachableHexes(unit, MovementType.Walk, grid, capability),
      ).toStrictEqual(expected);
      expect(
        mutatedLive(unit, MovementType.Walk, grid, capability),
      ).not.toStrictEqual(expected);
    });
  });
});
