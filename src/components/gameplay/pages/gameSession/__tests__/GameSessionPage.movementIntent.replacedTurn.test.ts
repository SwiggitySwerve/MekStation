/**
 * A final facing picked at the last waypoint is replaced by the next click:
 * appending a waypoint resets the facing to the path end and drops its turning
 * MP. The map plans the next leg the way the click leaves the draft, so the
 * picked turn is never charged on hover, never shortens a mode's range and
 * never hides a mode it alone pushed over budget. The draft itself keeps the
 * turn until a click.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `megamek/src/megamek/common/moves/TurnStep.java:77-79` (turn MP; free while jumping)
 * - `megamek/src/megamek/common/moves/MoveStep.java:3293,3382-3384` (jump MP)
 * - `megamek/src/megamek/common/moves/SideStepStep.java:47-58` (lateral shift surcharge)
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IMovementIntentState,
  IMovementRangeHex,
  IUnitGameState,
} from '@/types/gameplay';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectLedgerTotalMp,
  setFinalFacingReducer,
  type IBudgetProjectionContext,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { setHex } from '@/utils/gameplay/movement/__tests__/reachable.test-helpers';

import {
  buildIntentEnvelopeHexes,
  finalFacingTurningMpCost,
  resolveIntentHoverPreview,
  resolveWaypointClick,
} from '../GameSessionPage.movementIntent';
import { useIntentComposerMap } from '../GameSessionPage.movementIntent.hook';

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
const THIRD: IHexCoordinate = { q: -1, r: -1 };

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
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
    lockState: LockState.Pending,
    ...overrides,
  };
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

function renderComposer(
  unit: IUnitGameState,
  grid: IHexGrid,
  capability: IMovementCapability = wolverine,
) {
  return renderHook(() =>
    useIntentComposerMap({
      active: true,
      unitId: unit.id,
      unit,
      capability,
      grid,
      environmentalConditions: undefined,
      optionalRules: [],
    }),
  );
}

const intent = () => useGameplayStore.getState().movementIntent;

function locomotionTurnMp(state: IMovementIntentState): number | undefined {
  const locomotion = state.items.find((item) => item.kind === 'locomotion');
  return locomotion?.kind === 'locomotion'
    ? locomotion.finalFacingMpCost
    : undefined;
}

describe('a picked final facing after a non-lateral waypoint', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });
  afterEach(() => useAnimationQueue.getState().reset());

  /** Light woods at the first waypoint (2 MP), heavy woods past it (3 MP). */
  function woodsGrid(): IHexGrid {
    let grid = createHexGrid({ radius: 7 });
    grid = setHex(grid, FIRST, TerrainType.LightWoods);
    grid = setHex(grid, SECOND, TerrainType.HeavyWoods);
    return grid;
  }

  it('plans the next leg without the turn the click replaces, and keeps the draft until the click', () => {
    const { result } = renderComposer(makeUnit(), woodsGrid());
    act(() => {
      result.current.handleComposerHexClick(FIRST);
    });
    // Arriving facing South, turning to face North costs three hexsides.
    act(() => result.current.handleFacingSelect(Facing.North));
    const drafted = intent();
    expect(locomotionTurnMp(drafted)).toBe(3);
    expect(
      result.current.budgetOptions?.find((o) => o.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 5, affordable: true });

    const offered = optionsAt(result.current.envelopeHexes, SECOND);
    expect(offered.get(MovementType.Walk)).toBe(5);
    expect(offered.get(MovementType.Run)).toBe(5);
    expect(offered.get(MovementType.Jump)).toBe(2);
    expect(result.current.resolveHoverPreview(SECOND)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 5,
    });
    // Planning never edits the draft.
    expect(intent()).toBe(drafted);
    expect(result.current.finalFacing).toBe(Facing.North);

    act(() => {
      expect(result.current.handleComposerHexClick(SECOND)).toBe(true);
    });
    expect(locomotionTurnMp(intent())).toBeUndefined();
    expect(selectLedgerTotalMp(intent())).toBe(5);
    expect(
      result.current.budgetOptions?.find((o) => o.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 5, affordable: true });
  });

  it('offers a mode the picked turn alone puts over budget', () => {
    let grid = createHexGrid({ radius: 7 });
    grid = setHex(grid, FIRST, TerrainType.LightWoods);
    const { result } = renderComposer(makeUnit(), grid);
    act(() => {
      result.current.handleComposerHexClick(FIRST);
    });
    act(() => {
      result.current.handleComposerHexClick(SECOND);
    });
    act(() => result.current.handleFacingSelect(Facing.North));
    // 2 + 1 travel and a 3 MP turn: Walk 5 is over until a click drops it.
    expect(
      result.current.budgetOptions?.find((o) => o.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 6, affordable: false });

    expect(
      optionsAt(result.current.envelopeHexes, THIRD).get(MovementType.Walk),
    ).toBe(4);
    expect(result.current.resolveHoverPreview(THIRD)).toMatchObject({
      unreachable: false,
      cumulativeMpCost: 4,
    });

    act(() => {
      expect(result.current.handleComposerHexClick(THIRD)).toBe(true);
    });
    expect(selectLedgerTotalMp(intent())).toBe(4);
    expect(
      result.current.budgetOptions?.find((o) => o.mode === MovementType.Walk),
    ).toMatchObject({ ledgerMp: 4, affordable: true });
  });
});

