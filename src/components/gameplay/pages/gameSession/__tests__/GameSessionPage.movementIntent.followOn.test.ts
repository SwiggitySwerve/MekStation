/**
 * Follow-on waypoint options. After the first waypoint the map offers each
 * still-affordable mode from the last waypoint, at the facing the unit
 * arrives there with, against that mode's remaining MP, so every offered
 * hex is one a click appends at the offered cost.
 *
 * Player repro (2026-12-16): a WVR-6R (Walk 5 / Run 8 / Jump 5) facing South
 * at (-1,-4) walks to (-1,-3) for 2 MP, then (-1,-2) costs 3 MP more. Before
 * the second click the map offered only Run 5 and Jump 2 at (-1,-2); the
 * click itself appended it with Walk affordable at 5. The envelope priced
 * the hex from the unit's start and then subtracted the composed ledger
 * again.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/MoveStep.java:3293,3382-3384` (jump MP)
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79` (turn MP)
 * - `megamek/src/megamek/common/pathfinder/MovePathFinder.java:55`
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { describe, expect, it, jest } from '@jest/globals';

import type { IBudgetProjectionContext } from '@/stores/useGameplayStore.movementIntent';
import type {
  IHexCoordinate,
  IHexGrid,
  ILocomotionLeg,
  IMovementCapability,
  IMovementIntentState,
  IMovementRangeHex,
  IUnitGameState,
} from '@/types/gameplay';

import { appendWaypointReducer } from '@/stores/useGameplayStore.movementIntent';
import { Facing, GameSide, MovementType, TerrainType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';

import {
  buildIntentEnvelopeHexes,
  resolveIntentHoverPreview,
  resolveWaypointClick,
  selectIntentBudgetOptions,
} from '../GameSessionPage.movementIntent';
import { composerHoverMovementInfo } from '../GameSessionPage.movementIntent.followOn';

/** WVR-6R: Walk 5 / Run 8 / Jump 5. */
const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

const START: IHexCoordinate = { q: -1, r: -4 };
const FIRST: IHexCoordinate = { q: -1, r: -3 };
const SECOND: IHexCoordinate = { q: -1, r: -2 };

const EMPTY: IMovementIntentState = { items: [], lockedMode: null };

function makeUnit(): IUnitGameState {
  return {
    id: 'wvr',
    side: GameSide.Player,
    position: START,
    facing: Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    prone: false,
    hullDown: false,
  } as unknown as IUnitGameState;
}

/** Light woods at the first waypoint (2 MP), heavy woods past it (3 MP). */
function woodsGrid(): IHexGrid {
  let grid = createHexGrid({ radius: 7 });
  grid = setHex(grid, FIRST, TerrainType.LightWoods);
  grid = setHex(grid, SECOND, TerrainType.HeavyWoods);
  grid = setHex(grid, { q: 0, r: -3 }, TerrainType.HeavyWoods);
  grid = setHex(grid, { q: -2, r: -2 }, TerrainType.LightWoods);
  return grid;
}

function budgetContext(unit: IUnitGameState): IBudgetProjectionContext {
  return {
    capability: wolverine,
    currentHeat: unit.heat,
    movementHeatProfile: 'mek',
    unit,
    unitId: unit.id,
  };
}

interface IComposerFrame {
  readonly intent: IMovementIntentState;
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly routeCache: Map<string, ILocomotionLeg | null>;
}

function frame(intent: IMovementIntentState): IComposerFrame {
  return { intent, unit: makeUnit(), grid: woodsGrid(), routeCache: new Map() };
}

function routeParams(f: IComposerFrame) {
  const affordableBudgets = selectIntentBudgetOptions({
    intent: f.intent,
    unit: f.unit,
    capability: wolverine,
    grid: f.grid,
    budgetContext: budgetContext(f.unit),
    environmentalConditions: undefined,
    optionalRules: [],
  }).filter((budget) => budget.affordable);
  return {
    intent: f.intent,
    unit: f.unit,
    unitId: f.unit.id,
    capability: wolverine,
    grid: f.grid,
    budgetContext: budgetContext(f.unit),
    routeCache: f.routeCache,
    environmentalConditions: undefined,
    optionalRules: [] as readonly string[],
    affordableBudgets,
  };
}

