import React from 'react';

import type { MapLayerId, MapProjectionMode } from '@/types/gameplay';

import type { MapView3dToggleState } from './HexMapDisplay.types';
import type { MapInteractionState } from './useMapInteraction';

import {
  CoverIcon,
  ElevationIcon,
  FiringArcIcon,
  IsometricIcon,
  LosIcon,
  MovementIcon,
  ResetViewIcon,
  RotateLeftIcon,
  RotateRightIcon,
  TopDownIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './HexMapDisplay.controlIcons';
import {
  formatIsometricCameraControlLabel,
  formatIsometricRotationDegrees,
  formatProjectionModeControlLabel,
  isometricCameraControlAttributes,
  projectionModeControlAttributes,
} from './HexMapDisplay.projectionControls';
import {
  OverriddenBoardControls,
  View3dToggleButton,
} from './HexMapDisplay.view3dControls';
import { isIsometricProjection } from './projection';

interface MapControlsProps {
  readonly interaction: MapInteractionState;
  readonly view3dToggle?: MapView3dToggleState;
  /**
   * Another board (the 3D view) replaces the SVG board on screen. Every
   * control here except the 3D View toggle acts on the hidden SVG board, so
   * only the toggle and a hint render.
   */
  readonly boardOverridden?: boolean;
}

type OverlayToggleProjectionChannel =
  | 'movement'
  | 'terrain-elevation'
  | 'cover'
  | 'firing-arc'
  | 'line-of-sight';

type OverlayToggleRulesSurface =
  | 'movement-cost'
  | 'terrain-elevation'
  | 'cover-level'
  | 'firing-arc'
  | 'line-of-sight';

function layerToggleProjectionAttributes(
  interaction: MapInteractionState,
  id: MapLayerId,
  projectionChannel: OverlayToggleProjectionChannel,
  rulesSurface: OverlayToggleRulesSurface,
): {
  readonly 'data-map-layer-id': MapLayerId;
  readonly 'data-map-layer-visible': 'true' | 'false';
  readonly 'data-map-layer-locked': 'true' | 'false';
  readonly 'data-map-layer-intensity': number;
  readonly 'data-map-layer-projection-source': 'shared-tactical-map-projection';
  readonly 'data-map-layer-projection-channel': OverlayToggleProjectionChannel;
  readonly 'data-map-layer-rules-surface': OverlayToggleRulesSurface;
} {
  const layer = interaction.layerState[id];
  return {
    'data-map-layer-id': layer.id,
    'data-map-layer-visible': layer.visible ? 'true' : 'false',
    'data-map-layer-locked': layer.locked ? 'true' : 'false',
    'data-map-layer-intensity': layer.intensity,
    'data-map-layer-projection-source': 'shared-tactical-map-projection',
    'data-map-layer-projection-channel': projectionChannel,
    'data-map-layer-rules-surface': rulesSurface,
  };
}

function formatLayerToggleLabel(
  actionLabel: string,
  visible: boolean,
  projectionChannel: OverlayToggleProjectionChannel,
  rulesSurface: OverlayToggleRulesSurface,
): string {
  return [
    actionLabel,
    visible ? 'visible' : 'hidden',
    `projection channel ${projectionChannel}`,
    `rules surface ${rulesSurface}`,
  ].join('; ');
}

export function MapControls({
  interaction,
  view3dToggle,
  boardOverridden = false,
}: MapControlsProps): React.ReactElement {
  if (boardOverridden) {
    return <OverriddenBoardControls view3dToggle={view3dToggle} />;
  }

  const isIsometric = isIsometricProjection(interaction.projectionMode);
  const isometricRotationDegrees = formatIsometricRotationDegrees(
    interaction.isometricRotationStep,
  );
  const targetProjectionMode: MapProjectionMode = isIsometric
    ? 'topDown'
    : 'isometric2d';

  return (
    <div
      // z-10: the minimap overlay (200x200, top-right) renders AFTER this
      // cluster in the DOM (HexMapDisplay renders overlayChildren last), so
      // in short map panels (e.g. 1280x720) its translucent container used
      // to paint over — and intercept pointer events for — the top of this
      // column, making zoom-in unclickable (e2e triage RC12). Interactive
      // buttons must stack above the glanceable overlay where they collide.
      // lg max-height: the cluster never grows past the map's top edge (in
      // short map panels, e.g. the 1280x720 Movement phase, it used to rise
      // under the morale band, which then took its top row's clicks). The
      // toggle column is stretched to that cap and wraps its overflow into a
      // second column to its left (wrap-reverse), top-aligned.
      className="absolute right-2 bottom-2 left-2 z-10 flex gap-2 lg:right-4 lg:left-auto lg:max-h-[calc(100%-1rem)]"
      data-testid="zoom-controls"
    >
      <div
        className="flex min-w-0 flex-1 gap-1 overflow-x-auto pb-1 lg:flex-none lg:flex-col lg:flex-wrap-reverse lg:content-start lg:overflow-visible lg:pb-0"
        data-testid="overlay-toggles"
      >
        <button
          type="button"
          onClick={() =>
            interaction.setProjectionMode((mode) =>
              mode === 'topDown' ? 'isometric2d' : 'topDown',
            )
          }
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            isIsometric
              ? 'bg-accent text-on-accent hover:bg-accent-hover'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle isometric 2.5D view"
          aria-label={formatProjectionModeControlLabel(
            interaction.projectionMode,
            targetProjectionMode,
          )}
          aria-pressed={isIsometric}
          data-testid="projection-toggle"
          {...projectionModeControlAttributes({
            currentMode: interaction.projectionMode,
            targetMode: targetProjectionMode,
            rotationStep: interaction.isometricRotationStep,
          })}
        >
          {interaction.projectionMode === 'topDown' ? (
            <IsometricIcon />
          ) : (
            <TopDownIcon />
          )}
        </button>
        {view3dToggle && <View3dToggleButton toggle={view3dToggle} />}
        {isIsometric && (
          <div
            className="flex flex-shrink-0 items-center gap-1"
            data-testid="isometric-rotation-controls"
          >
            <div
              className="bg-surface-deep/85 text-text-theme-primary pointer-events-none hidden rounded px-2 py-1 text-[10px] font-semibold shadow lg:block"
              aria-label={`Isometric camera heading ${isometricRotationDegrees} degrees`}
              data-testid="isometric-rotation-heading"
              data-isometric-rotation-step={interaction.isometricRotationStep}
              data-isometric-rotation-degrees={isometricRotationDegrees}
            >
              View {isometricRotationDegrees} deg
            </div>
            <button
              type="button"
              onClick={interaction.rotateIsometricLeft}
              className="bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow"
              title="Rotate isometric camera left"
              aria-label={formatIsometricCameraControlLabel(
                'left',
                interaction.isometricRotationStep,
              )}
              data-testid="projection-rotate-left"
              {...isometricCameraControlAttributes(
                interaction.isometricRotationStep,
                'left',
              )}
            >
              <RotateLeftIcon />
            </button>
            <button
              type="button"
              onClick={interaction.rotateIsometricRight}
              className="bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow"
              title="Rotate isometric camera right"
              aria-label={formatIsometricCameraControlLabel(
                'right',
                interaction.isometricRotationStep,
              )}
              data-testid="projection-rotate-right"
              {...isometricCameraControlAttributes(
                interaction.isometricRotationStep,
                'right',
              )}
            >
              <RotateRightIcon />
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => interaction.setShowMovementOverlay((v) => !v)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            interaction.showMovementOverlay
              ? 'bg-blue-600 text-white hover:bg-blue-700'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle movement cost overlay"
          aria-label={formatLayerToggleLabel(
            'Toggle movement cost overlay',
            interaction.showMovementOverlay,
            'movement',
            'movement-cost',
          )}
          aria-pressed={interaction.showMovementOverlay}
          data-testid="overlay-toggle-movement"
          {...layerToggleProjectionAttributes(
            interaction,
            'movement',
            'movement',
            'movement-cost',
          )}
        >
          <MovementIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.setShowElevationBadges((v) => !v)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            interaction.showElevationBadges
              ? 'bg-sky-600 text-white hover:bg-sky-700'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle terrain elevation badges"
          aria-label={formatLayerToggleLabel(
            'Toggle terrain elevation badges',
            interaction.showElevationBadges,
            'terrain-elevation',
            'terrain-elevation',
          )}
          aria-pressed={interaction.showElevationBadges}
          data-testid="overlay-toggle-elevation"
          {...layerToggleProjectionAttributes(
            interaction,
            'elevation',
            'terrain-elevation',
            'terrain-elevation',
          )}
        >
          <ElevationIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.setShowCoverOverlay((v) => !v)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            interaction.showCoverOverlay
              ? 'bg-green-600 text-white hover:bg-green-700'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle cover level overlay"
          aria-label={formatLayerToggleLabel(
            'Toggle cover level overlay',
            interaction.showCoverOverlay,
            'cover',
            'cover-level',
          )}
          aria-pressed={interaction.showCoverOverlay}
          data-testid="overlay-toggle-cover"
          {...layerToggleProjectionAttributes(
            interaction,
            'cover',
            'cover',
            'cover-level',
          )}
        >
          <CoverIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.setShowFiringArcOverlay((v) => !v)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            interaction.showFiringArcOverlay
              ? 'bg-rose-600 text-white hover:bg-rose-700'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle firing arc overlay"
          aria-label={formatLayerToggleLabel(
            'Toggle firing arc overlay',
            interaction.showFiringArcOverlay,
            'firing-arc',
            'firing-arc',
          )}
          aria-pressed={interaction.showFiringArcOverlay}
          data-testid="overlay-toggle-arcs"
          {...layerToggleProjectionAttributes(
            interaction,
            'firingArcs',
            'firing-arc',
            'firing-arc',
          )}
        >
          <FiringArcIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.setShowLOSOverlay((v) => !v)}
          className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 text-xs font-medium shadow transition-colors ${
            interaction.showLOSOverlay
              ? 'bg-amber-600 text-white hover:bg-amber-700'
              : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
          }`}
          title="Toggle LOS overlay"
          aria-label={formatLayerToggleLabel(
            'Toggle line-of-sight overlay',
            interaction.showLOSOverlay,
            'line-of-sight',
            'line-of-sight',
          )}
          aria-pressed={interaction.showLOSOverlay}
          data-testid="overlay-toggle-los"
          {...layerToggleProjectionAttributes(
            interaction,
            'los',
            'line-of-sight',
            'line-of-sight',
          )}
        >
          <LosIcon />
        </button>
      </div>
      <div className="flex flex-row gap-1 lg:flex-col">
        <button
          type="button"
          onClick={() => interaction.setZoom((z) => Math.min(3, z * 1.2))}
          className="bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 shadow"
          title="Zoom in"
          aria-label="Zoom in"
          data-testid="zoom-in-btn"
        >
          <ZoomInIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.setZoom((z) => Math.max(0.5, z / 1.2))}
          className="bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 shadow"
          title="Zoom out"
          aria-label="Zoom out"
          data-testid="zoom-out-btn"
        >
          <ZoomOutIcon />
        </button>
        <button
          type="button"
          onClick={() => {
            interaction.setZoom(1);
            interaction.setPan({ x: 0, y: 0 });
            interaction.setIsometricRotationStep(0);
          }}
          className="bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-[44px] min-w-[44px] items-center justify-center rounded p-2 shadow"
          title="Reset view"
          aria-label="Reset map view"
          data-testid="reset-view-btn"
        >
          <ResetViewIcon />
        </button>
      </div>
    </div>
  );
}
