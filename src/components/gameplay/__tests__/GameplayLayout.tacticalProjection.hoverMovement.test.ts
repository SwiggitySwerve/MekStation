/**
 * The hovered hex's movement row joins the shared tactical projection without
 * replacing or duplicating that hex's movement alternatives. The live intent
 * composer hands the layout the same merged envelope row (walk/run/jump in
 * `movementModeOptions`) as both a range entry and the hover row; the legacy
 * hover re-derives one mode with its own cost breakdown.
 */
import { renderHook } from '@testing-library/react';

import type {
  IHexCoordinate,
  IHexTerrain,
  IMovementRangeHex,
} from '@/types/gameplay';

import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import {
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { buildTacticalMapHexProjectionLookup } from '@/utils/gameplay/tacticalMapProjection';

import {
  buildGameplayTacticalProjectionFrame,
  useGameplayTacticalProjection,
} from '../GameplayLayout.tacticalProjection';
import {
  movementOptionCostsAttribute,
  movementOptionStatesAttribute,
  movementOptionTerrainCostsAttribute,
  movementOptionsForBadge,
} from '../HexMapDisplay/HexCell.movementOptionSummaries';
import { makeState } from './GameplayLayout.commandPreview.test-helpers';

const FIRST: IHexCoordinate = { q: -2, r: -4 };
const SECOND: IHexCoordinate = { q: -3, r: -4 };

function row(
  hex: IHexCoordinate,
  movementType: MovementType,
  mpCost: number,
  extra: Partial<IMovementRangeHex> = {},
): IMovementRangeHex {
  return {
    hex,
    mpCost,
    reachable: true,
    movementType,
    movementMode: movementType,
    ...extra,
  };
}

/** Mirrors `buildIntentEnvelopeHexes`: one merged row per hex. */
function envelopeRow(hex: IHexCoordinate): IMovementRangeHex {
  return withSameHexMovementOptions([
    row(hex, MovementType.Walk, 4),
    row(hex, MovementType.Run, 4),
    row(hex, MovementType.Jump, 2),
  ]);
}

function projectedMovement(
  movementRange: readonly IMovementRangeHex[],
  hoverMovementInfo: IMovementRangeHex | undefined,
  hex: IHexCoordinate,
): IMovementRangeHex | undefined {
  const frame = buildGameplayTacticalProjectionFrame({
    sessionId: 'hover-movement',
    boardSize: hexagonOf(8),
    currentState: makeState({ phase: GamePhase.Movement, units: {} }),
    selectedUnitId: 'wolverine',
    activeTargetId: null,
    playerSide: GameSide.Player,
    tokens: [],
    hexTerrain: [],
    movementRange,
    hoverMovementInfo,
    grid: null,
    unitWeapons: {},
  });
  return frame.lookup.get(`${hex.q},${hex.r}`)?.movement;
}

describe('GameplayLayout tactical projection hover movement', () => {
  const envelope = [envelopeRow(FIRST), envelopeRow(SECOND)];

  it('keeps every envelope alternative when the hover row is the same merged row', () => {
    const atRest = projectedMovement(envelope, undefined, FIRST);
    expect(movementOptionCostsAttribute(atRest)).toBe('walk:4|run:4|jump:2');

    const hovered = projectedMovement(envelope, envelope[0], FIRST);
    expect(movementOptionCostsAttribute(hovered)).toBe('walk:4|run:4|jump:2');
    expect(movementOptionStatesAttribute(hovered)).toBe(
      'walk:reachable|run:reachable|jump:reachable',
    );
    expect(hovered?.movementType).toBe(MovementType.Walk);
    expect(hovered?.mpCost).toBe(4);
  });

  it('moving the hover restores the first hex and keeps the second intact', () => {
    expect(
      movementOptionCostsAttribute(
        projectedMovement(envelope, envelope[1], FIRST),
      ),
    ).toBe('walk:4|run:4|jump:2');
    expect(
      movementOptionCostsAttribute(
        projectedMovement(envelope, envelope[1], SECOND),
      ),
    ).toBe('walk:4|run:4|jump:2');
  });

  it('uses the hover row breakdown for its own mode and keeps the other modes in order', () => {
    const legacyHover = row(FIRST, MovementType.Walk, 4, { terrainCost: 1 });
    const hovered = projectedMovement(envelope, legacyHover, FIRST);
    expect(movementOptionCostsAttribute(hovered)).toBe('walk:4|run:4|jump:2');
    expect(
      movementOptionTerrainCostsAttribute(movementOptionsForBadge(hovered!)),
    ).toBe('walk:1');
    expect(hovered?.terrainCost).toBe(1);
  });

  it('never lets a blocked hover row hide a reachable mode', () => {
    const blockedHover = row(FIRST, MovementType.Walk, 9, {
      reachable: false,
      blockedReason: 'stale hover',
    });
    const hovered = projectedMovement(envelope, blockedHover, FIRST);
    expect(movementOptionCostsAttribute(hovered)).toBe('walk:4|run:4|jump:2');
    expect(movementOptionStatesAttribute(hovered)).toBe(
      'walk:reachable|run:reachable|jump:reachable',
    );
  });

  it('does not duplicate a single-mode range row hovered as itself', () => {
    const single = row(FIRST, MovementType.Walk, 3);
    const hovered = projectedMovement([single], single, FIRST);
    expect(hovered?.movementModeOptions).toBeUndefined();
    expect(movementOptionsForBadge(hovered!)).toHaveLength(1);
  });

  it('projects a hover row for a hex outside the range by itself', () => {
    const outside = row({ q: 4, r: 0 }, MovementType.Walk, 8, {
      reachable: false,
    });
    const hovered = projectedMovement(envelope, outside, { q: 4, r: 0 });
    expect(hovered).toEqual(outside);
  });
});

describe('useGameplayTacticalProjection against a full rebuild', () => {
  const woods = (hex: IHexCoordinate, elevation: number): IHexTerrain => ({
    coordinate: hex,
    elevation,
    features: [{ type: TerrainType.HeavyWoods, level: 2 }],
  });
  const terrain = [woods(FIRST, 1), woods({ q: 0, r: 2 }, 0)];
  const changed = [woods(FIRST, 3), woods({ q: 0, r: 3 }, 2)];
  const envelope = [envelopeRow(FIRST), envelopeRow(SECOND)];
  const other = [envelopeRow({ q: 0, r: 2 })];
  const blocked = row({ q: 0, r: 3 }, MovementType.Walk, 9, {
    reachable: false,
    blockedReason: 'Too steep',
  });
  const steps: readonly {
    readonly movementRange: readonly IMovementRangeHex[];
    readonly hoverMovementInfo?: IMovementRangeHex;
    readonly hexTerrain: readonly IHexTerrain[];
  }[] = [
    { movementRange: envelope, hexTerrain: terrain },
    {
      movementRange: envelope,
      hexTerrain: terrain,
      hoverMovementInfo: envelope[0],
    },
    {
      movementRange: envelope,
      hexTerrain: terrain,
      hoverMovementInfo: blocked,
    },
    {
      movementRange: envelope,
      hexTerrain: terrain,
      hoverMovementInfo: row({ q: 40, r: 0 }, MovementType.Walk, 1),
    },
    { movementRange: other, hexTerrain: terrain, hoverMovementInfo: blocked },
    { movementRange: other, hexTerrain: changed, hoverMovementInfo: other[0] },
    { movementRange: [], hexTerrain: changed },
  ];

  it('gives every hex the facts a rebuild from nothing gives it', () => {
    const currentState = makeState({ phase: GamePhase.Movement, units: {} });
    const { result, rerender } = renderHook(
      (step: (typeof steps)[number]) =>
        useGameplayTacticalProjection({
          sessionId: 'hover-movement',
          boardSize: hexagonOf(8),
          currentState,
          selectedUnitId: 'wolverine',
          activeTargetId: null,
          playerSide: GameSide.Player,
          tokens: [],
          grid: null,
          unitWeapons: {},
          ...step,
        }),
      { initialProps: steps[0]! },
    );
    for (const step of steps) {
      rerender(step);
      const { lookup } = result.current.tacticalProjectionFrame;
      const key = (hex: IHexCoordinate) => `${hex.q},${hex.r}`;
      const hovered = step.hoverMovementInfo;
      const movement = new Map(
        step.movementRange.map((each) => [key(each.hex), each]),
      );
      if (hovered) {
        const merged = projectedMovement(
          step.movementRange,
          hovered,
          hovered.hex,
        );
        if (merged) movement.set(key(hovered.hex), merged);
      }
      const rebuilt = buildTacticalMapHexProjectionLookup({
        hexes: Array.from(lookup.values(), ({ hex }) => hex),
        terrainLookup: new Map(
          step.hexTerrain.map((each) => [key(each.coordinate), each]),
        ),
        movementRangeLookup: movement,
        combatRangeLookup: new Map(),
      });
      expect(lookup.size).toBe(217);
      expect(lookup).toEqual(rebuilt);
      expect(result.current.movementProjectionByHex).toEqual(
        Object.fromEntries(movement),
      );
    }
  });
});
