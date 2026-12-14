import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IUnitGameState } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay/HexGridInterfaces';

import { AttackEffectsLayer } from '@/components/gameplay/effects/AttackEffectsLayer';
import { PersistentEffectsLayer } from '@/components/gameplay/effects/PersistentEffectsLayer';
import { viewerKnownUnits } from '@/components/gameplay/fogVisibility';
import { FiringArcOverlay } from '@/components/gameplay/overlays/FiringArcOverlay';
import { LineOfSightOverlay } from '@/components/gameplay/overlays/LineOfSightOverlay';
import { TerrainSymbolDefs } from '@/components/gameplay/terrain/TerrainSymbolDefs';
import { GameSide } from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  resolveOccupiedLineOfSightContext,
  type IOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';

import type { HexMapDisplayProps } from './HexMapDisplay.types';

import { MapControls } from './HexMapDisplay.controls';
import { IsometricSceneLayer } from './HexMapDisplay.isometricSceneLayer';
import {
  ObjectiveMarkersLayer,
  SensorRingsLayer,
  TerrainOverlayLayers,
  UnitTokensLayer,
} from './HexMapDisplay.layers';
import { isometricSvgCameraControlAttributes } from './HexMapDisplay.projectionControls';
import { useHexMapDisplayState } from './HexMapDisplay.state';
import { MapHtmlOverlays } from './HexMapDisplay.tooltips';
import { TerrainPatternDefs } from './Overlays';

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

interface IHoverLosContext {
  readonly context: IOccupiedLineOfSightContext;
  readonly units: Readonly<Record<string, IUnitGameState>>;
}

/** One occupied LOS context per board state (grid, known units, rules). */
function useHoverLosContext(
  combatState: HexMapDisplayProps['combatState'],
  tokens: readonly IUnitToken[],
  grid: IHexGrid,
  optionalRules: readonly string[] | undefined,
): IHoverLosContext | null {
  const units = combatState?.units;
  return React.useMemo(() => {
    if (!units) return null;
    const known = viewerKnownUnits(units, tokens);
    return {
      context: resolveOccupiedLineOfSightContext({
        grid,
        units: known,
        optionalRules,
      }),
      units: known,
    };
  }, [grid, optionalRules, tokens, units]);
}

/** The known unit at the hovered hex, preferring the active target. */
function hoveredLosTargetId(
  known: Readonly<Record<string, IUnitGameState>> | undefined,
  hoveredHex: IHexCoordinate | null,
  preferredId: string | null | undefined,
): string | undefined {
  if (!known || !hoveredHex) return undefined;
  const preferred = preferredId ? known[preferredId] : undefined;
  if (preferred?.position && hexEquals(preferred.position, hoveredHex)) {
    return preferred.id;
  }
  for (const unit of Object.values(known)) {
    if (unit.position && hexEquals(unit.position, hoveredHex)) return unit.id;
  }
  return undefined;
}

