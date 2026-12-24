/**
 * Focused regression and parity tests for Phase 2 movement cost-context overlay
 * consolidation (`costContext.ts`, `MoveAI.movement.ts`,
 * `BotPlayerMovementDecision.ts`, `intentRouting.ts`) and `intentRouting.ts`
 * memo-key completeness.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`goalPins.megamek` in `config/reference-policy/derivation.json`):
 * - First/later-step evaluation & water run prohibition:
 *   `megamek/src/megamek/common/moves/MoveStep.java:938-943,4091-4103`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesMovement.java:70-83`
 * - Bridge clearance & zero-height units:
 *   `megamek/src/megamek/common/units/Entity.java:3311-3313`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:2912-2930`
 * - Per-motive terrain, amphibious water, and low-light rules:
 *   `megamek/src/megamek/common/Hex.java:677-683`,
 *   `megamek/src/megamek/common/moves/MoveStep.java:3309-3340,3408-3445`
 */

import { describe, expect, it } from '@jest/globals';

import {
  resolveAIMoveTurnOptions,
  resolveAIMovementPostureOptions,
  resolveBotMovementCostContext,
} from '@/simulation/ai/BotPlayerMovementDecision';
import { getValidMoveCandidates } from '@/simulation/ai/MoveAI.movement';
import { createMinimalGrid } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IUnitPosition,
} from '@/types/gameplay';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  resolveMovementCostContextForCapability,
  type IMovementCostContext,
} from '../costContext';
import {
  routeLeg,
  routeLegMemoized,
  routeLegMemoKey,
  type IRouteLegRequest,
} from '../intentRouting';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
const S1: IHexCoordinate = { q: 0, r: 1 };
const N1: IHexCoordinate = { q: 0, r: -1 };
const WATER_1 = JSON.stringify([{ type: 'water', level: 1 }]);
const WATER_BRIDGE_1 = JSON.stringify([
  { type: 'water', level: 1 },
  { type: 'bridge', level: 1 },
]);
const WATER_BRIDGE_2 = JSON.stringify([
  { type: 'water', level: 1 },
  { type: 'bridge', level: 2 },
]);

function gridWith(
  changes: Readonly<
    Record<string, { readonly terrain?: string; readonly elevation?: number }>
  >,
  radius = 3,
): IHexGrid {
  const base = createMinimalGrid(radius);
  const hexes = new Map(base.hexes);
  for (const [key, patch] of Object.entries(changes)) {
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, { ...existing, ...patch });
  }
  return { ...base, hexes };
}

function posAt(
  coord: IHexCoordinate = ORIGIN,
  facing: Facing = Facing.South,
): IUnitPosition {
  return {
    unitId: 'unit-1',
    coord,
    facing,
    prone: false,
  };
}

function legRequest(
  grid: IHexGrid,
  overrides: Partial<IRouteLegRequest> = {},
): IRouteLegRequest {
  return {
    unitId: 'unit-1',
    grid,
    from: { hex: ORIGIN, facing: Facing.South },
    to: S1,
    mode: MovementType.Walk,
    capability: { walkMP: 4, runMP: 6, jumpMP: 4 },
    currentHeat: 0,
    consumedMp: 0,
    startsMove: true,
    ...overrides,
  };
}

