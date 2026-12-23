/**
 * Unit tests for the waypoint routing engine (change
 * `tactical-movement-intent-composer`, tasks 2.1–2.3).
 *
 * These prove the D2/D3 engine surface the composer's map interaction sits on:
 *  - 2.1/2.2: cheapest-path leg routing + per-leg / pivot cost, the single-click
 *    fast default, a forced wooded-route waypoint costing MORE than the direct
 *    route, and pop-last restoring the prior state exactly.
 *  - 2.3: Live Intersection — reach shrinks after a posture add (Walk 4/Run 6 →
 *    2/4), and an unaffordable waypoint is unplaceable by construction.
 *
 * Grids + units come from the shared reachable test-helpers so terrain and
 * capability construction matches the rest of the movement suite. All MP values
 * asserted originate from `movement-system` code paths (no UI-local math).
 *
 * Geometry note: the unit starts facing North (`AXIAL_DIRECTION_DELTAS[0]` =
 * {q:0,r:-1}). A leg travelling straight North (toward decreasing `r`) incurs no
 * turning MP, so its cost is pure terrain — used for the clean cost assertions.
 * Legs that change travel direction accrue facing-change MP at the pivot.
 *
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-movement-intent/spec.md
 * @spec openspec/changes/tactical-movement-intent-composer/specs/tactical-map-interface/spec.md
 */

import type { IGroundTurnRules } from '@/utils/gameplay/movement/groundTurnRules';

import { resolveWaypointClick } from '@/components/gameplay/pages/gameSession/GameSessionPage.movementIntent';
import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  popWaypointReducer,
  selectLedgerTotalMp,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  MovementType,
  TerrainType,
  type IHexGrid,
  type ILocomotionLeg,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  makeUnitAtOrigin,
  setHex,
  setOccupant,
  terrainStringFromFeatures,
} from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';
import { calculatePathMovementCost } from '@/utils/gameplay/movement/calculations';
import { validateCommittedMovement } from '@/utils/gameplay/movement/commitValidation';
import { facingForPathEnd } from '@/utils/gameplay/movement/eventPath';
import {
  isPlaceableWaypoint,
  placeableWaypointHexes,
  reachableEnvelopesByMode,
  remainingMpForMode,
  routeLeg,
  routeLegMemoized,
  routeLegMemoKey,
  type IRouteLegRequest,
} from '@/utils/gameplay/movement/intentRouting';
import { findPath } from '@/utils/gameplay/movement/pathfinding';
import { deriveMovementRangeHexForDestination } from '@/utils/gameplay/movement/reachable';

// Walk 4 / Run 6 / no jump — the spec's Live Intersection scenario budget.
const WALK4_RUN6: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 0 };

function clearGrid(radius = 8): IHexGrid {
  return createHexGrid({ radius });
}

/** A destination `n` hexes straight North of the origin (zero turning MP). */
function northHex(n: number): { q: number; r: number } {
  return { q: 0, r: -n };
}

function baseLegRequest(
  grid: IHexGrid,
  overrides: Partial<IRouteLegRequest> = {},
): IRouteLegRequest {
  return {
    unitId: 'u1',
    grid,
    from: { hex: { q: 0, r: 0 }, facing: Facing.North },
    to: northHex(3),
    mode: MovementType.Run,
    capability: WALK4_RUN6,
    currentHeat: 0,
    consumedMp: 0,
    startsMove: true,
    ...overrides,
  };
}

describe('routeLeg — single-click fast default (task 2.2)', () => {
  it('routes the cheapest direct leg from the unit to a reachable hex', () => {
    const grid = clearGrid();
    const leg = routeLeg(baseLegRequest(grid, { to: northHex(3) }));

    expect(leg).not.toBeNull();
    // Path excludes the shared `from` anchor and includes the destination.
    expect(leg!.path[leg!.path.length - 1]).toEqual(northHex(3));
    expect(
      leg!.path.some((h) => coordToKey(h) === coordToKey({ q: 0, r: 0 })),
    ).toBe(false);
    // 3 clear hexes entered at 1 MP each, straight North → no facing change.
    expect(leg!.mpCost).toBe(3);
    expect(leg!.to.facingChange).toBe(0);
  });

  it('returns null when the anchor and destination are the same hex', () => {
    const grid = clearGrid();
    expect(routeLeg(baseLegRequest(grid, { to: { q: 0, r: 0 } }))).toBeNull();
  });

  it('caps the route at remaining MP — an over-budget destination is null', () => {
    const grid = clearGrid();
    // Consume 5 of a Run-6 budget: only 1 MP remains, a 3-hex move cannot fit.
    const leg = routeLeg(
      baseLegRequest(grid, { to: northHex(3), consumedMp: 5 }),
    );
    expect(leg).toBeNull();
  });
});

