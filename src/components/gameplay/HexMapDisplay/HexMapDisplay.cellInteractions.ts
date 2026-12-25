/** Shared focus, hover and selection for native ground and wall hits.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';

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
import {
  useTouchTapLosHex,
  type ITouchTapLosMapRef,
} from './HexMapDisplay.touchTapLos';

type CellInputs = Omit<
  RenderHexCellInput,
  'handleHexClick' | 'handleHexHover' | 'handleHexLeave' | 'hoveredHex'
> &
  Pick<
    HexMapDisplayProps,
    'onHexHover' | 'onHexClick' | 'onTokenClick' | 'onTokenDoubleClick'
  > &
  Pick<HexMapDisplayState, 'isIsometricView'> & {
    /** The LOS layer is visible; only then does a touch tap pin a hex. */
    readonly showLOSOverlay: boolean;
    /** The acting (LOS observer) unit; a change drops the pinned hex. */
    readonly losActorId: string | null;
    /** This map's board; only a touch press inside it pins a hex. */
    readonly losMapRef: ITouchTapLosMapRef;
  };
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
  showCombatBadges,
  elevationOrigin,
  tacticalMapProjectionLookup,
  terrainLookup,
  projectionMode,
  showLOSOverlay,
  losActorId,
  losMapRef,
}: CellInputs): CellInteractions {
  const [pointerHex, setHoveredHex] = useState<IHexCoordinate | null>(null);
  const tapLos = useTouchTapLosHex(showLOSOverlay, losActorId, losMapRef);
  // A touch tap has no lasting hover, so the pinned LOS hex stands in for
  // it and feeds the same projected LOS pipeline a mouse hover does.
  const hoveredHex = pointerHex ?? tapLos.hex;
  // Every cell holds these two handlers, so a new identity draws the whole
  // map again. They keep theirs and read the page's callbacks, which change
  // with the selection, phase and mode, from the last committed render.
  const committed = useRef({
    onHexClick,
    onHexHover,
    pinLos: tapLos.onHexClick,
  });
  useLayoutEffect(() => {
    committed.current = { onHexClick, onHexHover, pinLos: tapLos.onHexClick };
  });
  const handleHexClick = useCallback((hex: IHexCoordinate) => {
    const page = committed.current;
    setHoveredHex(null);
    page.pinLos(hex);
    page.onHexHover?.(null);
    page.onHexClick?.(hex);
  }, []);
  const handleHexHover = useCallback((hex: IHexCoordinate | null) => {
    setHoveredHex(hex);
    committed.current.onHexHover?.(hex);
  }, []);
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
        showCombatBadges,
        elevationOrigin,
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
      showCombatBadges,
      elevationOrigin,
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