describe('D1: MoveAI.movement.ts cost-context overlay ignores undefined and preserves meaningful overrides', () => {
  it('preserves capability movementTerrainProfile when caller passes explicit undefined', () => {
    const grid = gridWith({
      [coordToKey(S1)]: { terrain: 'light_woods', elevation: 0 },
    });
    const infantryCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };

    const moves = getValidMoveCandidates(
      grid,
      posAt(),
      MovementType.Walk,
      infantryCap,
      { movementTerrainProfile: undefined },
    );

    expect(
      moves.find(
        (m) =>
          m.destination.q === S1.q &&
          m.destination.r === S1.r &&
          m.facing === Facing.South,
      ),
    ).toMatchObject({ mpCost: 1 });
  });

  it('preserves capability unitHeight on undefined override and honors explicit unitHeight=0 override', () => {
    const bridge2Grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: WATER_1, elevation: 0 },
      [coordToKey(S1)]: { terrain: WATER_BRIDGE_2, elevation: 0 },
    });
    const bridge1Grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: WATER_1, elevation: 0 },
      [coordToKey(S1)]: { terrain: WATER_BRIDGE_1, elevation: 0 },
    });
    const tallNavalCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
      unitHeight: 2,
    };

    // Explicit undefined must NOT wipe capability.unitHeight=2 -> stays blocked under bridge level 2.
    const withUndefinedHeight = getValidMoveCandidates(
      bridge2Grid,
      posAt(),
      MovementType.Walk,
      tallNavalCap,
      { unitHeight: undefined },
    );
    expect(
      withUndefinedHeight.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(false);

    // Explicit unitHeight=0 overrides capability.unitHeight=2 -> passes under bridge level 1 (0 < 1).
    const withZeroHeight = getValidMoveCandidates(
      bridge1Grid,
      posAt(),
      MovementType.Walk,
      tallNavalCap,
      { unitHeight: 0 },
    );
    expect(
      withZeroHeight.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(true);
  });

  it('preserves declared gait on undefined override and honors explicit waterCapability false override', () => {
    const waterGrid = gridWith({
      [coordToKey(S1)]: { terrain: WATER_1, elevation: -1 },
    });
    const swimCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      sprintMP: 8,
      jumpMP: 0,
      movementMode: 'biped_swim',
    };

    // Explicit declaredMovementType: undefined must NOT drop Sprint gait on later-step water check.
    const swimMoves = getValidMoveCandidates(
      waterGrid,
      posAt(),
      MovementType.Sprint,
      swimCap,
      { declaredMovementType: undefined, isFirstStep: false },
    );
    expect(
      swimMoves.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(false);

    // Explicit waterCapability={ fullyAmphibious: false } overrides capability.waterCapability={ fullyAmphibious: true }.
    const amphibTankCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
      waterCapability: { fullyAmphibious: true },
    };
    const disabledAmphibMoves = getValidMoveCandidates(
      waterGrid,
      posAt(),
      MovementType.Walk,
      amphibTankCap,
      { waterCapability: { fullyAmphibious: false } },
    );
    expect(
      disabledAmphibMoves.some(
        (m) => m.destination.q === S1.q && m.destination.r === S1.r,
      ),
    ).toBe(false);
  });

  it('preserves environmental Jump MP budget in MoveAI.movement.ts', () => {
    const clearGrid = createMinimalGrid(6);
    const jumpCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    const highGravEnv = createEnvironmentalConditions({ gravity: 2.0 });

    const normalMoves = getValidMoveCandidates(
      clearGrid,
      posAt(),
      MovementType.Jump,
      jumpCap,
    );
    const highGravMoves = getValidMoveCandidates(
      clearGrid,
      posAt(),
      MovementType.Jump,
      jumpCap,
      { environmentalConditions: highGravEnv },
    );

    const maxNormalJump = Math.max(...normalMoves.map((m) => m.mpCost));
    const maxHighGravJump = Math.max(...highGravMoves.map((m) => m.mpCost));
    expect(maxNormalJump).toBe(4);
    expect(maxHighGravJump).toBeLessThan(maxNormalJump);
  });
});

