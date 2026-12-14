import { describe, expect, it } from '@jest/globals';

import type {
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
  MovementMotiveMode,
} from '@/types/gameplay';

import { getValidMoveCandidates } from '@/simulation/ai/MoveAI.movement';
import { Facing, MovementType } from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import {
  calculatePathMovementCost,
  getHexMovementCost,
  getMovementStepCostBreakdown,
} from '../calculations';
import { validateCommittedMovement } from '../commitValidation';
import { movementCostContextForStep } from '../costContext';
import { routeLeg } from '../intentRouting';
import { movementModeForPath, movementModeForRange } from '../mode';
import {
  createPathSearchSpace,
  findPath,
  findPathInSearchSpace,
  floodSearchSpace,
} from '../pathfinding';
import { deriveReachableHexes } from '../reachable';
import { blocksWaterMovement } from '../terrainRules';
import {
  calculateGroundPathMpCost,
  planMovement,
  prepareGroundPathMpCost,
  validateMovement,
} from '../validation';
import { makeUnitAtOrigin, setHex } from './reachable.test-helpers';

function makeWaterGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 3 });
  // (0,-1) is adjacent North of origin (0,0); (0,-2) is step 2 North.
  // (1,-1) is adjacent Northeast of origin (0,0) for Maneuvering Ace lateral right.
  grid = setHex(grid, { q: 0, r: -1 }, 'water', -1);
  grid = setHex(grid, { q: 0, r: -2 }, 'water', -1);
  grid = setHex(grid, { q: 1, r: -1 }, 'water', -1);
  return grid;
}

function makeStep2WaterGrid(): IHexGrid {
  // (0,-1) is clear land; (0,-2) is Depth-1 water reached on step 2.
  return setHex(createHexGrid({ radius: 3 }), { q: 0, r: -2 }, 'water', -1);
}

function makeAllWaterGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 3 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, 'water', -1);
  }
  return grid;
}

function makeOriginPosition(facing: Facing = Facing.North): IUnitPosition {
  return {
    unitId: 'u1',
    coord: { q: 0, r: 0 },
    facing,
    prone: false,
  };
}

function makeUnit(
  overrides: {
    readonly abilities?: readonly string[];
    readonly facing?: Facing;
  } = {},
) {
  return {
    ...makeUnitAtOrigin(),
    facing: overrides.facing ?? Facing.North,
    ...(overrides.abilities ? { abilities: [...overrides.abilities] } : {}),
  };
}

const COMPENDIUM_WALK_CAPABILITY: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 4,
  movementMode: 'walk',
};

const NIGHT_CONDITIONS = createEnvironmentalConditions({ light: 'night' });