describe('routeLeg — forced wooded route costs more (task 2.2 spec scenario)', () => {
  it('a heavy-woods waypoint leg costs more than the direct clear route', () => {
    // Direct clear route unit → north(3) is 3 MP. Force a detour: make the
    // second hex north (0,-2) heavy woods (walk +2 → 3 MP to enter), then route
    // via it as an intermediate waypoint at north(2).
    let grid = clearGrid();
    grid = setHex(grid, northHex(2), TerrainType.HeavyWoods);

    const directLeg = routeLeg(
      baseLegRequest(clearGrid(), { to: northHex(3) }),
    );
    // First leg: unit → forest waypoint north(2). Hex north(1) is clear (1 MP),
    // hex north(2) is heavy woods (3 MP) → 4 MP for the leg, all straight North.
    const forestLeg = routeLeg(baseLegRequest(grid, { to: northHex(2) }));

    expect(directLeg!.mpCost).toBe(3);
    expect(forestLeg).not.toBeNull();
    expect(forestLeg!.mpCost).toBe(4); // 1 clear + 3 heavy woods

    // Second leg: forest waypoint north(2) → destination north(3), 1 clear MP.
    const secondLeg = routeLeg(
      baseLegRequest(grid, {
        from: { hex: northHex(2), facing: Facing.North },
        to: northHex(3),
        consumedMp: forestLeg!.mpCost,
      }),
    );
    const woodedTotal = forestLeg!.mpCost + (secondLeg?.mpCost ?? 0);
    // The wooded route (4 + 1 = 5) is strictly costlier than the direct 3 MP —
    // the ledger reflects the deliberate waypoint, not the cheapest path.
    expect(woodedTotal).toBe(5);
    expect(woodedTotal).toBeGreaterThan(directLeg!.mpCost);
  });
});

describe('routeLeg — pop-last restores prior state exactly (task 2.2 spec scenario)', () => {
  it('composing two routed legs then popping the last restores the one-leg state', () => {
    const grid = clearGrid();

    // Leg 1: unit → north(2), 2 clear MP straight North.
    const leg1 = routeLeg(
      baseLegRequest(grid, {
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: northHex(2),
      }),
    );
    // Leg 2: north(2) → north(4), 2 more clear MP straight North.
    const leg2 = routeLeg(
      baseLegRequest(grid, {
        from: { hex: northHex(2), facing: Facing.North },
        to: northHex(4),
        consumedMp: leg1!.mpCost,
      }),
    );
    expect(leg1).not.toBeNull();
    expect(leg2).not.toBeNull();

    // Compose leg1, snapshot the one-leg state, then compose leg2.
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      leg1!,
      Facing.North,
    );
    const oneLegTotal = selectLedgerTotalMp(oneLeg);
    const twoLegs = appendWaypointReducer(oneLeg, leg2!, Facing.North);
    expect(selectLedgerTotalMp(twoLegs)).toBe(oneLegTotal + leg2!.mpCost);

    // Popping the last leg restores the one-leg composition byte-for-byte.
    const popped = popWaypointReducer(twoLegs, Facing.North);
    expect(popped).toEqual(oneLeg);
    expect(selectLedgerTotalMp(popped)).toBe(oneLegTotal);
  });
});

describe('routeLeg — pivot facing cost (task 2.2)', () => {
  it('charges facing-change MP when the leg turns away from the start facing', () => {
    // Unit faces North but travels Southeast (toward {q:1,r:0}). Reaching the
    // Southeast axial line requires a 2-hexside turn → 2 turning MP on top of
    // the terrain MP, and the pivot is recorded.
    const grid = clearGrid();
    const turned = routeLeg(
      baseLegRequest(grid, {
        from: { hex: { q: 0, r: 0 }, facing: Facing.North },
        to: { q: 2, r: 0 },
      }),
    );
    expect(turned).not.toBeNull();
    expect(turned!.to.facingChange).toBeGreaterThan(0);
    // Terrain (2 hexes) + turning (2) = 4 MP, strictly above the path length.
    expect(turned!.mpCost).toBeGreaterThan(turned!.path.length);
  });
});