describe('D2: intentRouting.ts resolveLegMovementContext ignores undefined and preserves meaningful overrides', () => {
  it('preserves capability waterCapability, movementTerrainProfile, unitHeight, and declaredMovementType when movementContext has explicit undefined', () => {
    // 1. waterCapability: undefined must not disable amphibious tracked water entry.
    const waterGrid = gridWith({
      [coordToKey(S1)]: { terrain: WATER_1, elevation: -1 },
    });
    const amphibTankCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementHeatProfile: 'none',
      waterCapability: { fullyAmphibious: true },
    };
    const amphibLeg = routeLeg(
      legRequest(waterGrid, {
        capability: amphibTankCap,
        movementContext: { waterCapability: undefined },
      }),
    );
    expect(amphibLeg).toMatchObject({ path: [S1], mpCost: 4 });

    // Explicit waterCapability: { fullyAmphibious: false } MUST disable water entry.
    const disabledAmphibLeg = routeLeg(
      legRequest(waterGrid, {
        capability: amphibTankCap,
        movementContext: { waterCapability: { fullyAmphibious: false } },
      }),
    );
    expect(disabledAmphibLeg).toBeNull();

    // 2. movementTerrainProfile: undefined must not wipe infantry light_woods discount.
    const woodsGrid = gridWith({
      [coordToKey(S1)]: { terrain: 'light_woods', elevation: 0 },
    });
    const infantryCap: IMovementCapability = {
      walkMP: 1,
      runMP: 1,
      jumpMP: 0,
      movementTerrainProfile: 'infantry',
      movementHeatProfile: 'none',
      turnsAreFree: true,
    };
    const infantryLeg = routeLeg(
      legRequest(woodsGrid, {
        capability: infantryCap,
        movementContext: { movementTerrainProfile: undefined },
      }),
    );
    expect(infantryLeg).toMatchObject({ path: [S1], mpCost: 1 });

    // 3. unitHeight: undefined must not wipe capability.unitHeight=2; unitHeight: 0 must override.
    const bridge2Grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: WATER_1, elevation: 0 },
      [coordToKey(S1)]: { terrain: WATER_BRIDGE_2, elevation: 0 },
    });
    const bridge1Grid = gridWith({
      [coordToKey(ORIGIN)]: { terrain: WATER_1, elevation: 0 },
      [coordToKey(S1)]: { terrain: WATER_BRIDGE_1, elevation: 0 },
    });
    const tallNavalCap: IMovementCapability = {
      walkMP: 2,
      runMP: 3,
      jumpMP: 0,
      movementMode: 'naval',
      movementHeatProfile: 'none',
      unitHeight: 2,
    };
    expect(
      routeLeg(
        legRequest(bridge2Grid, {
          capability: tallNavalCap,
          movementContext: { unitHeight: undefined },
        }),
      ),
    ).toBeNull();
    expect(
      routeLeg(
        legRequest(bridge1Grid, {
          capability: tallNavalCap,
          movementContext: { unitHeight: 0 },
        }),
      ),
    ).toMatchObject({ path: [S1], mpCost: 1 });

    // 4. declaredMovementType: undefined must not drop Sprint gait on later-leg water entry.
    const swimCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      sprintMP: 8,
      jumpMP: 0,
      movementMode: 'biped_swim',
    };
    expect(
      routeLeg(
        legRequest(waterGrid, {
          mode: MovementType.Sprint,
          capability: swimCap,
          startsMove: false,
          movementContext: { declaredMovementType: undefined },
        }),
      ),
    ).toBeNull();
  });
});