export function HexMapDisplay(props: HexMapDisplayProps): React.ReactElement {
  const {
    className = '',
    friendlySide = GameSide.Player,
    mpLegend,
    onMovementModeSelect,
    objectives,
    overlayChildren,
    svgOverlayChildren,
    boardOverride,
    view3dToggle,
  } = props;
  const boardOverridden = boardOverride != null;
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
    hexGrid,
    selectedToken,
    selectedUnitPosition,
    movementAnimationsByUnit,
    orderedTokens,
    hasActiveMovementAnimation,
    isometricTerrainOcclusionInfoByUnit,
    isometricTerrainOcclusionInfosByUnit,
    isometricOcclusionUnitIds,
    combatProjectionValidTargetUnitIds,
    combatRangeLookup,
    isometricSceneItems,
    selectedWeaponMaxRange,
    visibleFiringArcs,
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
  } = useHexMapDisplayState(props);
  usePausedSvgAnimations(interaction.svgRef, boardOverridden);
  const hoverLos = useHoverLosContext(
    props.combatState,
    tokens,
    hexGrid,
    props.optionalRules,
  );
  const losObserverId =
    selectedToken && hoverLos?.units[selectedToken.unitId]
      ? selectedToken.unitId
      : undefined;
  const losTargetId = hoveredLosTargetId(
    hoverLos?.units,
    hoveredHex,
    props.targetUnitId,
  );

  return (
    <div
      className={`relative isolate overflow-hidden bg-slate-100 ${className}`}
      data-testid="hex-map-container"
      data-screen-shake-active={screenShake.isShaking ? 'true' : undefined}
      data-screen-shake-transform={screenShake.transform}
      data-tactical-projection-frame-source={tacticalProjectionFrameSource}
      data-tactical-projection-frame-hex-count={tacticalProjectionFrameHexCount}
      data-tactical-projection-missing-hexes={
        tacticalProjectionMissingHexKeys.length > 0
          ? tacticalProjectionMissingHexKeys.join('|')
          : undefined
      }
      data-tactical-projection-coverage-status={
        tacticalProjectionMissingHexKeys.length > 0 ? 'partial' : 'complete'
      }
      style={screenShake.style}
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
          className={`h-full w-full touch-manipulation select-none ${BOARD_FOCUS_RING_CLASS}`}
          style={
            boardOverridden
              ? {
                  ...boardSvgStyle(
                    interaction.overscan,
                    interaction.viewportSize,
                  ),
                  visibility: 'hidden',
                }
              : boardSvgStyle(interaction.overscan, interaction.viewportSize)
          }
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
          onKeyDown={interaction.handleKeyDown}
          onTouchStart={interaction.handleTouchStart}
          onTouchEnd={interaction.handleTouchEnd}
          onTouchCancel={interaction.handleTouchEnd}
          tabIndex={0}
          aria-label="Tactical map battlefield"
          {...isometricSvgCameraControlAttributes(isIsometricView)}
          data-testid="hex-grid"
        >
          <TerrainPatternDefs />
          <defs>
            <TerrainSymbolDefs />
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

            {interaction.showFiringArcOverlay &&
              selectedToken &&
              selectedToken.side === friendlySide &&
              !hasActiveMovementAnimation && (
                <FiringArcOverlay
                  unit={{
                    coord: selectedToken.position,
                    facing: selectedToken.facing,
                    unitId: selectedToken.unitId,
                  }}
                  hexes={hexes}
                  maxRange={selectedWeaponMaxRange}
                  visibleArcs={visibleFiringArcs}
                  combatProjectionLookup={combatRangeLookup}
                  zoom={interaction.zoom}
                  enabled
                  testId="firing-arc-overlay"
                />
              )}

            {interaction.showLOSOverlay &&
              selectedUnitPosition &&
              hoveredHex &&
              !hasActiveMovementAnimation && (
                <LineOfSightOverlay
                  origin={selectedUnitPosition}
                  target={hoveredHex}
                  grid={hexGrid}
                  optionalRules={props.optionalRules}
                  losContext={hoverLos?.context}
                  losUnits={hoverLos?.units}
                  observerUnitId={losObserverId}
                  targetUnitId={losTargetId}
                  combatProjection={hoverCombatInfo}
                  testId="los-overlay"
                />
              )}

            {svgOverlayChildren}

            {objectives && Object.keys(objectives).length > 0 && (
              <ObjectiveMarkersLayer
                objectives={objectives}
                tokens={tokens}
                friendlySide={friendlySide}
              />
            )}

            <SensorRingsLayer orderedTokens={orderedTokens} />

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
              />
            )}

            <PersistentEffectsLayer tokens={tokens} events={events} />
            <AttackEffectsLayer events={events} tokens={tokens} mapId={mapId} />
            <TerrainOverlayLayers
              interaction={interaction}
              hexes={hexes}
              terrainLookup={terrainLookup}
              tacticalMapProjectionLookup={tacticalMapProjectionLookup}
            />
          </g>
        </svg>
      </div>
      {boardOverride?.({
        validTargetUnitIds: combatProjectionValidTargetUnitIds,
      })}

      <div className="sr-only" aria-live="polite">
        {screenShake.liveMessage}
      </div>
      <MapHtmlOverlays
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
      <MapControls
        interaction={interaction}
        view3dToggle={view3dToggle}
        boardOverridden={boardOverridden}
      />
      {overlayChildren}
    </div>
  );
}

export default HexMapDisplay;