function click(f: IComposerFrame, hex: IHexCoordinate): IComposerFrame {
  const result = resolveWaypointClick({ ...routeParams(f), clickedHex: hex });
  if (result.kind !== 'append') {
    throw new Error(`expected an appended leg, got ${result.kind}`);
  }
  return {
    ...f,
    intent: appendWaypointReducer(f.intent, result.leg, result.finalFacing),
  };
}

function envelope(f: IComposerFrame): readonly IMovementRangeHex[] {
  return buildIntentEnvelopeHexes(routeParams(f));
}

function optionsAt(
  hexes: readonly IMovementRangeHex[],
  target: IHexCoordinate,
): ReadonlyMap<MovementType, number> {
  const cell = hexes.find(
    (entry) => coordToKey(entry.hex) === coordToKey(target),
  );
  const options = new Map<MovementType, number>();
  for (const option of cell ? (cell.movementModeOptions ?? [cell]) : []) {
    if (option.reachable) options.set(option.movementType, option.mpCost);
  }
  return options;
}

describe('follow-on waypoint options after the first waypoint', () => {
  it('offers Walk 5, Run 5 and Jump 2 at the heavy woods past the first waypoint', () => {
    const afterFirst = click(frame(EMPTY), FIRST);
    expect(afterFirst.intent.items).toHaveLength(1);

    const offered = optionsAt(envelope(afterFirst), SECOND);
    expect(offered.get(MovementType.Walk)).toBe(5);
    expect(offered.get(MovementType.Run)).toBe(5);
    expect(offered.get(MovementType.Jump)).toBe(2);

    expect(
      resolveIntentHoverPreview({
        ...routeParams(afterFirst),
        hoveredHex: SECOND,
      }),
    ).toMatchObject({ unreachable: false, cumulativeMpCost: 5 });
  });

  it.each<[string, IHexCoordinate[]]>([
    ['the woods ahead', [FIRST]],
    ['a turn to the northeast', [{ q: 0, r: -4 }]],
    ['two legs', [FIRST, SECOND]],
  ])(
    'after %s, offers exactly the hexes a click appends, at the hover cost of the mode the click routes',
    (_label, waypoints) => {
      const afterFirst = waypoints.reduce<IComposerFrame>(
        (current, waypoint) => click(current, waypoint),
        frame(EMPTY),
      );
      const lastWaypoint = waypoints[waypoints.length - 1];
      const hexes = envelope(afterFirst);
      const offeredKeys = new Set(hexes.map((cell) => coordToKey(cell.hex)));
      const params = routeParams(afterFirst);
      const modeOrder = params.affordableBudgets.map((budget) => budget.mode);

      let checked = 0;
      for (const gridHex of Array.from(afterFirst.grid.hexes.values())) {
        const hex = gridHex.coord;
        if (coordToKey(hex) === coordToKey(lastWaypoint)) continue;
        const hover = resolveIntentHoverPreview({ ...params, hoveredHex: hex });
        const reachable = hover !== null && !hover.unreachable;
        expect([coordToKey(hex), offeredKeys.has(coordToKey(hex))]).toEqual([
          coordToKey(hex),
          reachable,
        ]);
        if (!reachable || !hover) continue;
        const offered = optionsAt(hexes, hex);
        const routedMode = modeOrder.find((mode) => offered.has(mode));
        expect(routedMode).toBeDefined();
        expect([coordToKey(hex), offered.get(routedMode!)]).toEqual([
          coordToKey(hex),
          hover.cumulativeMpCost,
        ]);
        checked++;
      }
      expect(checked).toBeGreaterThan(5);
    },
  );

  it('prices a turning detour from the arrival facing and keeps Walk within its remaining MP', () => {
    const afterFirst = click(frame(EMPTY), FIRST);
    const hexes = envelope(afterFirst);
    // Behind-right of the first waypoint: one entry plus two hexsides turned
    // from South (2 + 1 + 2 = 5 Walk).
    expect(optionsAt(hexes, { q: 0, r: -4 }).get(MovementType.Walk)).toBe(5);
    for (const cell of hexes) {
      const walk = optionsAt([cell], cell.hex).get(MovementType.Walk);
      if (walk !== undefined) expect(walk).toBeLessThanOrEqual(5);
    }
    // The waypoint itself is the pop target, never a new waypoint.
    expect(optionsAt(hexes, FIRST).size).toBe(0);
  });

  it('never offers Run into water from a waypoint, where it is no longer the first step', () => {
    // MegaMek 48fcb2f64 MoveStep.evaluateFirstStep: only the move's first
    // step may run into water. Ahead of the first waypoint lies water.
    const ahead: IHexCoordinate = { q: -1, r: -2 };
    const start = frame(EMPTY);
    const afterFirst = click(
      { ...start, grid: setHex(start.grid, ahead, TerrainType.Water) },
      FIRST,
    );
    const offered = optionsAt(envelope(afterFirst), ahead);
    expect(offered.has(MovementType.Run)).toBe(false);
    expect(offered.has(MovementType.Walk)).toBe(true);
    expect(
      resolveWaypointClick({
        ...routeParams({
          ...afterFirst,
          intent: { ...afterFirst.intent, lockedMode: MovementType.Run },
        }),
        clickedHex: ahead,
      }).kind,
    ).toBe('ignore');
  });

  it('keeps the first-step envelope unchanged', () => {
    const offered = optionsAt(envelope(frame(EMPTY)), SECOND);
    expect(offered.get(MovementType.Walk)).toBe(5);
    expect(offered.get(MovementType.Run)).toBe(5);
    expect(offered.get(MovementType.Jump)).toBe(2);
  });
});