describe('D3: intentRouting.ts routeLegMemoKey and routeLegMemoized cover first/later-step facts and every pricing field', () => {
  it('separates routeLegMemoKey and routeLegMemoized results when movementContext.isFirstStep toggles on startsMove=true', () => {
    const waterGrid = gridWith({
      [coordToKey(S1)]: { terrain: WATER_1, elevation: -1 },
    });
    const base = legRequest(waterGrid, {
      mode: MovementType.Run,
      capability: { walkMP: 3, runMP: 5, jumpMP: 0, movementMode: 'walk' },
      startsMove: true,
    });
    const firstStepReq: IRouteLegRequest = {
      ...base,
      movementContext: { isFirstStep: true },
    };
    const laterStepReq: IRouteLegRequest = {
      ...base,
      movementContext: { isFirstStep: false },
    };

    expect(routeLegMemoKey(base)).not.toBe(routeLegMemoKey(laterStepReq));
    expect(routeLegMemoKey(firstStepReq)).not.toBe(
      routeLegMemoKey(laterStepReq),
    );

    // Cache populated with legal first-step water Run must NOT serve stale leg for isFirstStep: false.
    const cacheForward = new Map<string, ILocomotionLeg | null>();
    const firstLeg = routeLegMemoized(firstStepReq, cacheForward);
    const laterLeg = routeLegMemoized(laterStepReq, cacheForward);
    expect(firstLeg).toMatchObject({ path: [S1], mpCost: 3 });
    expect(laterLeg).toBeNull();

    // Reverse order: cached null for isFirstStep: false must NOT poison isFirstStep: true or undefined.
    const cacheReverse = new Map<string, ILocomotionLeg | null>();
    expect(routeLegMemoized(laterStepReq, cacheReverse)).toBeNull();
    expect(routeLegMemoized(firstStepReq, cacheReverse)).toMatchObject({
      path: [S1],
      mpCost: 3,
    });
    expect(routeLegMemoized(base, cacheReverse)).toMatchObject({
      path: [S1],
      mpCost: 3,
    });
  });

  it('produces identical memo keys for explicit undefined overrides vs omitted keys and separates every pricing field', () => {
    const grid = createMinimalGrid(4);
    const richCap: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 4,
      movementMode: 'tracked',
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
    };
    const base = legRequest(grid, {
      capability: richCap,
      to: N1,
      from: { hex: ORIGIN, facing: Facing.North },
    });

    // Explicit undefined keys must not alter the resolved memo key.
    expect(
      routeLegMemoKey({
        ...base,
        movementContext: {
          declaredMovementType: undefined,
          isFirstStep: undefined,
          movementTerrainProfile: undefined,
          pavementRoadBonusProfile: undefined,
          unitHeight: undefined,
          waterCapability: undefined,
          pilotAbilities: undefined,
          optionalRules: undefined,
          environmentalConditions: undefined,
        },
      }),
    ).toBe(routeLegMemoKey(base));

    const envDefault = createEnvironmentalConditions();
    const variants: readonly IRouteLegRequest[] = [
      base,
      { ...base, startsMove: false },
      { ...base, movementContext: { isFirstStep: true } },
      { ...base, movementContext: { isFirstStep: false } },
      { ...base, movementContext: { declaredMovementType: MovementType.Run } },
      {
        ...base,
        capability: { ...richCap, movementTerrainProfile: undefined },
      },
      {
        ...base,
        capability: { ...richCap, pavementRoadBonusProfile: undefined },
      },
      { ...base, movementContext: { unitHeight: 0 } },
      { ...base, movementContext: { unitHeight: 1 } },
      { ...base, capability: { ...richCap, unitHeight: undefined } },
      {
        ...base,
        movementContext: { waterCapability: { fullyAmphibious: false } },
      },
      {
        ...base,
        movementContext: { waterCapability: { limitedAmphibious: true } },
      },
      {
        ...base,
        movementContext: { waterCapability: { flotationHull: true } },
      },
      {
        ...base,
        movementContext: { waterCapability: { frogmanSpecialist: true } },
      },
      { ...base, movementContext: { optionalRules: ['playtest2'] } },
      { ...base, movementContext: { pilotAbilities: ['tm_mountaineer'] } },
      { ...base, movementContext: { environmentalConditions: envDefault } },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, light: 'night' },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, precipitation: 'snow' },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, fog: 'heavy_fog' },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, blowingSand: true },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, wind: 'strong' },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, gravity: 1.5 },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: { ...envDefault, atmosphere: 'thin' },
        },
      },
      {
        ...base,
        movementContext: {
          environmentalConditions: {
            ...envDefault,
            temperature: 'extreme_heat',
          },
        },
      },
    ];
    const keys = new Set(variants.map(routeLegMemoKey));
    expect(keys.size).toBe(variants.length);
  });
});