describe('R1: walk capability mode resolution and running-gait legality', () => {
  it('maps Run, Sprint, and Evade to run even when capability.movementMode is walk', () => {
    for (const move of [
      MovementType.Run,
      MovementType.Sprint,
      MovementType.Evade,
    ]) {
      expect(movementModeForPath(move, COMPENDIUM_WALK_CAPABILITY)).toBe('run');
      expect(movementModeForRange(move, COMPENDIUM_WALK_CAPABILITY)).toBe(
        'run',
      );
    }
    expect(
      movementModeForPath(MovementType.Walk, COMPENDIUM_WALK_CAPABILITY),
    ).toBe('walk');
    expect(
      movementModeForPath(MovementType.Stationary, COMPENDIUM_WALK_CAPABILITY),
    ).toBe('walk');
    expect(
      movementModeForPath(MovementType.Jump, COMPENDIUM_WALK_CAPABILITY),
    ).toBe('jump');
  });

  it('preserves motive-specific chassis modes separately from running gait', () => {
    const vehicleMotives: readonly MovementMotiveMode[] = [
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
    for (const motive of vehicleMotives) {
      const cap: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementMode: motive,
      };
      for (const move of [
        MovementType.Walk,
        MovementType.Run,
        MovementType.Sprint,
        MovementType.Evade,
      ]) {
        expect(movementModeForPath(move, cap)).toBe(motive);
      }
      expect(movementModeForPath(MovementType.Jump, cap)).toBe('jump');
    }
  });

  it.each([MovementType.Run, MovementType.Sprint, MovementType.Evade])(
    'enforces tm_nightwalker low-light prohibition for movementMode=walk on %s across all movement surfaces',
    (movementType) => {
      const grid = createHexGrid({ radius: 3 });
      const target = { q: 0, r: -1 };
      const unit = makeUnit({ abilities: ['tm_nightwalker'] });
      const position = makeOriginPosition(Facing.North);

      const resolvedMode = movementModeForPath(
        movementType,
        COMPENDIUM_WALK_CAPABILITY,
      );
      const step = getMovementStepCostBreakdown(
        grid,
        target,
        resolvedMode,
        position.coord,
        {
          environmentalConditions: NIGHT_CONDITIONS,
          pilotAbilities: ['tm_nightwalker'],
        },
      );
      expect(step.mpCost).toBe(Infinity);
      expect(step.blockedReason).toContain('Nightwalker prohibits running');

      // Direct caller passing 'walk' with running declaredMovementType is also blocked.
      const directDeclaredStep = getMovementStepCostBreakdown(
        grid,
        target,
        'walk',
        position.coord,
        {
          declaredMovementType: movementType,
          environmentalConditions: NIGHT_CONDITIONS,
          pilotAbilities: ['tm_nightwalker'],
        },
      );
      expect(directDeclaredStep.mpCost).toBe(Infinity);
      expect(directDeclaredStep.blockedReason).toContain(
        'Nightwalker prohibits running',
      );

      // planMovement / validateMovement without explicit declaredMovementType in movementContext.
      const planned = planMovement({
        grid,
        position,
        destination: target,
        newFacing: Facing.North,
        movementType,
        capability: COMPENDIUM_WALK_CAPABILITY,
        environmentalConditions: NIGHT_CONDITIONS,
        movementContext: { pilotAbilities: ['tm_nightwalker'] },
      });
      expect(planned.valid).toBe(false);
      expect(planned.error).toContain('Nightwalker prohibits running');

      const reachable = deriveReachableHexes(
        unit,
        movementType,
        grid,
        COMPENDIUM_WALK_CAPABILITY,
        'normal',
        { environmentalConditions: NIGHT_CONDITIONS },
      );
      const targetHex = reachable.find(
        (h) => h.hex.q === target.q && h.hex.r === target.r,
      );
      expect(targetHex?.reachable).toBe(false);
      expect(targetHex?.blockedReason).toContain(
        'Nightwalker prohibits running',
      );

      const committed = validateCommittedMovement({
        grid,
        unit,
        to: target,
        facing: Facing.North,
        movementType,
        capability: COMPENDIUM_WALK_CAPABILITY,
        environmentalConditions: NIGHT_CONDITIONS,
      });
      expect(committed.valid).toBe(false);

      const leg = routeLeg({
        unitId: unit.id,
        grid,
        from: { hex: position.coord, facing: Facing.North },
        to: target,
        mode: movementType,
        capability: COMPENDIUM_WALK_CAPABILITY,
        currentHeat: 0,
        consumedMp: 0,
        startsMove: true,
        movementContext: {
          environmentalConditions: NIGHT_CONDITIONS,
          pilotAbilities: ['tm_nightwalker'],
        },
      });
      expect(leg).toBeNull();

      const candidates = getValidMoveCandidates(
        grid,
        position,
        movementType,
        COMPENDIUM_WALK_CAPABILITY,
        {
          environmentalConditions: NIGHT_CONDITIONS,
          pilotAbilities: ['tm_nightwalker'],
        },
      );
      // Only in-place turns (6 facings) remain legal; all displacing moves blocked.
      expect(
        candidates.every((c) => c.destination.q === 0 && c.destination.r === 0),
      ).toBe(true);
      expect(candidates).toHaveLength(6);
    },
  );

  it('still allows Walk with Nightwalker relief for movementMode=walk and does not block VTOL/hover', () => {
    const grid = createHexGrid({ radius: 3 });
    const target = { q: 0, r: -1 };
    const walkStep = getMovementStepCostBreakdown(
      grid,
      target,
      movementModeForPath(MovementType.Walk, COMPENDIUM_WALK_CAPABILITY),
      { q: 0, r: 0 },
      {
        declaredMovementType: MovementType.Walk,
        environmentalConditions: NIGHT_CONDITIONS,
        pilotAbilities: ['tm_nightwalker'],
      },
    );
    expect(walkStep.mpCost).toBe(1);
    expect(walkStep.blockedReason).toBeUndefined();

    // MegaMek 48fcb2f64 VTOL.java:378 (`VTOL.isNightwalker()` returns false)
    for (const motive of ['vtol', 'hover'] as const) {
      const step = getMovementStepCostBreakdown(
        grid,
        target,
        motive,
        { q: 0, r: 0 },
        {
          declaredMovementType: MovementType.Run,
          environmentalConditions: NIGHT_CONDITIONS,
          pilotAbilities: ['tm_nightwalker'],
        },
      );
      expect(step.mpCost).toBe(1);
      expect(step.blockedReason).toBeUndefined();
    }
  });

  it.each([MovementType.Run, MovementType.Sprint, MovementType.Evade])(
    'blocks step-2+ water entry for movementMode=walk on %s (MoveStep.java:4091-4103)',
    (movementType) => {
      const grid = makeStep2WaterGrid();
      const target = { q: 0, r: -2 };
      const position = makeOriginPosition(Facing.North);

      const resolvedMode = movementModeForPath(
        movementType,
        COMPENDIUM_WALK_CAPABILITY,
      );
      expect(
        getHexMovementCost(
          grid,
          target,
          resolvedMode,
          { q: 0, r: -1 },
          {
            declaredMovementType: movementType,
            isFirstStep: false,
          },
        ),
      ).toBe(Infinity);

      // Step 2 into water via planMovement (must not allow straight (0,0)->(0,-1)->(0,-2)).
      const planned = planMovement({
        grid,
        position,
        destination: target,
        newFacing: Facing.North,
        movementType,
        capability: COMPENDIUM_WALK_CAPABILITY,
      });
      expect(planned.valid).toBe(false);

      // Preview suffix leg (startsMove: false) entering water directly from (0,-1).
      const suffixLeg = routeLeg({
        unitId: 'unit-1',
        grid,
        from: { hex: { q: 0, r: -1 }, facing: Facing.North },
        to: target,
        mode: movementType,
        capability: COMPENDIUM_WALK_CAPABILITY,
        currentHeat: 0,
        consumedMp: 1,
        startsMove: false,
      });
      expect(suffixLeg).toBeNull();
    },
  );

  it.each([MovementType.Run, MovementType.Sprint, MovementType.Evade])(
    'blocks step-2+ water entry for non-exempt motive-specific modes on %s (TWRulesMovement.java:70-83)',
    (movementType) => {
      // biped_swim and quad_swim on all-water grid
      const allWater = makeAllWaterGrid();
      for (const motive of ['biped_swim', 'quad_swim'] as const) {
        expect(
          blocksWaterMovement(motive, {
            declaredMovementType: movementType,
            isFirstStep: false,
          }),
        ).toBe(true);
        expect(
          blocksWaterMovement(motive, {
            declaredMovementType: movementType,
            isFirstStep: true,
          }),
        ).toBe(false);

        const cap: IMovementCapability = {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: motive,
        };
        // planMovement with no explicit movementContext.declaredMovementType must still block step 2+!
        const step2Plan = planMovement({
          grid: allWater,
          position: makeOriginPosition(Facing.North),
          destination: { q: 0, r: -2 },
          newFacing: Facing.North,
          movementType,
          capability: cap,
        });
        expect(step2Plan.valid).toBe(false);

        // Step 1 remains legal.
        const step1Plan = planMovement({
          grid: allWater,
          position: makeOriginPosition(Facing.North),
          destination: { q: 0, r: -1 },
          newFacing: Facing.North,
          movementType,
          capability: cap,
        });
        expect(step1Plan.valid).toBe(true);
      }

      // flotationHull tracked / wheeled vehicles: Walk allowed, step-2+ Run/Sprint/Evade blocked.
      const step2Grid = makeStep2WaterGrid();
      for (const motive of ['tracked', 'wheeled'] as const) {
        const waterContext = {
          declaredMovementType: movementType,
          isFirstStep: false,
          waterCapability: { flotationHull: true },
        };
        expect(blocksWaterMovement(motive, waterContext)).toBe(true);
        expect(
          blocksWaterMovement(motive, {
            declaredMovementType: MovementType.Walk,
            isFirstStep: false,
            waterCapability: { flotationHull: true },
          }),
        ).toBe(false);

        const cap: IMovementCapability = {
          walkMP: 6,
          runMP: 9,
          jumpMP: 0,
          movementMode: motive,
          waterCapability: { flotationHull: true },
        };
        const step2Plan = planMovement({
          grid: step2Grid,
          position: makeOriginPosition(Facing.North),
          destination: { q: 0, r: -2 },
          newFacing: Facing.North,
          movementType,
          capability: cap,
          movementContext: { waterCapability: { flotationHull: true } },
        });
        expect(step2Plan.valid).toBe(false);
      }

      // Water-run-exempt motives and fullyAmphibious remain allowed.
      for (const exempt of [
        'hover',
        'naval',
        'hydrofoil',
        'submarine',
        'umu',
        'vtol',
        'wige',
      ] as const) {
        expect(
          blocksWaterMovement(exempt, {
            declaredMovementType: movementType,
            isFirstStep: false,
          }),
        ).toBe(false);
      }
      expect(
        blocksWaterMovement('tracked', {
          declaredMovementType: movementType,
          isFirstStep: false,
          waterCapability: { fullyAmphibious: true },
        }),
      ).toBe(false);
    },
  );
});