describe('composer hover info', () => {
  const reachableCell: IMovementRangeHex = {
    hex: SECOND,
    mpCost: 5,
    path: [FIRST, SECOND],
    heatGenerated: 1,
    movementMode: 'walk',
    reachable: true,
    movementType: MovementType.Walk,
  } as IMovementRangeHex;
  const legacyReachable = { ...reachableCell, mpCost: 2 };
  const legacyOccupied = {
    ...reachableCell,
    reachable: false,
    movementInvalidReason: 'DestinationOccupied',
    blockedReason: 'Destination hex is occupied',
  } as IMovementRangeHex;
  const legacyOverBudget = {
    ...reachableCell,
    reachable: false,
    movementInvalidReason: 'InsufficientMP',
    blockedReason: 'Path costs 7 MP, but only 5 MP is available',
  } as IMovementRangeHex;

  it('never shows the start-based reach once a waypoint is placed', () => {
    const legacy = jest.fn(() => legacyReachable);
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: true,
        envelopeCell: undefined,
        hasWaypoint: true,
        resolveLegacyInfo: legacy,
      }),
    ).toBeUndefined();
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: false,
        envelopeCell: undefined,
        hasWaypoint: true,
        resolveLegacyInfo: () => legacyOverBudget,
      }),
    ).toBeUndefined();
    expect(legacy).not.toHaveBeenCalled();
  });

  it('keeps destination reasons that hold from any anchor', () => {
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: false,
        envelopeCell: undefined,
        hasWaypoint: true,
        resolveLegacyInfo: () => legacyOccupied,
      }),
    ).toBe(legacyOccupied);
  });

  it('never shows a reachable legacy cell for a hex the composer cannot reach', () => {
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: false,
        envelopeCell: undefined,
        hasWaypoint: false,
        resolveLegacyInfo: () => legacyReachable,
      }),
    ).toBeUndefined();
  });

  it('keeps the zero-draft envelope cell and legacy fallback', () => {
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: true,
        envelopeCell: reachableCell,
        hasWaypoint: true,
        resolveLegacyInfo: () => legacyReachable,
      }),
    ).toBe(reachableCell);
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: true,
        envelopeCell: undefined,
        hasWaypoint: false,
        resolveLegacyInfo: () => legacyReachable,
      }),
    ).toBe(legacyReachable);
    expect(
      composerHoverMovementInfo({
        hoveredHex: SECOND,
        hoverReachable: false,
        envelopeCell: undefined,
        hasWaypoint: false,
        resolveLegacyInfo: () => legacyOverBudget,
      }),
    ).toBe(legacyOverBudget);
    expect(
      composerHoverMovementInfo({
        hoveredHex: null,
        hoverReachable: false,
        envelopeCell: undefined,
        hasWaypoint: false,
        resolveLegacyInfo: () => legacyReachable,
      }),
    ).toBeUndefined();
  });
});