describe('a picked final facing after a single-step lateral first leg', () => {
  const ORIGIN: IHexCoordinate = { q: 0, r: 0 };
  const NE: IHexCoordinate = { q: 1, r: -1 };
  const NE2: IHexCoordinate = { q: 2, r: -2 };
  const grid = createHexGrid({ radius: 4 });
  const cap: IMovementCapability = {
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
    movementMode: 'walk',
    movementHeatProfile: 'mek',
  };
  const maQuad = makeUnit({
    id: 'quad',
    position: ORIGIN,
    facing: Facing.North,
    isQuad: true,
    abilities: ['maneuvering_ace'],
  });
  const budgetContext: IBudgetProjectionContext = {
    capability: cap,
    currentHeat: 0,
    movementHeatProfile: 'mek',
    unit: maQuad,
    unitId: maQuad.id,
  };
  const params = (state: IMovementIntentState) => ({
    intent: state,
    unit: maQuad,
    unitId: maQuad.id,
    capability: cap,
    grid,
    budgetContext,
    routeCache: new Map(),
    environmentalConditions: undefined,
    optionalRules: [] as readonly string[],
  });

  function lateralLegWithFacing(facing: Facing): IMovementIntentState {
    const click = resolveWaypointClick({
      ...params(INITIAL_MOVEMENT_INTENT_STATE),
      clickedHex: NE,
    });
    if (click.kind !== 'append') throw new Error('expected append');
    const oneLeg = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      click.leg,
      click.finalFacing,
    );
    return setFinalFacingReducer(
      oneLeg,
      facing,
      finalFacingTurningMpCost(oneLeg, maQuad, cap, facing),
    );
  }

  it.each([
    ['Northeast', Facing.Northeast, 1],
    ['South', Facing.South, 3],
  ])(
    'charges the forfeited discount once after turning %s, as the click does',
    (_label, facing, turnMp) => {
      const turned = lateralLegWithFacing(facing);
      expect(locomotionTurnMp(turned)).toBe(turnMp);

      // [ORIGIN, NE, NE2] facing Northeast: 1 + 1 + 1 = 3 MP.
      const hover = resolveIntentHoverPreview({
        ...params(turned),
        hoveredHex: NE2,
      });
      expect(hover).toMatchObject({ unreachable: false, cumulativeMpCost: 3 });
      expect(
        optionsAt(buildIntentEnvelopeHexes(params(turned)), NE2).get(
          MovementType.Walk,
        ),
      ).toBe(3);

      const click = resolveWaypointClick({
        ...params(turned),
        clickedHex: NE2,
      });
      if (click.kind !== 'append') throw new Error('expected append');
      expect(
        selectLedgerTotalMp(
          appendWaypointReducer(turned, click.leg, click.finalFacing),
        ),
      ).toBe(3);
    },
  );
});