describe('R2: explicit later-step isFirstStep=false preserved while keeping genuine first-step water entry', () => {
  it('preserves explicit isFirstStep=false in movementCostContextForStep and transitions step 2+ to false', () => {
    expect(movementCostContextForStep({}, true).isFirstStep).toBe(true);
    expect(movementCostContextForStep({}, false).isFirstStep).toBe(false);
    expect(
      movementCostContextForStep({ isFirstStep: true }, true).isFirstStep,
    ).toBe(true);
    expect(
      movementCostContextForStep({ isFirstStep: true }, false).isFirstStep,
    ).toBe(false);

    const laterStep = { isFirstStep: false } as const;
    expect(movementCostContextForStep(laterStep, true).isFirstStep).toBe(false);
    expect(movementCostContextForStep(laterStep, true)).toBe(laterStep);
    expect(movementCostContextForStep(laterStep, false).isFirstStep).toBe(
      false,
    );
  });

  it('preserves genuine first-step water Run entry (undefined / true) and blocks step 2+', () => {
    const waterGrid = makeWaterGrid();
    const step2Grid = makeStep2WaterGrid();
    const oneStepPath = [
      { q: 0, r: 0 },
      { q: 0, r: -1 },
    ];
    const twoStepPath = [
      { q: 0, r: 0 },
      { q: 0, r: -1 },
      { q: 0, r: -2 },
    ];

    for (const context of [undefined, { isFirstStep: true }] as const) {
      expect(
        calculatePathMovementCost(waterGrid, oneStepPath, 'run', context),
      ).toBe(3);
      expect(
        calculatePathMovementCost(step2Grid, twoStepPath, 'run', context),
      ).toBe(Infinity);

      expect(
        calculateGroundPathMpCost(
          waterGrid,
          oneStepPath,
          'run',
          Facing.North,
          Facing.North,
          context,
        ),
      ).toBe(3);
      expect(
        calculateGroundPathMpCost(
          step2Grid,
          twoStepPath,
          'run',
          Facing.North,
          Facing.North,
          context,
        ),
      ).toBe(Infinity);

      expect(
        findPath({
          grid: waterGrid,
          start: { q: 0, r: 0 },
          end: { q: 0, r: -1 },
          movementType: 'run',
          context,
        }),
      ).toEqual(oneStepPath);
      expect(
        findPath({
          grid: step2Grid,
          start: { q: 0, r: 0 },
          end: { q: 0, r: -2 },
          movementType: 'run',
          context,
        }),
      ).toBeNull();

      const space = createPathSearchSpace(
        waterGrid,
        { q: 0, r: 0 },
        'run',
        context ?? {},
      );
      expect(findPathInSearchSpace(space, { q: 0, r: -1 })).toEqual(
        oneStepPath,
      );
      expect(floodSearchSpace(space, 3).get('0,-1')).toBe(3);

      const planned = planMovement({
        grid: waterGrid,
        position: makeOriginPosition(Facing.North),
        destination: { q: 0, r: -1 },
        newFacing: Facing.North,
        movementType: MovementType.Run,
        capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
        movementContext: context,
      });
      expect(planned).toMatchObject({ valid: true, mpCost: 3 });
    }
  });

  it('keeps explicit isFirstStep=false blocked on step 1 across validation, pathfinding, calculations, AI, and preview', () => {
    const waterGrid = makeWaterGrid();
    const oneStepPath = [
      { q: 0, r: 0 },
      { q: 0, r: -1 },
    ];
    const laterContext = {
      isFirstStep: false,
      declaredMovementType: MovementType.Run,
    } as const;

    // 1. calculations.ts:346 (calculatePathMovementCost with default startsMove: true)
    expect(
      calculatePathMovementCost(waterGrid, oneStepPath, 'run', laterContext, {
        startsMove: true,
      }),
    ).toBe(Infinity);

    // 2. validation.ts:546 (calculateGroundPathMpCost / prepareGroundPathMpCost)
    expect(
      calculateGroundPathMpCost(
        waterGrid,
        oneStepPath,
        'run',
        Facing.North,
        Facing.North,
        laterContext,
      ),
    ).toBe(Infinity);
    expect(
      prepareGroundPathMpCost(
        waterGrid,
        oneStepPath,
        'run',
        Facing.North,
        laterContext,
      )(Facing.North),
    ).toBe(Infinity);

    // 3. pathfinding.ts:96 (createPathSearchSpace memoized stepCost + search + flood)
    const space = createPathSearchSpace(
      waterGrid,
      { q: 0, r: 0 },
      'run',
      laterContext,
    );
    expect(
      space.stepCost({ q: 0, r: 0 }, '0,0', 0, { q: 0, r: -1 }, true),
    ).toBe(Infinity);
    expect(
      space.stepCost({ q: 0, r: 0 }, '0,0', 0, { q: 0, r: -1 }, false),
    ).toBe(Infinity);
    expect(findPathInSearchSpace(space, { q: 0, r: -1 })).toBeNull();
    expect(floodSearchSpace(space, 6).has('0,-1')).toBe(false);

    // 4. pathfinding.ts:125 (findPath with startsMove: true)
    expect(
      findPath({
        grid: waterGrid,
        start: { q: 0, r: 0 },
        end: { q: 0, r: -1 },
        movementType: 'run',
        context: laterContext,
        startsMove: true,
      }),
    ).toBeNull();

    // 5. validation.ts:419 (groundPathFailure via validateMovement / planMovement)
    const blocked = validateMovement({
      grid: waterGrid,
      position: makeOriginPosition(Facing.North),
      destination: { q: 0, r: -1 },
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      movementContext: laterContext,
    });
    expect(blocked.valid).toBe(false);
    expect(blocked.error).toBe('Water blocks ground movement');

    // 6. validation.ts:459 (maneuveringAceLateralStepCost)
    // (1,-1) is water; lateral right from Facing.North.
    // On genuine first step (isFirstStep: true), lateral Run costs 3 + 1 = 4 MP (valid).
    // With explicit isFirstStep: false, lateral Run into water must stay blocked.
    const lateralAllowed = planMovement({
      grid: waterGrid,
      position: makeOriginPosition(Facing.North),
      destination: { q: 1, r: -1 },
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      movementContext: {
        isFirstStep: true,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(lateralAllowed).toMatchObject({ valid: true, mpCost: 4 });

    const lateralBlocked = planMovement({
      grid: waterGrid,
      position: makeOriginPosition(Facing.North),
      destination: { q: 1, r: -1 },
      newFacing: Facing.North,
      movementType: MovementType.Run,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
      movementContext: {
        isFirstStep: false,
        pilotAbilities: ['maneuvering_ace'],
      },
    });
    expect(lateralBlocked.valid).toBe(false);
    expect(lateralBlocked.error).toBe('Water blocks ground movement');

    // 7. AI candidate search (default walk + biped_swim/quad_swim)
    const walkCandidates = getValidMoveCandidates(
      waterGrid,
      makeOriginPosition(Facing.North),
      MovementType.Run,
      { walkMP: 2, runMP: 3, jumpMP: 0 },
      laterContext,
    );
    expect(
      walkCandidates.some(
        (c) => c.destination.q === 0 && c.destination.r === -1,
      ),
    ).toBe(false);

    const allWater = makeAllWaterGrid();
    for (const motive of ['biped_swim', 'quad_swim'] as const) {
      const swimCandidates = getValidMoveCandidates(
        allWater,
        makeOriginPosition(Facing.North),
        MovementType.Sprint,
        { walkMP: 4, runMP: 6, jumpMP: 0, movementMode: motive },
        laterContext,
      );
      expect(
        swimCandidates.every(
          (c) => c.destination.q === 0 && c.destination.r === 0,
        ),
      ).toBe(true);
    }

    // 8. Preview routeLeg with startsMove: true + explicit isFirstStep: false
    const previewLeg = routeLeg({
      unitId: 'unit-1',
      grid: waterGrid,
      from: { hex: { q: 0, r: 0 }, facing: Facing.North },
      to: { q: 0, r: -1 },
      mode: MovementType.Run,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      currentHeat: 0,
      consumedMp: 0,
      startsMove: true,
      movementContext: laterContext,
    });
    expect(previewLeg).toBeNull();
  });
});
