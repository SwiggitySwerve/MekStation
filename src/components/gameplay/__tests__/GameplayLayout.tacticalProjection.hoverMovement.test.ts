/**
 * The hovered hex's movement row joins the shared tactical projection without
 * replacing or duplicating that hex's movement alternatives. The live intent
 * composer hands the layout the same merged envelope row (walk/run/jump in
 * `movementModeOptions`) as both a range entry and the hover row; the legacy
 * hover re-derives one mode with its own cost breakdown.
 */
import type {
  IGameState,
  IHexCoordinate,
  IMovementRangeHex,
} from '@/types/gameplay';

import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import { GamePhase, GameSide, MovementType } from '@/types/gameplay';

import { buildGameplayTacticalProjectionFrame } from '../GameplayLayout.tacticalProjection';
import {
  movementOptionCostsAttribute,
  movementOptionStatesAttribute,
  movementOptionTerrainCostsAttribute,
  movementOptionsForBadge,
} from '../HexMapDisplay/HexCell.movementOptionSummaries';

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
    mapRadius: 8,
    currentState: {
      phase: GamePhase.Movement,
      units: {},
    } as unknown as IGameState,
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
