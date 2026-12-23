import type { IHexGrid, IMovementCapability } from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement';

import { Facing, MovementType } from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import * as movementPricing from '@/utils/gameplay/movement';

import { getValidMoveCandidates } from '../ai/MoveAI.movement';
import { createMinimalGrid } from '../runner/SimulationRunnerSupport';
import { referenceMoveCandidates } from './movementPricingReference.test-helpers';
import {
  analyzePricingDomain,
  independentStepEntryMpCost,
} from './movementPricingStepOneOracle.test-helpers';

jest.mock('@/utils/gameplay/movement', () => {
  const actual = jest.requireActual<typeof import('@/utils/gameplay/movement')>(
    '@/utils/gameplay/movement',
  );
  return {
    ...actual,
    calculateGroundPathMpCost: jest.fn(actual.calculateGroundPathMpCost),
    prepareGroundPathMpCost: jest.fn(actual.prepareGroundPathMpCost),
  };
});

const FACINGS = [0, 1, 2, 3, 4, 5] as const satisfies readonly Facing[];
const MODES = [MovementType.Walk, MovementType.Run, MovementType.Jump];
const DEFAULT_CAPABILITY: IMovementCapability = {
  walkMP: 2,
  runMP: 3,
  jumpMP: 2,
};

interface Case {
  name: string;
  grid: IHexGrid;
  capability?: IMovementCapability;
  context?: IMovementCostContext;
}

function gridWith(
  changes: Readonly<
    Record<
      string,
      { terrain?: string; elevation?: number; occupantId?: string }
    >
  >,
): IHexGrid {
  const grid = createMinimalGrid(2);
  const hexes = new Map(grid.hexes);
  for (const [key, change] of Object.entries(changes)) {
    const hex = hexes.get(key);
    if (!hex) throw new Error(`Missing test hex ${key}`);
    hexes.set(key, { ...hex, ...change });
  }
  return { ...grid, hexes };
}

const varied = gridWith({
  '1,0': { terrain: 'light_woods' },
  '0,1': { terrain: 'rough' },
  '-1,1': { elevation: 1 },
  '-1,0': { elevation: -1 },
  '0,-1': { terrain: 'water', elevation: -1 },
  '1,-1': { terrain: 'heavy_woods' },
});
const cases: Case[] = [
  {
    name: 'clear map and cutoff at every final facing',
    grid: createMinimalGrid(2),
  },
  {
    name: 'zero movement',
    grid: createMinimalGrid(2),
    capability: { walkMP: 0, runMP: 0, jumpMP: 0 },
  },
  {
    name: 'one MP cutoff',
    grid: varied,
    capability: { walkMP: 1, runMP: 1, jumpMP: 1 },
  },
  { name: 'terrain, elevation and water', grid: varied },
  {
    name: 'occupied destination and detour',
    grid: gridWith({
      '1,0': { occupantId: 'other' },
      '0,1': { occupantId: 'other-2' },
    }),
  },
  {
    name: 'blocked elevation ring',
    grid: gridWith(
      Object.fromEntries(
        ['1,0', '0,1', '-1,1', '-1,0', '0,-1', '1,-1'].map((key) => [
          key,
          { elevation: 9 },
        ]),
      ),
    ),
  },
  {
    name: 'explicit first-step context',
    grid: varied,
    context: { isFirstStep: true, declaredMovementType: MovementType.Run },
  },
  {
    name: 'explicit later-step context',
    grid: varied,
    context: { isFirstStep: false, declaredMovementType: MovementType.Run },
  },
  {
    name: 'infantry movement context',
    grid: varied,
    context: { movementTerrainProfile: 'infantry' },
  },
  {
    name: 'moonless night and optional rule context',
    grid: varied,
    context: {
      environmentalConditions: createEnvironmentalConditions({
        light: 'moonless',
      }),
      optionalRules: ['tacops_run_through_woods'],
      pilotAbilities: ['mountaineer'],
    },
  },
  {
    name: 'partial wing heat',
    grid: varied,
    capability: { walkMP: 2, runMP: 3, jumpMP: 3, partialWingJumpBonus: 1 },
  },
  {
    name: 'heat-free motive',
    grid: varied,
    capability: { walkMP: 2, runMP: 3, jumpMP: 2, movementHeatProfile: 'none' },
  },
];