describe('D4: BotPlayerMovementDecision.ts resolveBotMovementCostContext preserves overrides and omits undefined leaks', () => {
  it('ignores explicit undefined overrides without leaking own undefined keys and honors explicit false, 0, and empty overrides', () => {
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
    };
    const unit = { abilities: ['tm_mountaineer'] as readonly string[] };
    const nightEnv = createEnvironmentalConditions({ light: 'night' });

    const withUndefinedOverrides = resolveBotMovementCostContext(
      MovementType.Run,
      capability,
      unit,
      {
        declaredMovementType: undefined,
        isFirstStep: undefined,
        movementTerrainProfile: undefined,
        pavementRoadBonusProfile: undefined,
        environmentalConditions: undefined,
        optionalRules: undefined,
        pilotAbilities: undefined,
        unitHeight: undefined,
        waterCapability: undefined,
      },
    );

    expect(withUndefinedOverrides).toEqual({
      declaredMovementType: MovementType.Run,
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      pilotAbilities: ['tm_mountaineer'],
      unitHeight: 2,
      waterCapability: { fullyAmphibious: true },
    });
    expect(
      Object.prototype.hasOwnProperty.call(
        withUndefinedOverrides,
        'environmentalConditions',
      ),
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(
        withUndefinedOverrides,
        'isFirstStep',
      ),
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(
        withUndefinedOverrides,
        'optionalRules',
      ),
    ).toBe(false);

    const explicitOverrides: IMovementCostContext = {
      declaredMovementType: MovementType.Sprint,
      isFirstStep: false,
      unitHeight: 0,
      pilotAbilities: [],
      optionalRules: [],
      environmentalConditions: nightEnv,
      waterCapability: { fullyAmphibious: false },
    };
    const overridden = resolveBotMovementCostContext(
      MovementType.Run,
      capability,
      unit,
      explicitOverrides,
    );
    expect(overridden).toEqual({
      declaredMovementType: MovementType.Sprint,
      isFirstStep: false,
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      environmentalConditions: nightEnv,
      optionalRules: [],
      pilotAbilities: [],
      unitHeight: 0,
      waterCapability: { fullyAmphibious: false },
    });
  });

  it('preserves prior posture accounting and turn rules via resolveAIMovementPostureOptions and resolveAIMoveTurnOptions', () => {
    const bipedCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    const proneUnit = {
      isTripod: false,
      destroyedLocations: [],
      prone: true,
      hullDown: false,
      hasJustStood: false,
    };

    expect(
      resolveAIMovementPostureOptions(proneUnit, bipedCap, MovementType.Walk),
    ).toEqual({
      turnRules: {
        turnsAreFree: false,
        onlyFirstOfConsecutiveTurnsCosts: false,
      },
      standingCost: 2,
      startsAfterStanding: true,
    });
    expect(
      resolveAIMovementPostureOptions(proneUnit, bipedCap, MovementType.Jump),
    ).toEqual({
      turnRules: {
        turnsAreFree: false,
        onlyFirstOfConsecutiveTurnsCosts: false,
      },
      standingCost: 0,
      startsAfterStanding: false,
    });
    expect(
      resolveAIMoveTurnOptions(
        {
          unitId: 'u1',
          position: ORIGIN,
          facing: Facing.South,
          destroyed: false,
          heat: 0,
          weapons: [],
          ammo: {},
          gunnery: 4,
          movementType: MovementType.Stationary,
          hexesMoved: 0,
          ...proneUnit,
        },
        bipedCap,
        MovementType.Walk,
      ),
    ).toEqual({
      standingCost: 2,
      startsAfterStanding: true,
    });
  });
});

