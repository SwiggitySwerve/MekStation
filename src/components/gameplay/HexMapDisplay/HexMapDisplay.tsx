import React from 'react';

import { AttackEffectsLayer } from '@/components/gameplay/effects/AttackEffectsLayer';
import { PersistentEffectsLayer } from '@/components/gameplay/effects/PersistentEffectsLayer';
import { WaypointMarker } from '@/components/gameplay/overlays/WaypointLayer';
import { TerrainSymbolDefs } from '@/components/gameplay/terrain/TerrainSymbolDefs';
import { GameSide } from '@/types/gameplay';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { useBattleSurface, BattleOutlet } from '../compactBattle/BattleSurface';
import { isTokenVisibleToViewer } from '../fogVisibility';
import sightStyles from '../overlays/LineOfSightArea.module.css';
import { BOARD_SURROUND_BACKDROP } from './HexMapDisplay.boardSurroundLayer';
import { MapControls } from './HexMapDisplay.controls';
import { IsometricSceneLayer } from './HexMapDisplay.isometricSceneLayer';
import { TerrainOverlayLayers, UnitTokensLayer } from './HexMapDisplay.layers';
import { MapMovementPointLegend } from './HexMapDisplay.mpLegend';
import {
  OptionalLayers,
  useLayerAvailability,
} from './HexMapDisplay.optionalLayers';
import { isometricSvgCameraControlAttributes } from './HexMapDisplay.projectionControls';
import {
  TabletopMovementPrices,
  tabletopReachPrices,
} from './HexMapDisplay.renderHexCell';
import { MapSightLayers } from './HexMapDisplay.sight';
import { useHexMapDisplayState } from './HexMapDisplay.state';
import {
  MapSurround,
  MapHeadingPlates,
  TabletopDefs,
} from './HexMapDisplay.tabletop';
import { MapHtmlOverlays } from './HexMapDisplay.tooltips';
import { TerrainPatternDefs } from './Overlays';
import { BoardProjectionProvider } from './TabletopContext';
import { useTabletopCursor } from './useTabletopCursor';

export type { HexMapDisplayProps } from './HexMapDisplay.types';

// The board svg sits over the in-flow sizer svg; with overscan it is
// `margin` px larger than the measured viewport on every side, so its
// focus outline would sit in the clipped overscan. BOARD_FOCUS_RING_CLASS:
// keyboard focus (:focus-visible) draws the ring just inside the visible
// edge (via `--map-overscan`); mouse focus draws none, as before overscan
// (Chrome paints it on any :focus, and parked in the overscan it would
// slide into view with the layer mid-drag).
function boardSvgStyle(
  margin: number,
  size: { readonly width: number; readonly height: number } | null,
): React.CSSProperties {
  if (margin <= 0 || !size) {
    return { position: 'absolute', left: 0, top: 0 };
  }
  return {
    position: 'absolute',
    left: -margin,
    top: -margin,
    width: size.width + 2 * margin,
    height: size.height + 2 * margin,
    '--map-overscan': `${margin}px`,
  } as React.CSSProperties;
}

const BOARD_FOCUS_RING_CLASS =
  'not-focus-visible:outline-none focus-visible:outline-offset-[calc(-2px_-_var(--map-overscan,0px))]';

/**
 * Pause the board's SMIL animations (target pulse, effects) while another
 * board replaces it on screen. jsdom has no SMIL, hence the feature check.
 */
function usePausedSvgAnimations(
  svgRef: React.RefObject<SVGSVGElement | null>,
  paused: boolean,
): void {
  React.useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof svg.pauseAnimations !== 'function') return;
    if (paused) svg.pauseAnimations();
    else svg.unpauseAnimations();
  }, [svgRef, paused]);
}