describe('routeLeg — agrees with the projected envelope', () => {
  it('routes a Run whose first step enters water, as the envelope marks it reachable', () => {
    // A running unit may enter water on its first step (terrainRules
    // blocksWaterMovement). The envelope prices that path; a click on the hex
    // beyond the water must route the same leg at the same MP.
    const grid = setHex(clearGrid(), northHex(1), TerrainType.Water);
    const envelope = reachableEnvelopesByMode({
      unit: makeUnitAtOrigin(),
      grid,
      capability: WALK4_RUN6,
      consumedMp: 0,
      affordableBudgets: [{ mode: MovementType.Run, budgetMp: 6 }],
    }).get(MovementType.Run)!;
    const projected = envelope.find(
      (h) => coordToKey(h.hex) === coordToKey(northHex(2)),
    );
    expect(projected?.path).toEqual([{ q: 0, r: 0 }, northHex(1), northHex(2)]);

    const leg = routeLeg(baseLegRequest(grid, { to: northHex(2) }));
    expect(leg?.path).toEqual([northHex(1), northHex(2)]);
    expect(leg?.mpCost).toBe(projected?.mpCost);
    expect(
      validateCommittedMovement({
        grid,
        unit: makeUnitAtOrigin(),
        to: northHex(2),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability: WALK4_RUN6,
        path: [{ q: 0, r: 0 }, ...(leg?.path ?? [])],
      }).valid,
    ).toBe(true);
  });

  it('the first click of a move routes a Run whose first step enters water', () => {
    // Walk 2 cannot pay for the water hex, so only a Run reaches north(2), and
    // only because the composer marks its first leg as the move's first step.
    const grid = setHex(clearGrid(), northHex(1), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 2, runMP: 5, jumpMP: 0 };

    const click = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit,
      unitId: unit.id,
      capability,
      grid,
      budgetContext: { capability, currentHeat: 0 },
      clickedHex: northHex(2),
      routeCache: new Map<string, ILocomotionLeg | null>(),
    });

    expect(click).toMatchObject({
      kind: 'append',
      leg: { path: [northHex(1), northHex(2)] },
    });
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: northHex(2),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability,
        path: [{ q: 0, r: 0 }, northHex(1), northHex(2)],
      }).valid,
    ).toBe(true);
  });
});

// MegaMek's first step is the first step of the whole move
// (`MoveStep.evaluateFirstStep`, `prev == null`), and the run-into-water ban
// skips only that step. A later leg's first hex is never the move's first step.
describe('routeLeg — a later leg does not start the move', () => {
  it('ignores a second click whose route runs into water, as Lock In refuses that path', () => {
    const grid = setHex(clearGrid(), northHex(2), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const budgetContext = { capability: WALK4_RUN6, currentHeat: 0 };
    const routeCache = new Map<string, ILocomotionLeg | null>();

    const first = resolveWaypointClick({
      intent: INITIAL_MOVEMENT_INTENT_STATE,
      unit,
      unitId: unit.id,
      capability: WALK4_RUN6,
      grid,
      budgetContext,
      clickedHex: northHex(1),
      routeCache,
    });
    if (first.kind !== 'append') throw new Error('click 1 did not append');
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      first.leg,
      first.finalFacing,
    );

    const second = resolveWaypointClick({
      intent: oneLeg,
      unit,
      unitId: unit.id,
      capability: WALK4_RUN6,
      grid,
      budgetContext,
      clickedHex: northHex(4),
      routeCache,
    });

    expect(second).toEqual({ kind: 'ignore' });
    // The straight path a later leg would take through the water is refused.
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: northHex(4),
        facing: Facing.North,
        movementType: MovementType.Run,
        capability: WALK4_RUN6,
        path: [0, 1, 2, 3, 4].map(northHex),
      }).valid,
    ).toBe(false);
  });

  it('routes a later Run leg around water, and Lock In accepts the composed path', () => {
    const grid = setHex(clearGrid(), northHex(2), TerrainType.Water);
    const unit = makeUnitAtOrigin();
    const capability: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const firstLeg = routeLeg(
      baseLegRequest(grid, { to: northHex(1), capability }),
    );
    const laterLeg = routeLeg(
      baseLegRequest(grid, {
        from: { hex: northHex(1), facing: Facing.North },
        to: northHex(3),
        capability,
        consumedMp: firstLeg!.mpCost,
        startsMove: false,
      }),
    );

    expect(laterLeg).not.toBeNull();
    expect(laterLeg!.path.map(coordToKey)).not.toContain(
      coordToKey(northHex(2)),
    );
    const intent = appendWaypointReducer(
      appendWaypointReducer(
        INITIAL_MOVEMENT_INTENT_STATE,
        firstLeg!,
        Facing.North,
      ),
      laterLeg!,
      facingForPathEnd([northHex(1), ...laterLeg!.path], Facing.North),
    );
    const declaration = intentToMovementDeclaration(
      intent,
      MovementType.Run,
      unit.position,
      unit.facing,
    );
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: declaration!.destination,
        facing: declaration!.facing,
        movementType: declaration!.movementType,
        capability,
        path: declaration!.path,
      }),
    ).toMatchObject({ valid: true });
  });

  it('does not route a Run into water after the first step within one leg', () => {
    // Straight north costs 1 + 2 (water) + 1 = 4, which fits the 4 MP left; any
    // dry route is longer. Only a router that prices the water step as a first
    // step would accept it.
    const grid = setHex(clearGrid(), northHex(2), TerrainType.Water);
    expect(
      routeLeg(baseLegRequest(grid, { to: northHex(3), consumedMp: 2 })),
    ).toBeNull();
  });
});