describe('ordered movement candidates equal the pre-optimization implementation', () => {
  /**
   * Unchanged-domain lock + independent L1 step-1-water oracle.
   *
   * Frozen `referenceMoveCandidates` (`28625ed54`) omitted step-1
   * `isFirstStep = true` when `context?.isFirstStep` was `undefined`,
   * rejecting legal step-1 Run entries into Depth-1+ water.
   *
   * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
   * - `MoveStep.java:938-943` (`evaluateFirstStep`): `prev == null` sets
   *   `firstStep`; explicit `isFirstStep: false` (`prev != null`) keeps it false.
   * - `MoveStep.java:4089-4103` & `TWRulesMovement.java:70-83`: Running into
   *   Depth-1+ water is legal on step 1 (`1 base + 1 water + 1 elev = 3 MP`)
   *   and illegal whenever `!isFirstStep()`.
   */
  it.each(cases)(
    '$name',
    ({ grid, capability = DEFAULT_CAPABILITY, context }) => {
      for (const facing of FACINGS) {
        for (const mode of MODES) {
          const position = {
            unitId: 'moving-unit',
            coord: { q: 0, r: 0 },
            facing,
            prone: false,
          };
          const actual = getValidMoveCandidates(
            grid,
            position,
            mode,
            capability,
            context,
          );
          const base = referenceMoveCandidates(
            grid,
            position,
            mode,
            capability,
            context,
          );
          const analysis = analyzePricingDomain(
            grid,
            position,
            mode,
            capability,
            context,
          );

          // Prove the independent oracle reproduces frozen 28625ed54 verbatim
          // when emulating its omitted step-1 `isFirstStep` flag.
          expect(analysis.legacyFirstStepMoves).toStrictEqual(base);

          if (!analysis.isStepOneWaterRunDomain) {
            // Unchanged domain (including `explicit later-step context` with
            // `isFirstStep: false`): strictly byte-equal to untouched frozen
            // `referenceMoveCandidates`, and agreed by independent oracle.
            expect(actual).toStrictEqual(base);
            expect(actual).toStrictEqual(analysis.expectedMoves);
          } else {
            // Corrected L1 domain: full ordered list strictly matches the
            // independent MegaMek step-1-water oracle, and every move added
            // over frozen `base` is proved legal on step 1 and blocked on
            // later steps (`isFirstStep = false`).
            expect(actual).toStrictEqual(analysis.expectedMoves);
            expect(analysis.addedStepOneWaterMoves.length).toBeGreaterThan(0);
            for (const added of analysis.addedStepOneWaterMoves) {
              const stepOneCost = independentStepEntryMpCost(
                grid,
                position.coord,
                added.destination,
                mode,
                context,
                true,
              );
              const laterStepCost = independentStepEntryMpCost(
                grid,
                position.coord,
                added.destination,
                mode,
                context,
                false,
              );
              expect(stepOneCost).toBe(added.mpCost);
              expect(laterStepCost).toBe(Infinity);
            }
          }
        }
      }
    },
  );

  it('exercises unchanged byte-equality, L1 step-1 water correction, and R2 later-step water blocking across the matrix', () => {
    let unchangedPairs = 0;
    let stepOneWaterPairs = 0;
    let addedMovesTotal = 0;

    for (const c of cases) {
      const capability = c.capability ?? DEFAULT_CAPABILITY;
      for (const facing of FACINGS) {
        for (const mode of MODES) {
          const position = {
            unitId: 'moving-unit',
            coord: { q: 0, r: 0 },
            facing,
            prone: false,
          };
          const analysis = analyzePricingDomain(
            c.grid,
            position,
            mode,
            capability,
            c.context,
          );
          if (analysis.isStepOneWaterRunDomain) {
            stepOneWaterPairs++;
            addedMovesTotal += analysis.addedStepOneWaterMoves.length;
          } else {
            unchangedPairs++;
          }
        }
      }
    }

    // 12 cases x 6 facings x 3 modes = 216 pairs: 213 unchanged + 3 L1 step-1 water.
    expect(unchangedPairs).toBe(213);
    expect(stepOneWaterPairs).toBe(3);
    expect(addedMovesTotal).toBe(3);

    // Direct discriminating control between step-1 allowed (L1) and explicit
    // `isFirstStep: false` blocked (R2, MoveStep.java:938-943,4089-4103).
    const northOrigin = {
      unitId: 'moving-unit',
      coord: { q: 0, r: 0 },
      facing: Facing.North,
      prone: false,
    };
    const stepOneRun = getValidMoveCandidates(
      varied,
      northOrigin,
      MovementType.Run,
      DEFAULT_CAPABILITY,
    );
    const laterStepRun = getValidMoveCandidates(
      varied,
      northOrigin,
      MovementType.Run,
      DEFAULT_CAPABILITY,
      { isFirstStep: false, declaredMovementType: MovementType.Run },
    );
    expect(
      stepOneRun.find(
        (m) =>
          m.destination.q === 0 &&
          m.destination.r === -1 &&
          m.facing === Facing.North,
      ),
    ).toStrictEqual({
      destination: { q: 0, r: -1 },
      facing: Facing.North,
      movementType: MovementType.Run,
      mpCost: 3,
      heatGenerated: 2,
    });
    expect(
      laterStepRun.some((m) => m.destination.q === 0 && m.destination.r === -1),
    ).toBe(false);
  });

  it('prices each adjacent ground destination once while retaining all facing candidates', () => {
    const prepared = jest
      .mocked(movementPricing.prepareGroundPathMpCost)
      .mockClear();
    const single = jest
      .mocked(movementPricing.calculateGroundPathMpCost)
      .mockClear();
    const grid = createMinimalGrid(1);
    const position = {
      unitId: 'moving-unit',
      coord: { q: 0, r: 0 },
      facing: Facing.North,
      prone: false,
    };
    const capability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    expect(
      getValidMoveCandidates(grid, position, MovementType.Walk, capability),
    ).toStrictEqual(
      referenceMoveCandidates(grid, position, MovementType.Walk, capability),
    );
    expect(prepared).toHaveBeenCalledTimes(6);
    expect(single).not.toHaveBeenCalled();

    prepared.mockClear();
    getValidMoveCandidates(grid, position, MovementType.Jump, capability);
    getValidMoveCandidates(grid, position, MovementType.Walk, {
      walkMP: 0,
      runMP: 0,
      jumpMP: 0,
    });
    expect(prepared).not.toHaveBeenCalled();
  });
});
