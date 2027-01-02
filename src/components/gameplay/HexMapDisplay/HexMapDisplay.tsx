import React from 'react';

import { AttackEffectsLayer } from '@/components/gameplay/effects/AttackEffectsLayer';
import {
  DrawnLogContext,
  useDrawnLog,
  useRecordDrawn,
} from '@/components/gameplay/effects/pastEvents';
import { PersistentEffectsLayer } from '@/components/gameplay/effects/PersistentEffectsLayer';
import { WaypointMarker } from '@/components/gameplay/overlays/WaypointLayer';
import { TerrainSymbolDefs } from '@/components/gameplay/terrain/TerrainSymbolDefs';
import { GameSide } from '@/types/gameplay';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { BattleViewer, useBattleViewer } from '../battleSidesContext';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { DamagePlayheadContext, useDamageMode } from '../DamageFloater';
import { isTokenVisibleToViewer } from '../fogVisibility';
import sightStyles from '../overlays/LineOfSightArea.module.css';
import { useMapDirections } from './BoardDirections';
import { useHexesInView } from './hexesInView';
import { BOARD_SURROUND_BACKDROP } from './HexMapDisplay.boardSurroundLayer';
import {
  BOARD_FOCUS_RING_CLASS,
  BoardSvg,
  boardSvgStyle,
  usePausedSvgAnimations,
} from './HexMapDisplay.boardSvg';
import { MapControls } from './HexMapDisplay.controls';
import { IsometricSceneLayer } from './HexMapDisplay.isometricSceneLayer';
import {
  TerrainOverlayLayers,
  UnitTokensLayer,
  withSceneCover,
} from './HexMapDisplay.layers';
import { MapLegends } from './HexMapDisplay.legends';
import {
  OptionalLayers,
  useLayerAvailability,
} from './HexMapDisplay.optionalLayers';
import {
  hasMapDetails,
  isometricSvgCameraControlAttributes,
} from './HexMapDisplay.projectionControls';
import {
  CompactMovementPrices,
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
import { OrbitReadings } from './OrbitReadings';
import { TerrainPatternDefs } from './Overlays.patternDefs';
import {
  BoardProjectionProvider,
  ElevationOriginContext,
} from './TabletopContext';
import { type MapPick, useMapMenuTrigger } from './useMapMenuTrigger';
import { useTabletopCursor } from './useTabletopCursor';

export type { HexMapDisplayProps } from './HexMapDisplay.types';

/** The map, with its record of the events it has already drawn. */
export function HexMapDisplay(props: HexMapDisplayProps): React.ReactElement {
  const viewer = useBattleViewer();
  const playheadId = React.useContext(DamagePlayheadContext);
  const { log, events, recordDrawn } = useDrawnLog(
    props.mapId,
    props.events,
    playheadId,
  );
  return (
    <DrawnLogContext.Provider value={log}>
      <BattleViewer.Provider
        value={props.spectator ? null : (props.friendlySide ?? viewer)}
      >
        <HexMapBoard {...props} events={events} onDrawn={recordDrawn} />
      </BattleViewer.Provider>
    </DrawnLogContext.Provider>
  );
}

function HexMapBoard(
  props: HexMapDisplayProps & { readonly onDrawn: () => void },
): React.ReactElement {
  const viewer = useBattleViewer();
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
  const watching =
    useDamageMode().watching || props.spectator || compact?.spectating;
  const boardOverridden = boardOverride != null;
  const board = useHexMapDisplayState(props);
  const cursor = useTabletopCursor(board, props, boardOverridden);
  const menuTrigger = useMapMenuTrigger({
    tokens: board.tokens,
    cursorHex: cursor.hex,
    onMapMenu: props.onMapMenu,
  });
  const pickRef = React.useRef<MapPick>(null);
  const overrideMenuTrigger = useMapMenuTrigger({
    tokens: board.tokens,
    cursorHex: cursor.hex,
    onMapMenu: props.onMapMenu,
    pick: pickRef,
  });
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
    isometricTerrainOcclusionInfosByUnit,
    isometricOcclusionUnitIds,
    combatProjectionValidTargetUnitIds,
    isometricSceneItems,
    hoveredHex,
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
  useRecordDrawn(interaction.framed, props.onDrawn);
  useMapDirections(
    interaction.projectionMode,
    interaction.isometricRotationStep,
    boardOverridden,
  );
  const [showDetails, setShowDetails] = React.useState(false);
  const compactLabels =
    !showDetails && hasMapDetails(interaction.projectionMode, !!compact);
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
    !hasActiveMovementAnimation;
  const reachPrices = React.useMemo(
    () =>
      tabletopReachPrices(tacticalMapProjectionLookup, props.waypoints?.legs),
    [tacticalMapProjectionLookup, props.waypoints?.legs],
  );
  const hexesInView = useHexesInView(
    renderedHexes,
    interaction,
    hoveredHex,
    tokens,
    isIsometricView,
  );
  // The largest layer by far. The same element for the same cells lets a
  // redraw of the names, the camera or the page pass over all of them at once.
  const hexLayer = React.useMemo(
    () => !isIsometricView && <g>{hexesInView.map(renderHexCell)}</g>,
    [isIsometricView, hexesInView, renderHexCell],
  );
  usePausedSvgAnimations(interaction.svgRef, boardOverridden);
  const layerAvailability = useLayerAvailability(
    objectives,
    orderedTokens,
    props.mission,
  );
  // The guide has no movement panel. Keep a planner's controls on the board.
  const keyInView = props.edgeControls === 'guided' && !compact && !mpLegend;
  const legends = (
    <MapLegends
      boardOverridden={boardOverridden}
      mpLegend={mpLegend}
      onMovementModeSelect={onMovementModeSelect}
      svgRef={interaction.svgRef}
      framed={interaction.framed}
      viewportWidth={interaction.viewportSize?.width}
      inView={keyInView}
    />
  );

  const sightLayers = (
    <MapSightLayers
      board={board}
      options={props}
      observer={observer}
      plannedHex={plannedHex}
      areaVisible={areaVisible}
      compactTabletop={compactLabels}
    />
  );
  const optionalLayers = (
    <OptionalLayers
      orbit={boardOverridden}
      layerState={interaction.layerState}
      objectives={objectives}
      tokens={tokens}
      orderedTokens={orderedTokens}
      friendlySide={friendlySide}
      minefields={props.combatState?.minefields}
      mission={props.mission}
      size={props.size}
      spectator={props.spectator}
      hexTerrain={props.hexTerrain}
    />
  );

  // Stamped on both the container and the projection layer.
  const frameAttributes = {
    'data-tactical-projection-frame-source': tacticalProjectionFrameSource,
    'data-tactical-projection-frame-hex-count': tacticalProjectionFrameHexCount,
    'data-tactical-projection-missing-hexes':
      tacticalProjectionMissingHexKeys.length > 0
        ? tacticalProjectionMissingHexKeys.join('|')
        : undefined,
    'data-tactical-projection-coverage-status':
      tacticalProjectionMissingHexKeys.length > 0 ? 'partial' : 'complete',
  };

  return (
    <BoardProjectionProvider
      interaction={interaction}
      compactTabletop={compactLabels}
      watching={watching}
      tokens={tokens}
      moving={movementAnimationsByUnit}
      movementBands={props.movementBands}
      movementTraces={props.movementTraces}
    >
      <div
        className={`relative isolate overflow-clip ${className}`}
        data-testid="hex-map-container"
        data-screen-shake-active={screenShake.isShaking ? 'true' : undefined}
        data-screen-shake-transform={screenShake.transform}
        {...frameAttributes}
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
          {...menuTrigger}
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
          <BoardSvg
            framed={interaction.framed}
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
              {...frameAttributes}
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
                  renderHexCell={withSceneCover(renderHexCell, board)}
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
                <ElevationOriginContext.Provider value={board.elevationOrigin}>
                  {hexLayer}
                </ElevationOriginContext.Provider>
              )}

              {!boardOverridden && sightLayers}

              <TerrainOverlayLayers
                interaction={interaction}
                hexes={hexes}
                terrainLookup={terrainLookup}
                tacticalMapProjectionLookup={tacticalMapProjectionLookup}
              />

              {!boardOverridden && props.svgOverlayChildren}
              <MapHeadingPlates
                renderUnderlay={(replaced) => (
                  <>
                    {compactLabels && !areaVisible && (
                      <CompactMovementPrices
                        replaced={replaced}
                        hexes={renderedHexes}
                        tacticalMapProjectionLookup={reachPrices}
                        destination={destination}
                        traces={props.movementTraces}
                        hoveredHex={
                          props.hoverMpCost === undefined ? null : hoveredHex
                        }
                        hoverMpCost={props.hoverMpCost}
                      />
                    )}

                    {!boardOverridden && optionalLayers}

                    <PersistentEffectsLayer
                      tokens={tokens}
                      events={events}
                      units={
                        isIsometricView
                          ? undefined
                          : (wreckage, wreckIds) => (
                              <UnitTokensLayer
                                wreckage={wreckage}
                                wreckIds={wreckIds}
                                orderedTokens={orderedTokens}
                                movementAnimationsByUnit={
                                  movementAnimationsByUnit
                                }
                                events={events}
                                tokens={tokens}
                                onTokenClick={handleTokenClick}
                                onTokenDoubleClick={handleTokenDoubleClick}
                                isIsometricView={isIsometricView}
                                isometricOcclusionUnitIds={
                                  isometricOcclusionUnitIds
                                }
                                combatProjectionValidTargetUnitIds={
                                  combatProjectionValidTargetUnitIds
                                }
                                tacticalMapProjectionLookup={
                                  tacticalMapProjectionLookup
                                }
                              />
                            )
                      }
                    >
                      <AttackEffectsLayer
                        events={events}
                        tokens={tokens}
                        mapId={mapId}
                      />
                      {props.effectSvgChildren}
                    </PersistentEffectsLayer>
                    {!boardOverridden && cursor.mark}
                  </>
                )}
                viewerSide={viewer}
                controlInsets={interaction.controlInsets}
                waypoints={
                  props.waypoints && {
                    ...props.waypoints,
                    zoom: interaction.zoom,
                  }
                }
                traces={props.movementTraces}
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
                {!boardOverridden && props.foregroundSvgChildren}
              </MapHeadingPlates>
            </g>
          </BoardSvg>
        </div>
        {boardOverride && (
          <div ref={board.overrideRef} className="contents">
            {boardOverride({
              validTargetUnitIds: combatProjectionValidTargetUnitIds,
              marks: (
                <>
                  {sightLayers}
                  {props.svgOverlayChildren}
                  <OrbitReadings
                    hexTerrain={props.hexTerrain}
                    tokens={tokens}
                  />
                  {optionalLayers}
                  {cursor.mark}
                  {props.foregroundSvgChildren}
                </>
              ),
              cursor,
              menuTrigger: overrideMenuTrigger,
              pickRef,
              onHexHover: board.handleHexHover,
              onHexClick: board.handleHexClick,
            })}
          </div>
        )}

        <div className="sr-only" aria-live="polite">
          {screenShake.liveMessage}
          {cursor.announcement}
        </div>
        {!compact && (
          <MapHtmlOverlays
            compactTabletop={compactLabels}
            tokens={tokens}
            movementUsed={props.movementUsed}
            hoverUnreachable={props.hoverUnreachable ?? false}
            hoverMovementInfo={hoverMovementInfo}
            hoverCombatInfo={hoverCombatInfo}
            hoverTerrainInfo={hoverTerrainInfo}
            hoverProjectionInfo={hoverProjectionInfo}
            hoverIsometricOccluderInfo={hoverIsometricOccluderInfo}
          />
        )}
        {!keyInView && legends}
        <MapControls
          edgeControls={props.edgeControls}
          viewKey={keyInView ? legends : undefined}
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