describe('Shared owner: resolveMovementCostContextForCapability contract', () => {
  it('merges capability defaults, fallback step context, and explicit meaningful overrides (incl false, 0, [], {}) while ignoring undefined', () => {
    const dayEnv = createEnvironmentalConditions({ light: 'daylight' });
    const nightEnv = createEnvironmentalConditions({ light: 'night' });
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'tracked',
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      unitHeight: 0,
      waterCapability: { fullyAmphibious: true },
    };
    const fallback = {
      environmentalConditions: dayEnv,
      isFirstStep: true,
      optionalRules: ['playtest2'],
      pilotAbilities: ['tm_mountaineer'],
    } as const;

    // 1. No caller overlay: preserves capability (including unitHeight: 0) and all fallback defaults.
    const fromDefaults = resolveMovementCostContextForCapability(
      MovementType.Walk,
      capability,
      undefined,
      fallback,
    );
    expect(fromDefaults).toEqual({
      declaredMovementType: MovementType.Walk,
      isFirstStep: true,
      firstHexMaxMP: 4,
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      environmentalConditions: dayEnv,
      optionalRules: ['playtest2'],
      pilotAbilities: ['tm_mountaineer'],
      unitHeight: 0,
      waterCapability: { fullyAmphibious: true },
    });

    // 2. All explicit undefined overrides are ignored.
    const withUndefined = resolveMovementCostContextForCapability(
      MovementType.Walk,
      capability,
      {
        declaredMovementType: undefined,
        isFirstStep: undefined,
        movementTerrainProfile: undefined,
        pavementRoadBonusProfile: undefined,
        environmentalConditions: undefined,
        optionalRules: undefined,
        pilotAbilities: undefined,
        unitHeight: undefined,
        waterCapability: undefined,
      },
      fallback,
    );
    expect(withUndefined).toEqual(fromDefaults);

    // 3. Explicit meaningful overrides (false, 0, [], {}, different values) win over capability and fallback.
    const overridden = resolveMovementCostContextForCapability(
      MovementType.Walk,
      { ...capability, unitHeight: 2 },
      {
        declaredMovementType: MovementType.Sprint,
        isFirstStep: false,
        movementTerrainProfile: 'infantry',
        pavementRoadBonusProfile: 'tacops_infantry',
        environmentalConditions: nightEnv,
        optionalRules: [],
        pilotAbilities: [],
        unitHeight: 0,
        waterCapability: { fullyAmphibious: false },
      },
      fallback,
    );
    expect(overridden).toEqual({
      declaredMovementType: MovementType.Sprint,
      isFirstStep: false,
      firstHexMaxMP: 4,
      movementTerrainProfile: 'infantry',
      pavementRoadBonusProfile: 'tacops_infantry',
      environmentalConditions: nightEnv,
      optionalRules: [],
      pilotAbilities: [],
      unitHeight: 0,
      waterCapability: { fullyAmphibious: false },
    });

    // 4. Idempotent across repeated resolution (BotPlayer -> MoveAI chain).
    expect(
      resolveMovementCostContextForCapability(
        MovementType.Walk,
        { ...capability, unitHeight: 2 },
        overridden,
      ),
    ).toEqual(overridden);
  });

  it('preserves environmental Jump budget and memo key separation in intentRouting.ts', () => {
    const clearGrid = createMinimalGrid(6);
    const jumpCap: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };
    const highGravEnv = createEnvironmentalConditions({ gravity: 2.0 });
    const dest3: IHexCoordinate = { q: 0, r: 3 };

    const normalReq = legRequest(clearGrid, {
      to: dest3,
      mode: MovementType.Jump,
      capability: jumpCap,
    });
    const highGravReq = legRequest(clearGrid, {
      to: dest3,
      mode: MovementType.Jump,
      capability: jumpCap,
      movementContext: { environmentalConditions: highGravEnv },
    });

    expect(routeLegMemoKey(normalReq)).not.toBe(routeLegMemoKey(highGravReq));
    const cache = new Map<string, ILocomotionLeg | null>();
    expect(routeLegMemoized(normalReq, cache)).toMatchObject({ mpCost: 3 });
    expect(routeLegMemoized(highGravReq, cache)).toBeNull();
  });
});