describe('shared pricer and findPath — startsMove', () => {
  const grid = setHex(clearGrid(), northHex(1), TerrainType.Water);
  const intoWater = [{ q: 0, r: 0 }, northHex(1), northHex(2)];

  it('prices a Run into water as the first step only when the path starts the move', () => {
    expect(calculatePathMovementCost(grid, intoWater, 'run')).toBe(3);
    expect(
      calculatePathMovementCost(
        grid,
        intoWater,
        'run',
        {},
        { startsMove: false },
      ),
    ).toBe(Infinity);
    expect(
      calculatePathMovementCost(grid, [{ q: 0, r: 1 }, ...intoWater], 'run'),
    ).toBe(Infinity);
  });

  it('routes a Run around water when the path does not start the move', () => {
    const request = {
      grid,
      start: { q: 0, r: 0 },
      end: northHex(2),
      movementType: 'run' as const,
    };
    expect(findPath(request)).toEqual(intoWater);
    const later = findPath({ ...request, startsMove: false });
    expect(later).not.toBeNull();
    expect(later!.map(coordToKey)).not.toContain(coordToKey(northHex(1)));
  });
});

describe('routeLegMemoized (task 2.1)', () => {
  it('reuses the cached route for the same memo key', () => {
    const grid = clearGrid();
    const cache = new Map<string, ILocomotionLeg | null>();
    const req = baseLegRequest(grid, { to: northHex(3) });

    const first = routeLegMemoized(req, cache);
    expect(cache.size).toBe(1);
    const second = routeLegMemoized(req, cache);
    // Same object reference — the second call did not re-run A*.
    expect(second).toBe(first);
  });

  it('invalidates the memo when remaining MP changes (consumedMp bump)', () => {
    const grid = clearGrid();
    const key0 = routeLegMemoKey(baseLegRequest(grid, { consumedMp: 0 }));
    const key1 = routeLegMemoKey(baseLegRequest(grid, { consumedMp: 2 }));
    expect(key0).not.toBe(key1);
  });

  it('folds terrain revision into the memo key', () => {
    const grid = clearGrid();
    const a = routeLegMemoKey(baseLegRequest(grid, { terrainRevision: 1 }));
    const b = routeLegMemoKey(baseLegRequest(grid, { terrainRevision: 2 }));
    expect(a).not.toBe(b);
  });

  it('does not serve a first-leg route for a leg that continues the move', () => {
    const grid = setHex(clearGrid(), northHex(1), TerrainType.Water);
    const cache = new Map<string, ILocomotionLeg | null>();
    const firstLeg = routeLegMemoized(
      baseLegRequest(grid, { to: northHex(2) }),
      cache,
    );
    const laterLeg = routeLegMemoized(
      baseLegRequest(grid, { to: northHex(2), startsMove: false }),
      cache,
    );
    expect(firstLeg?.path).toEqual([northHex(1), northHex(2)]);
    expect(laterLeg?.path.map(coordToKey) ?? []).not.toContain(
      coordToKey(northHex(1)),
    );
  });
});

describe('remainingMpForMode (task 2.3)', () => {
  it('subtracts consumed MP from the damage/heat-adjusted budget', () => {
    // Run-6 budget minus a 2 MP posture leaves 4.
    expect(remainingMpForMode(WALK4_RUN6, MovementType.Run, 0, 2)).toBe(4);
    // Walk-4 budget minus a 2 MP posture leaves 2.
    expect(remainingMpForMode(WALK4_RUN6, MovementType.Walk, 0, 2)).toBe(2);
  });

  it('floors remaining MP at zero', () => {
    expect(remainingMpForMode(WALK4_RUN6, MovementType.Walk, 0, 10)).toBe(0);
  });
});

