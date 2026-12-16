/** Shared focus, hover and selection for native ground and wall hits.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { useCallback, useMemo, useState, type ReactElement } from 'react';

import type { IHexCoordinate } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { HexMapDisplayState } from './HexMapDisplay.stateTypes';
import type { HexMapDisplayProps } from './HexMapDisplay.types';

import {
  useHoverIsometricOccluderInfo,
  useHoverUnreachableReason,
} from './HexMapDisplay.derivedStateHooks';
import {
  renderHexCell as renderHexCellElement,
  type RenderHexCellInput,
} from './HexMapDisplay.renderHexCell';

type CellInputs = Omit<
  RenderHexCellInput,
  'handleHexClick' | 'handleHexHover' | 'handleHexLeave' | 'hoveredHex'
> &
  Pick<
    HexMapDisplayProps,
    'onHexHover' | 'onHexClick' | 'onTokenClick' | 'onTokenDoubleClick'
  > &
  Pick<HexMapDisplayState, 'isIsometricView'>;
type CellInteractions = Pick<
  HexMapDisplayState,
  | 'hoveredHex'
  | 'hoverUnreachableReason'
  | 'hoverMovementInfo'
  | 'hoverCombatInfo'
  | 'hoverTerrainInfo'
  | 'hoverProjectionInfo'
  | 'hoverIsometricOccluderInfo'
  | 'renderHexCell'
  | 'handleHexHover'
  | 'handleHexClick'
  | 'handleTokenClick'
  | 'handleTokenDoubleClick'
>;

export function useCellInteractions({
  onHexHover,
  onHexClick,
  onTokenClick,
  onTokenDoubleClick,
  hoverUnreachable,
  hoverMpCost,
  isometricTerrainOccluderInfoByHex,
  isIsometricView,
  selectedHex,
  showCoordinates,
  showElevationBadges,
  tacticalMapProjectionLookup,
  terrainLookup,
  projectionMode,
}: CellInputs): CellInteractions {
  const [hoveredHex, setHoveredHex] = useState<IHexCoordinate | null>(null);
  const handleHexClick = useCallback(
    (hex: IHexCoordinate) => {
      setHoveredHex(null);
      onHexHover?.(null);
      onHexClick?.(hex);
    },
    [onHexClick, onHexHover],
  );
  const handleHexHover = useCallback(
    (hex: IHexCoordinate | null) => {
      setHoveredHex(hex);
      onHexHover?.(hex);
    },
    [onHexHover],
  );
  // Stable leave handler so HexCell's `onMouseLeave` prop never
  // churns — pairs with the hex-passing onClick/onMouseEnter contract
  // (audit 2026-06-09 G, W5.1a).
  const handleHexLeave = useCallback(() => {
    handleHexHover(null);
  }, [handleHexHover]);
  const handleTokenClick = useCallback(
    (unitId: string) => onTokenClick?.(unitId),
    [onTokenClick],
  );
  const handleTokenDoubleClick = useCallback(
    (unitId: string) => onTokenDoubleClick?.(unitId),
    [onTokenDoubleClick],
  );
  const hoverProjectionInfo = useMemo(() => {
    if (!hoveredHex) return undefined;
    return tacticalMapProjectionLookup.get(coordToKey(hoveredHex));
  }, [hoveredHex, tacticalMapProjectionLookup]);
  const hoverMovementInfo = hoverProjectionInfo?.movement;
  const hoverCombatInfo =
    hoverProjectionInfo?.combat &&
    (hoverProjectionInfo.combat.hasTarget || hoverProjectionInfo.combat.inRange)
      ? hoverProjectionInfo.combat
      : undefined;
  const hoverTerrainInfo = hoverProjectionInfo?.terrain;
  const hoverIsometricOccluderInfo = useHoverIsometricOccluderInfo({
    hoveredHex,
    isIsometricView,
    isometricTerrainOccluderInfoByHex,
  });
  const hoverUnreachableReason = useHoverUnreachableReason({
    hoverUnreachable,
    hoverMovementInfo,
  });

  const renderHexCell = useCallback(
    (hex: IHexCoordinate): ReactElement => {
      return renderHexCellElement(hex, {
        handleHexClick,
        handleHexHover,
        handleHexLeave,
        hoverMpCost,
        hoverUnreachable,
        hoveredHex,
        isometricTerrainOccluderInfoByHex,
        projectionMode,
        selectedHex,
        showCoordinates,
        showElevationBadges,
        tacticalMapProjectionLookup,
        terrainLookup,
      });
    },
    [
      handleHexClick,
      handleHexHover,
      handleHexLeave,
      hoverMpCost,
      hoverUnreachable,
      hoveredHex,
      projectionMode,
      isometricTerrainOccluderInfoByHex,
      selectedHex,
      showCoordinates,
      showElevationBadges,
      tacticalMapProjectionLookup,
      terrainLookup,
    ],
  );

  return {
    hoveredHex,
    hoverUnreachableReason,
    hoverMovementInfo,
    hoverCombatInfo,
    hoverTerrainInfo,
    hoverProjectionInfo,
    hoverIsometricOccluderInfo,
    renderHexCell,
    handleHexHover,
    handleHexClick,
    handleTokenClick,
    handleTokenDoubleClick,
  };
}