export function HexMapDisplay(props: HexMapDisplayProps): React.ReactElement {
  const {
    className = '',
    friendlySide = GameSide.Player,
    mpLegend,
    onMovementModeSelect,
    objectives,
    boardOverride,
    view3dToggle,
  } = props;
  const compact = useBattleSurface();
  const boardOverridden = boardOverride != null;
  const board = useHexMapDisplayState(props);
  const cursor = useTabletopCursor(board, props);
  const {
    mapId,
    tokens,
    events,
    screenShake,
    interaction,
    projectionTransform,
    isIsometricView,
    hexes,
    renderedHexes,
    terrainLookup,
    selectedToken,
    planningMovement,
    movementAnimationsByUnit,
    orderedTokens,
    hasActiveMovementAnimation,
    isometricTerrainOcclusionInfoByUnit,
    isometricTerrainOcclusionInfosByUnit,
    isometricOcclusionUnitIds,
    combatProjectionValidTargetUnitIds,
    isometricSceneItems,
    hoveredHex,
    hoverUnreachableReason,
    hoverMovementInfo,
    hoverCombatInfo,
    hoverTerrainInfo,
    hoverProjectionInfo,
    hoverIsometricOccluderInfo,
    tacticalProjectionFrameSource,
    tacticalProjectionFrameHexCount,
    tacticalProjectionMissingHexKeys,
    tacticalMapProjectionLookup,
    renderHexCell,
    handleTokenClick,
    handleTokenDoubleClick,
  } = board;
  const [showDetails, setShowDetails] = React.useState(false);
  const compactTabletop =
    interaction.projectionMode === 'tabletop' && !showDetails;
  const observer =
    selectedToken?.side === friendlySide &&
    isTokenVisibleToViewer(selectedToken) &&
    !selectedToken.isDestroyed
      ? selectedToken
      : null;
  // Only accepted hosted/solo destinations use selectedHex. The local
  // composer owns its waypoint tip, even when the cursor points elsewhere.
  const destination =
    !props.combatState && !props.waypoints && props.draftFacing !== undefined
      ? props.selectedHex
      : null;
  const plannedHex =
    planningMovement && observer
      ? (props.waypoints?.legs.at(-1)?.to.hex ?? destination)
      : null;
  const areaVisible =
    planningMovement &&
    interaction.showLOSOverlay &&
    observer !== null &&
    !boardOverridden &&
    !hasActiveMovementAnimation;
  const reachPrices = React.useMemo(
    () =>
      tabletopReachPrices(tacticalMapProjectionLookup, props.waypoints?.legs),
    [tacticalMapProjectionLookup, props.waypoints?.legs],
  );
  usePausedSvgAnimations(interaction.svgRef, boardOverridden);
  const layerAvailability = useLayerAvailability(objectives, orderedTokens);

  return (
    <BoardProjectionProvider
      interaction={interaction}
      compactTabletop={compactTabletop}
      tokens={tokens}
      moving={movementAnimationsByUnit}
    >
      <div
        className={`relative isolate overflow-clip ${className}`}
        data-testid="hex-map-container"
        data-screen-shake-active={screenShake.isShaking ? 'true' : undefined}
        data-screen-shake-transform={screenShake.transform}
        data-tactical-projection-frame-source={tacticalProjectionFrameSource}
        data-tactical-projection-frame-hex-count={
          tacticalProjectionFrameHexCount
        }
        data-tactical-projection-missing-hexes={
          tacticalProjectionMissingHexKeys.length > 0
            ? tacticalProjectionMissingHexKeys.join('|')
            : undefined
        }
        data-tactical-projection-coverage-status={
          tacticalProjectionMissingHexKeys.length > 0 ? 'partial' : 'complete'
        }
        // The surround paints to the horizon; this dark backdrop only shows
        // before the first measure, never a pale blank band.
        style={{
          backgroundColor: BOARD_SURROUND_BACKDROP,
          ...screenShake.style,
        }}
      >
        {/* Camera gestures move this wrapper with a transform, on its own
          compositor layer while they last, instead of repainting the board
          (useMapInteraction.gesturePreview). The empty sizer svg keeps the
          map's layout exactly as a single in-flow svg had it; the board svg
          over it overscans the viewport by `interaction.overscan` px so a
          gesture shows board, not blank edges, and this container clips it. */}
        <div
          ref={interaction.cameraLayerRef}
          className="relative h-full w-full origin-top-left"
          data-testid="map-camera-layer"
        >
          <svg
            ref={interaction.viewportSizerRef}
            viewBox={interaction.transformedViewBox}
            className="invisible h-full w-full"
            aria-hidden="true"
            data-testid="map-viewport-sizer"
          />
          <svg
            ref={interaction.svgRef}
            viewBox={interaction.renderedViewBox}
            // select-none: a drag would otherwise select hex label text, and
            // the next drag starting on it becomes a native drag-and-drop
            // (pointercancel), which ends the pan after a few pixels.
            className={`h-full w-full touch-manipulation select-none ${BOARD_FOCUS_RING_CLASS} ${areaVisible ? sightStyles.planningSight : ''}`}
            style={{
              ...boardSvgStyle(interaction.overscan, interaction.viewportSize),
              visibility: boardOverridden ? 'hidden' : undefined,
            }}
            aria-hidden={boardOverridden ? true : undefined}
            // Wheel + touchmove are intentionally NOT bound as React props:
            // React attaches those listeners passively at the root, so
            // `preventDefault()` could never cancel page scrolling. The
            // hook binds non-passive native listeners on this SVG instead
            // (audit 2026-06-09 G, W5.1a — see useMapInteraction).
            onPointerDown={interaction.handlePointerDown}
            onMouseDown={interaction.handleMouseDown}
            onMouseMove={interaction.handleMouseMove}
            onMouseUp={interaction.handleMouseUp}
            onMouseLeave={interaction.handleMouseLeave}
            onPointerCancel={interaction.handlePointerEnd}
            onLostPointerCapture={interaction.handlePointerEnd}
            {...cursor.gridProps}
            onTouchStart={interaction.handleTouchStart}
            onTouchEnd={interaction.handleTouchEnd}
            onTouchCancel={interaction.handleTouchEnd}
            tabIndex={0}
            aria-label="Tactical map battlefield"
            {...isometricSvgCameraControlAttributes(
              isIsometricView || Boolean(interaction.tabletop),
            )}
            data-testid="hex-grid"
          >
            <TerrainPatternDefs />
            <defs>
              <TerrainSymbolDefs />
              <TabletopDefs />
            </defs>
            <g
              data-testid="map-projection-layer"
              data-projection-mode={interaction.projectionMode}
              data-isometric-rotation-step={interaction.isometricRotationStep}
              data-tactical-projection-frame-source={
                tacticalProjectionFrameSource
              }
              data-tactical-projection-frame-hex-count={
                tacticalProjectionFrameHexCount
              }
              data-tactical-projection-missing-hexes={
                tacticalProjectionMissingHexKeys.length > 0
                  ? tacticalProjectionMissingHexKeys.join('|')
                  : undefined
              }
              data-tactical-projection-coverage-status={
                tacticalProjectionMissingHexKeys.length > 0
                  ? 'partial'
                  : 'complete'
              }
              transform={projectionTransform}
            >
              <MapSurround
                hexes={hexes}
                terrainLookup={terrainLookup}
                viewBox={interaction.renderedViewBox}
              />
              {isIsometricView ? (
                <IsometricSceneLayer
                  items={isometricSceneItems}
                  renderHexCell={renderHexCell}
                  occlusionInfoByUnit={isometricTerrainOcclusionInfoByUnit}
                  occlusionInfosByUnit={isometricTerrainOcclusionInfosByUnit}
                  movementAnimationsByUnit={movementAnimationsByUnit}
                  events={events}
                  tokens={tokens}
                  onTokenClick={handleTokenClick}
                  onTokenDoubleClick={handleTokenDoubleClick}
                  isometricOcclusionUnitIds={isometricOcclusionUnitIds}
                  tacticalMapProjectionLookup={tacticalMapProjectionLookup}
                  combatProjectionValidTargetUnitIds={
                    combatProjectionValidTargetUnitIds
                  }
                />
              ) : (
                <g>{renderedHexes.map(renderHexCell)}</g>
              )}

              <MapSightLayers
                board={board}
                options={props}
                observer={observer}
                plannedHex={plannedHex}
                areaVisible={areaVisible}
                compactTabletop={compactTabletop}
              />

              <TerrainOverlayLayers
                interaction={interaction}
                hexes={hexes}
                terrainLookup={terrainLookup}
                tacticalMapProjectionLookup={tacticalMapProjectionLookup}
              />

              {props.svgOverlayChildren}
              {compactTabletop && !areaVisible && (
                <TabletopMovementPrices
                  hexes={renderedHexes}
                  tacticalMapProjectionLookup={reachPrices}
                  destination={destination}
                  hoveredHex={
                    props.hoverMpCost === undefined ? null : hoveredHex
                  }
                  hoverMpCost={props.hoverMpCost}
                />
              )}

              <OptionalLayers
                layerState={interaction.layerState}
                objectives={objectives}
                tokens={tokens}
                orderedTokens={orderedTokens}
                friendlySide={friendlySide}
              />

              {!isIsometricView && (
                <UnitTokensLayer
                  orderedTokens={orderedTokens}
                  movementAnimationsByUnit={movementAnimationsByUnit}
                  events={events}
                  tokens={tokens}
                  onTokenClick={handleTokenClick}
                  onTokenDoubleClick={handleTokenDoubleClick}
                  isIsometricView={isIsometricView}
                  isometricOcclusionUnitIds={isometricOcclusionUnitIds}
                  combatProjectionValidTargetUnitIds={
                    combatProjectionValidTargetUnitIds
                  }
                  isometricOcclusionInfoByUnit={
                    isometricTerrainOcclusionInfoByUnit
                  }
                  tacticalMapProjectionLookup={tacticalMapProjectionLookup}
                />
              )}

              <PersistentEffectsLayer tokens={tokens} events={events}>
                <AttackEffectsLayer
                  events={events}
                  tokens={tokens}
                  mapId={mapId}
                />
                {props.effectSvgChildren}
              </PersistentEffectsLayer>
              {cursor.mark}
              <MapHeadingPlates
                viewerSide={props.spectator ? null : friendlySide}
                controlInsets={interaction.controlInsets}
                waypoints={props.waypoints}
                tokens={tokens}
                moving={movementAnimationsByUnit}
                targetUnitId={props.targetUnitId}
                movementLookup={reachPrices}
                publishFootprints={props.foregroundFootprints}
              >
                {destination && (
                  <WaypointMarker
                    hex={destination}
                    isLast
                    facing={props.draftFacing}
                  />
                )}
                {props.foregroundSvgChildren}
              </MapHeadingPlates>
            </g>
          </svg>
        </div>
        {boardOverride?.({
          validTargetUnitIds: combatProjectionValidTargetUnitIds,
        })}

        <div className="sr-only" aria-live="polite">
          {screenShake.liveMessage}
          {cursor.announcement}
        </div>
        {compact ? (
          mpLegend && (
            <BattleOutlet into="legend">
              <MapMovementPointLegend
                {...mpLegend}
                onMovementModeSelect={onMovementModeSelect}
              />
            </BattleOutlet>
          )
        ) : (
          <MapHtmlOverlays
            compactTabletop={compactTabletop}
            tokens={tokens}
            hoverUnreachable={props.hoverUnreachable ?? false}
            hoverUnreachableReason={hoverUnreachableReason}
            hoverMovementInfo={hoverMovementInfo}
            hoverCombatInfo={hoverCombatInfo}
            hoverTerrainInfo={hoverTerrainInfo}
            hoverProjectionInfo={hoverProjectionInfo}
            hoverIsometricOccluderInfo={hoverIsometricOccluderInfo}
            mpLegend={mpLegend}
            onMovementModeSelect={onMovementModeSelect}
          />
        )}
        <MapControls
          edgeControls={props.edgeControls}
          interaction={interaction}
          showDetails={showDetails}
          onToggleDetails={() => setShowDetails((shown) => !shown)}
          view3dToggle={view3dToggle}
          boardOverridden={boardOverridden}
          layerAvailability={layerAvailability}
        />
        {props.overlayChildren}
      </div>
    </BoardProjectionProvider>
  );
}

export default HexMapDisplay;