describe('Live Intersection — reach shrinks after posture add (task 2.3 spec scenario)', () => {
  function affordable(): {
    unit: IUnitGameState;
    grid: IHexGrid;
    capability: IMovementCapability;
  } {
    return {
      unit: makeUnitAtOrigin(),
      grid: clearGrid(),
      capability: WALK4_RUN6,
    };
  }

  it('Walk 4 / Run 6 envelope shrinks to Walk 2 / Run 4 after a 2 MP posture', () => {
    const { unit, grid, capability } = affordable();
    const budgets = [
      { mode: MovementType.Walk, budgetMp: 4 },
      { mode: MovementType.Run, budgetMp: 6 },
    ];

    // Empty composition: full 4 / 6 reach.
    const full = reachableEnvelopesByMode({
      unit,
      grid,
      capability,
      consumedMp: 0,
      affordableBudgets: budgets,
    });
    const fullWalkMax = Math.max(
      ...full.get(MovementType.Walk)!.map((h) => h.mpCost),
    );
    const fullRunMax = Math.max(
      ...full.get(MovementType.Run)!.map((h) => h.mpCost),
    );
    expect(fullWalkMax).toBe(4);
    expect(fullRunMax).toBe(6);

    // After a 2 MP posture: reach is at most Walk 2 / Run 4.
    const shrunken = reachableEnvelopesByMode({
      unit,
      grid,
      capability,
      consumedMp: 2,
      affordableBudgets: budgets,
    });
    const walkHexes = shrunken.get(MovementType.Walk)!;
    const runHexes = shrunken.get(MovementType.Run)!;
    expect(Math.max(...walkHexes.map((h) => h.mpCost))).toBeLessThanOrEqual(2);
    expect(Math.max(...runHexes.map((h) => h.mpCost))).toBeLessThanOrEqual(4);
    // The reach genuinely shrank — hexes at 3 MP walk / 5 MP run are gone.
    expect(walkHexes.some((h) => h.mpCost > 2)).toBe(false);
    expect(runHexes.some((h) => h.mpCost > 4)).toBe(false);
  });

  it('renders no envelope for a budget the composition fully exhausts', () => {
    const { unit, grid, capability } = affordable();
    // Consume the entire Walk-4 budget; Run-6 still has 2 MP left.
    const byMode = reachableEnvelopesByMode({
      unit,
      grid,
      capability,
      consumedMp: 4,
      affordableBudgets: [
        { mode: MovementType.Walk, budgetMp: 4 },
        { mode: MovementType.Run, budgetMp: 6 },
      ],
    });
    expect(byMode.get(MovementType.Walk)).toEqual([]);
    expect(byMode.get(MovementType.Run)!.length).toBeGreaterThan(0);
  });
});

describe('Live Intersection — unaffordable waypoint is unplaceable by construction (task 2.3)', () => {
  it('a hex beyond every remaining budget is absent from the placeable set', () => {
    const unit = makeUnitAtOrigin();
    const grid = clearGrid();
    const budgets = [
      { mode: MovementType.Walk, budgetMp: 4 },
      { mode: MovementType.Run, budgetMp: 6 },
    ];

    // With a full budget, a hex 4 hexes straight North (4 MP, no turn) is
    // placeable under Run (6) and Walk (4).
    const wide = placeableWaypointHexes({
      unit,
      grid,
      capability: WALK4_RUN6,
      consumedMp: 0,
      affordableBudgets: budgets,
    });
    expect(wide.has(coordToKey(northHex(4)))).toBe(true);

    // After consuming 3 MP, remaining Run reach is 3 — the 4-away hex is now
    // unplaceable, so appending it is impossible by construction.
    const context = {
      unit,
      grid,
      capability: WALK4_RUN6,
      consumedMp: 3,
      affordableBudgets: budgets,
    };
    const narrow = placeableWaypointHexes(context);
    expect(narrow.has(coordToKey(northHex(4)))).toBe(false);
    expect(isPlaceableWaypoint(context, northHex(4))).toBe(false);
    // A hex within the remaining 3 MP is still placeable.
    expect(isPlaceableWaypoint(context, northHex(3))).toBe(true);
  });
});

