import { useMemo } from 'react';

import type {
  IHexCoordinate,
  IHexTerrain,
  IMovementRangeHex,
  IUnitToken,
} from '@/types/gameplay';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import { withholdUnmarkedFogTokens } from '@/components/gameplay/fogVisibility';
import { tokenDisplayPosition } from '@/components/gameplay/UnitToken/UnitTokenForType.state';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IsometricTerrainOccluderInfo } from './projection';

import { buildEffectiveHexTerrainFromProjectionFrame } from './HexMapDisplay.stateDefaults';
import { isometricDepthKey } from './projection';

interface ActiveMapAnimation {
  readonly kind?: string;
  readonly mapId: string;
  readonly holdsPhaseAdvance?: boolean;
}

export function useRenderedHexes({
  hexes,
  isIsometricView,
  terrainLookup,
  rotationStep,
}: {
  readonly hexes: readonly IHexCoordinate[];
  readonly isIsometricView: boolean;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly rotationStep: number;
}): readonly IHexCoordinate[] {
  return useMemo(() => {
    if (!isIsometricView) return hexes;
    return [...hexes].sort(
      (a, b) =>
        isometricDepthKey(a, terrainLookup, rotationStep) -
        isometricDepthKey(b, terrainLookup, rotationStep),
    );
  }, [hexes, isIsometricView, rotationStep, terrainLookup]);
}

/** The tokens the map may draw (see `withholdUnmarkedFogTokens`). */
export function useFogSafeTokens(
  tokens: readonly IUnitToken[],
  fogOfWar: boolean,
): readonly IUnitToken[] {
  return useMemo(
    () => withholdUnmarkedFogTokens(tokens, fogOfWar),
    [tokens, fogOfWar],
  );
}

/**
 * The selected token and the hex its overlays (LOS, weapon range) start
 * from: its displayed hex, so a selected last-known contact's overlays start
 * at its ghost, not its live hex.
 */
export function useSelectedToken(tokens: readonly IUnitToken[]): {
  readonly selectedToken: IUnitToken | null;
  readonly selectedUnitPosition: IHexCoordinate | null;
} {
  return useMemo(() => {
    const selectedToken = tokens.find((t) => t.isSelected) ?? null;
    return {
      selectedToken,
      selectedUnitPosition: selectedToken
        ? tokenDisplayPosition(selectedToken)
        : null,
    };
  }, [tokens]);
}

export function useEffectiveHexTerrain(
  hexTerrain: readonly IHexTerrain[],
  frame: ITacticalMapProjectionFrame | undefined,
): readonly IHexTerrain[] {
  return useMemo(
    () => buildEffectiveHexTerrainFromProjectionFrame(hexTerrain, frame),
    [hexTerrain, frame],
  );
}

/**
 * Is a move the player is waiting on (their own commit) animating? Cosmetic
 * AI tweens (`holdsPhaseAdvance: false`) don't count, so they never blink the
 * LOS and firing-arc overlays off.
 */
export function useHasActiveMovementAnimation({
  activeAnimations,
  mapId,
}: {
  readonly activeAnimations: readonly ActiveMapAnimation[];
  readonly mapId: string;
}): boolean {
  return useMemo(
    () =>
      activeAnimations.some(
        (animation) =>
          animation.mapId === mapId &&
          animation.kind === 'movement' &&
          animation.holdsPhaseAdvance !== false,
      ),
    [activeAnimations, mapId],
  );
}

export function useLegacyAttackRangeLookup({
  attackRange,
  enabled,
}: {
  readonly attackRange: readonly IHexCoordinate[];
  readonly enabled: boolean;
}): ReadonlySet<string> {
  return useMemo(
    () => (enabled ? new Set(attackRange.map(coordToKey)) : new Set<string>()),
    [attackRange, enabled],
  );
}

export function useIsometricForegroundUnitIds({
  isometricOcclusionUnitIds,
  movementAnimationsByUnit,
}: {
  readonly isometricOcclusionUnitIds: ReadonlySet<string>;
  readonly movementAnimationsByUnit: ReadonlyMap<string, unknown>;
}): ReadonlySet<string> {
  return useMemo(() => {
    const ids = new Set(isometricOcclusionUnitIds);
    movementAnimationsByUnit.forEach((_, unitId) => ids.add(unitId));
    return ids;
  }, [isometricOcclusionUnitIds, movementAnimationsByUnit]);
}

export function useHoverIsometricOccluderInfo({
  hoveredHex,
  isIsometricView,
  isometricTerrainOccluderInfoByHex,
}: {
  readonly hoveredHex: IHexCoordinate | null;
  readonly isIsometricView: boolean;
  readonly isometricTerrainOccluderInfoByHex: ReadonlyMap<
    string,
    IsometricTerrainOccluderInfo
  >;
}): IsometricTerrainOccluderInfo | undefined {
  return useMemo(() => {
    if (!hoveredHex || !isIsometricView) return undefined;
    return isometricTerrainOccluderInfoByHex.get(coordToKey(hoveredHex));
  }, [hoveredHex, isIsometricView, isometricTerrainOccluderInfoByHex]);
}

export function useHoverUnreachableReason({
  hoverUnreachable,
  hoverMovementInfo,
}: {
  readonly hoverUnreachable: boolean;
  readonly hoverMovementInfo?: IMovementRangeHex;
}): string | undefined {
  if (!hoverUnreachable || !hoverMovementInfo || hoverMovementInfo.reachable) {
    return undefined;
  }
  return (
    hoverMovementInfo.movementInvalidDetails ??
    hoverMovementInfo.blockedReason ??
    hoverMovementInfo.movementInvalidReason
  );
}