describe('routeLeg — turn-aware ground search, jump pricing, context & memoization', () => {
  const ORIGIN = { q: 0, r: 0 };
  const S = (n: number) => ({ q: 0, r: n });
  const SE = (n: number) => ({ q: n, r: 0 });
  const LIGHT_WOODS = terrainStringFromFeatures([
    { type: TerrainType.LightWoods, level: 1 },
  ]);
  const ROUGH = terrainStringFromFeatures([
    { type: TerrainType.Rough, level: 1 },
  ]);
  const WATER_1 = terrainStringFromFeatures([
    { type: TerrainType.Water, level: 1 },
  ]);
  const TRIPOD_TURN_RULES: IGroundTurnRules = {
    turnsAreFree: false,
    onlyFirstOfConsecutiveTurnsCosts: true,
  };

  function twoCorridorGrid(): IHexGrid {
    let grid = clearGrid(4);
    for (const hex of grid.hexes.values()) {
      grid = setHex(grid, hex.coord, '', 5);
    }
    grid = setHex(grid, ORIGIN, '', 0);
    grid = setHex(grid, S(2), '', 0);
    // Straight South hill: 2 + 2 = 4 entry MP.
    grid = setHex(grid, S(1), '', 1);
    // Flat clear arc: 1 + 1 + 1 = 3 entry MP.
    grid = setHex(grid, SE(1), '', 0);
    grid = setHex(grid, { q: 1, r: 1 }, '', 0);
    return grid;
  }

  it('picks the 6 MP straight hill+woods route instead of returning null from an 8 MP flanking detour', () => {
    let grid = clearGrid(6);
    grid = setHex(grid, northHex(1), LIGHT_WOODS, 1);
    grid = setHex(grid, northHex(2), ROUGH, 2);
    const capability: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };
    const unit = makeUnitAtOrigin();

    const leg = routeLeg(
      baseLegRequest(grid, {
        to: northHex(2),
        mode: MovementType.Walk,
        capability,
      }),
    );
    const projected = deriveMovementRangeHexForDestination(
      unit,
      MovementType.Walk,
      grid,
      capability,
      northHex(2),
    );

    expect(leg).toMatchObject({
      path: [northHex(1), northHex(2)],
      mpCost: 6,
      to: { hex: northHex(2), facingChange: 0 },
    });
    expect(leg?.mpCost).toBe(projected?.mpCost);
    expect(
      validateCommittedMovement({
        grid,
        unit,
        to: northHex(2),
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability,
        path: [ORIGIN, ...(leg?.path ?? [])],
      }),
    ).toMatchObject({ valid: true, mpCost: 6 });
  });

  it('picks the 5 MP intact tripod hill corridor at Walk 5 and Walk 6 instead of the 6 MP clear arc', () => {
    const grid = twoCorridorGrid();
    const walk5: IMovementCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };
    const walk6: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };

    const legAtWalk5 = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Walk,
        capability: walk5,
        turnRules: TRIPOD_TURN_RULES,
      }),
    );
    expect(legAtWalk5).toMatchObject({
      path: [S(1), S(2)],
      mpCost: 5,
    });

    const legAtWalk6 = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Walk,
        capability: walk6,
        turnRules: TRIPOD_TURN_RULES,
      }),
    );
    expect(legAtWalk6).toMatchObject({
      path: [S(1), S(2)],
      mpCost: 5,
    });

    // Control: biped (no tripod discount) pays 7 MP for either corridor -> null at Walk 6.
    expect(
      routeLeg(
        baseLegRequest(grid, {
          to: S(2),
          mode: MovementType.Walk,
          capability: walk6,
        }),
      ),
    ).toBeNull();

    // Deterministic tie-break: at Walk 7, biped ROUTE_E (3 entry + 4 turns = 7) ties ROUTE_S (4 + 3 = 7);
    // routeLeg preserves the entry-only A* tie-break, matching deriveMovementRangeHexForDestination.
    const walk7: IMovementCapability = { walkMP: 7, runMP: 11, jumpMP: 0 };
    const tiedLeg = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Walk,
        capability: walk7,
      }),
    );
    const tiedProjection = deriveMovementRangeHexForDestination(
      makeUnitAtOrigin(),
      MovementType.Walk,
      grid,
      walk7,
      S(2),
    );
    expect(tiedLeg?.mpCost).toBe(7);
    expect([ORIGIN, ...(tiedLeg?.path ?? [])]).toEqual(tiedProjection?.path);
  });

  it('picks the 4 MP straight hill corridor after standing (startsAfterStanding) only on startsMove', () => {
    const grid = twoCorridorGrid();
    const walk6: IMovementCapability = { walkMP: 6, runMP: 9, jumpMP: 0 };

    // Remaining 4 MP after 2 MP stand-up: ROUTE_S = 4 entry + 0 free turn = 4 MP;
    // ROUTE_E = 3 entry + 2 post-step-1 turns = 5 MP > 4.
    const firstLeg = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Walk,
        capability: walk6,
        consumedMp: 2,
        startsMove: true,
        startsAfterStanding: true,
      }),
    );
    expect(firstLeg).toMatchObject({
      path: [S(1), S(2)],
      mpCost: 4,
    });

    // Later leg (`startsMove: false`) never receives free standing turns (MoveStep.java:575).
    const laterLeg = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Walk,
        capability: walk6,
        consumedMp: 2,
        startsMove: false,
        startsAfterStanding: true,
      }),
    );
    expect(laterLeg).toBeNull();
  });

  it('prices Jump legs at distance MP with 0 ground turn cost (TurnStep.java:77, MoveStep.java:3382) and enforces jump legality', () => {
    let grid = clearGrid(6);
    // Occupied + rough intermediate hex between ORIGIN and S(2) must not block or charge Jump.
    grid = setHex(grid, S(1), ROUGH, 1);
    grid = setOccupant(grid, S(1), 'ally-1');
    const capability: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 6 };

    const jumpLeg = routeLeg(
      baseLegRequest(grid, {
        from: { hex: ORIGIN, facing: Facing.North },
        to: S(2),
        mode: MovementType.Jump,
        capability,
      }),
    );
    expect(jumpLeg).toMatchObject({
      from: { hex: ORIGIN, facingChange: 0 },
      to: { hex: S(2), facingChange: 0 },
      path: [S(1), S(2)],
      mpCost: 2,
    });

    // Honest illegal jump cases: occupied destination, out of bounds, elevation rise, clearance.
    const occupiedGrid = setOccupant(clearGrid(6), S(2), 'enemy-1');
    expect(
      routeLeg(
        baseLegRequest(occupiedGrid, {
          to: S(2),
          mode: MovementType.Jump,
          capability,
        }),
      ),
    ).toBeNull();

    expect(
      routeLeg(
        baseLegRequest(clearGrid(2), {
          to: S(4),
          mode: MovementType.Jump,
          capability,
        }),
      ),
    ).toBeNull();

    const tallDestGrid = setHex(clearGrid(6), S(2), '', 7);
    expect(
      routeLeg(
        baseLegRequest(tallDestGrid, {
          to: S(2),
          mode: MovementType.Jump,
          capability,
        }),
      ),
    ).toBeNull();

    const tallMidGrid = setHex(clearGrid(6), S(1), '', 7);
    expect(
      routeLeg(
        baseLegRequest(tallMidGrid, {
          to: S(2),
          mode: MovementType.Jump,
          capability,
        }),
      ),
    ).toBeNull();
  });

  it('blocks later-leg Run water entry inside TurnAwareGroundSearch even for a real Mek with movementMode walk', () => {
    // Straight South has water on step 1 of a later leg; a flat dry arc exists to the East.
    let grid = twoCorridorGrid();
    grid = setHex(grid, S(1), WATER_1, 0);
    const mekCapability: IMovementCapability = {
      walkMP: 5,
      runMP: 8,
      jumpMP: 0,
      movementMode: 'walk',
    };

    // First leg (`startsMove: true`): step 1 water is legal -> straight South (2 + 1 entry + 3 turns = 6 MP).
    const firstLeg = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Run,
        capability: mekCapability,
        startsMove: true,
      }),
    );
    expect(firstLeg).toMatchObject({
      path: [S(1), S(2)],
      mpCost: 6,
    });

    // Later leg (`startsMove: false`): step 1 water is ILLEGAL -> must detour via dry ROUTE_E (3 entry + 4 turns = 7 MP).
    const laterLeg = routeLeg(
      baseLegRequest(grid, {
        to: S(2),
        mode: MovementType.Run,
        capability: mekCapability,
        startsMove: false,
      }),
    );
    expect(laterLeg).not.toBeNull();
    expect(laterLeg!.path.map(coordToKey)).not.toContain(coordToKey(S(1)));
    expect(laterLeg!.mpCost).toBe(7);

    // Three-corridor mutant killer: when an illegal step-1 water shortcut (4 MP)
    // would beat a legal turn-aware hill route (6 MP) that beats entry-only A*
    // (7 MP), TurnAwareGroundSearch itself must honor `startsMove: false` or it
    // returns the illegal water path and hides the legal 6 MP route at Run 6.
    let threeCorridor = clearGrid(4);
    for (const hex of threeCorridor.hexes.values()) {
      threeCorridor = setHex(threeCorridor, hex.coord, '', 5);
    }
    threeCorridor = setHex(threeCorridor, ORIGIN, '', 0);
    threeCorridor = setHex(threeCorridor, northHex(2), '', 0);
    // Illegal shortcut on later Run leg: water on step 1 -> 2 + 1 entry + 1 turn = 4 MP.
    threeCorridor = setHex(threeCorridor, northHex(1), WATER_1, 0);
    // Legal woods corridor: ORIGIN -> (1,-1)[NE, Light Woods] -> (1,-2)[N] -> (0,-2)[NW] = 4 entry + 2 turns = 6 MP.
    threeCorridor = setHex(threeCorridor, { q: 1, r: -1 }, LIGHT_WOODS, 0);
    threeCorridor = setHex(threeCorridor, { q: 1, r: -2 }, '', 0);
    // Entry-only A* detour: ORIGIN -> (-1,0)[NW] -> (-1,-1)[N] -> (0,-2)[NE] = 3 entry + 4 turns = 7 MP.
    threeCorridor = setHex(threeCorridor, { q: -1, r: 0 }, '', 0);
    threeCorridor = setHex(threeCorridor, { q: -1, r: -1 }, '', 0);

    const run6Mek: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementMode: 'walk',
    };
    const legalWoodsLeg = routeLeg(
      baseLegRequest(threeCorridor, {
        from: { hex: ORIGIN, facing: Facing.Northeast },
        to: northHex(2),
        mode: MovementType.Run,
        capability: run6Mek,
        startsMove: false,
      }),
    );
    expect(legalWoodsLeg).toMatchObject({
      path: [{ q: 1, r: -1 }, { q: 1, r: -2 }, northHex(2)],
      mpCost: 6,
    });
  });

  it('separates routeLegMemoKey across movementContext, capability movementMode/profile, and jump clearance', () => {
    const grid = clearGrid(4);
    const base = baseLegRequest(grid, {
      to: northHex(2),
      mode: MovementType.Walk,
    });
    const keys = new Set([
      routeLegMemoKey(base),
      routeLegMemoKey({
        ...base,
        capability: { ...base.capability, movementMode: 'tracked' },
      }),
      routeLegMemoKey({
        ...base,
        capability: {
          ...base.capability,
          movementTerrainProfile: 'infantry',
        },
      }),
      routeLegMemoKey({
        ...base,
        capability: {
          ...base.capability,
          waterCapability: { fullyAmphibious: true },
        },
      }),
      routeLegMemoKey({
        ...base,
        movementContext: { pilotAbilities: ['tm_mountaineer'] },
      }),
      routeLegMemoKey({
        ...base,
        movementContext: { optionalRules: ['playtest2'] },
      }),
      routeLegMemoKey({
        ...base,
        movementContext: {
          environmentalConditions: {
            light: 'night',
            precipitation: 'none',
            fog: 'none',
            blowingSand: false,
            wind: 'none',
            gravity: 1,
            atmosphere: 'standard',
            temperature: 'normal',
          },
        },
      }),
    ]);
    expect(keys.size).toBe(7);

    // Memo cache must not serve stale route when pilotAbilities / optionalRules change.
    const roughGrid = setHex(clearGrid(4), northHex(1), ROUGH, 0);
    const cache = new Map<string, ILocomotionLeg | null>();
    const normal = routeLegMemoized(
      baseLegRequest(roughGrid, {
        to: northHex(1),
        mode: MovementType.Walk,
      }),
      cache,
    );
    const mountaineer = routeLegMemoized(
      baseLegRequest(roughGrid, {
        to: northHex(1),
        mode: MovementType.Walk,
        movementContext: { pilotAbilities: ['tm_mountaineer'] },
      }),
      cache,
    );
    expect(normal?.mpCost).toBe(2);
    expect(mountaineer?.mpCost).toBe(1);

    // Later-leg Jump with same remainingMp (3) but different total jumpMP (3 vs 5) must not collide.
    const jumpKey3 = routeLegMemoKey(
      baseLegRequest(grid, {
        to: northHex(2),
        mode: MovementType.Jump,
        capability: { walkMP: 4, runMP: 6, jumpMP: 3 },
        consumedMp: 0,
        startsMove: false,
      }),
    );
    const jumpKey5 = routeLegMemoKey(
      baseLegRequest(grid, {
        to: northHex(2),
        mode: MovementType.Jump,
        capability: { walkMP: 4, runMP: 6, jumpMP: 5 },
        consumedMp: 2,
        startsMove: false,
      }),
    );
    expect(jumpKey3).not.toBe(jumpKey5);
  });
});
