import React, { useId, useState } from 'react';

import type { MapView3dToggleState } from './HexMapDisplay.types';
import type { MapInteractionState } from './useMapInteraction';

import {
  LayerNamesIcon,
  ResetViewIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './HexMapDisplay.controlIcons';
import {
  controlButtonClass,
  TOOLBAR_CAMERA_GROUP_CLASS,
  TOOLBAR_GROUP_CLASS,
  TOOLBAR_ICON_GROUP_CLASS,
  TOOLBAR_PANEL_CLASS,
  TOOLBAR_SCROLL_STRIP_CLASS,
  ToolbarDivider,
} from './HexMapDisplay.controlParts';
import { LAYER_TOGGLES, LayerToggle } from './HexMapDisplay.layerToggles';
import { supportsCameraRotation } from './HexMapDisplay.projectionControls';
import {
  OverriddenBoardControls,
  View3dToggleButton,
} from './HexMapDisplay.view3dControls';
import {
  CameraRotationControls,
  LegacyProjectionToggle,
  TabletopViewButton,
} from './HexMapDisplay.viewControls';
import { isIsometricProjection } from './projection';

/**
 * Toolbar zoom step. Clamping stays with `zoomBy`, which shares the camera
 * spec's limits with the keys, wheel and pinch, so switching inputs at a
 * limit never steps the wrong way.
 */
const TOOLBAR_ZOOM_STEP = 1.2;

interface MapControlsProps {
  readonly interaction: MapInteractionState;
  readonly showDetails: boolean;
  readonly onToggleDetails: () => void;
  readonly view3dToggle?: MapView3dToggleState;
  /**
   * Another board (the Orbit 3D inspection) replaces the SVG board on
   * screen. Every control here except the Orbit toggle acts on the hidden
   * SVG board, so only the toggle, a hint and a way back to Tabletop render.
   */
  readonly boardOverridden?: boolean;
}

export function MapControls({
  interaction,
  showDetails,
  onToggleDetails,
  view3dToggle,
  boardOverridden = false,
}: MapControlsProps): React.ReactElement {
  const [showLayerNames, setShowLayerNames] = useState(false);
  const layersId = useId();

  if (boardOverridden) {
    return (
      <OverriddenBoardControls
        view3dToggle={view3dToggle}
        onReturnToTabletop={() => {
          interaction.setProjectionMode('tabletop');
          view3dToggle?.onToggle();
        }}
      />
    );
  }

  const mode = interaction.projectionMode;
  const detailTone = showDetails ? 'layer-active' : 'idle';
  const showRotation =
    isIsometricProjection(mode) || supportsCameraRotation(mode);

  return (
    <div
      // z-10: overlays later in the DOM (the minimap, rendered from
      // overlayChildren) must never take this toolbar's clicks; the minimap
      // also yields outright when its box would meet this one.
      className={TOOLBAR_PANEL_CLASS}
      role="group"
      aria-label="Map view controls"
      data-testid="zoom-controls"
      data-map-fit-inset
    >
      <div
        // Phones: the view and layer groups scroll sideways inside the row
        // while the camera group (turns, zoom, reset) stays put, so a camera
        // turn is never clipped out of reach. lg: they stack in the column.
        className={TOOLBAR_SCROLL_STRIP_CLASS}
        data-testid="overlay-toggles"
      >
        <div role="group" aria-label="View" className={TOOLBAR_GROUP_CLASS}>
          <TabletopViewButton interaction={interaction} />
          <LegacyProjectionToggle
            interaction={interaction}
            spanRow={!view3dToggle}
          />
          {view3dToggle && <View3dToggleButton toggle={view3dToggle} />}
        </div>
        <ToolbarDivider />
        <div
          id={layersId}
          role="group"
          aria-label="Map layers"
          className={
            showLayerNames ? TOOLBAR_GROUP_CLASS : TOOLBAR_ICON_GROUP_CLASS
          }
          data-layer-names={showLayerNames ? 'shown' : 'hidden'}
        >
          {LAYER_TOGGLES.map((spec) => (
            <LayerToggle
              key={spec.testId}
              spec={spec}
              interaction={interaction}
              showName={showLayerNames}
            />
          ))}
          <button
            type="button"
            onClick={() => setShowLayerNames((shown) => !shown)}
            className={controlButtonClass(
              'idle',
              `text-tactical-text-muted ${showLayerNames ? 'lg:col-span-2 lg:justify-start' : ''}`,
            )}
            title={showLayerNames ? 'Hide layer names' : 'Show layer names'}
            aria-label={
              showLayerNames ? 'Hide layer names' : 'Show layer names'
            }
            aria-expanded={showLayerNames}
            aria-controls={layersId}
            data-testid="overlay-labels-toggle"
            data-control-tone="idle"
          >
            <LayerNamesIcon />
            {showLayerNames && (
              <span className="whitespace-nowrap" aria-hidden="true">
                Hide names
              </span>
            )}
          </button>
          {mode === 'tabletop' && (
            <button
              type="button"
              onClick={onToggleDetails}
              className={controlButtonClass(detailTone, 'lg:col-span-full')}
              title={
                showDetails
                  ? 'Use concise map labels and hovers'
                  : 'Show full map costs and rules on hover'
              }
              aria-label="Map details"
              aria-pressed={showDetails}
              data-testid="tabletop-details-toggle"
              data-control-tone={detailTone}
            >
              Details
            </button>
          )}
        </div>
      </div>
      <ToolbarDivider />
      <div
        role="group"
        aria-label="Camera"
        className={TOOLBAR_CAMERA_GROUP_CLASS}
      >
        {showRotation && <CameraRotationControls interaction={interaction} />}
        <button
          type="button"
          onClick={() => interaction.zoomBy(TOOLBAR_ZOOM_STEP)}
          className={controlButtonClass('idle')}
          title="Zoom in"
          aria-label="Zoom in"
          data-testid="zoom-in-btn"
          data-control-tone="idle"
        >
          <ZoomInIcon />
        </button>
        <button
          type="button"
          onClick={() => interaction.zoomBy(1 / TOOLBAR_ZOOM_STEP)}
          className={controlButtonClass('idle')}
          title="Zoom out"
          aria-label="Zoom out"
          data-testid="zoom-out-btn"
          data-control-tone="idle"
        >
          <ZoomOutIcon />
        </button>
        <button
          type="button"
          onClick={interaction.resetView}
          className={controlButtonClass('idle')}
          title="Reset view"
          aria-label="Reset map view"
          data-testid="reset-view-btn"
          data-control-tone="idle"
        >
          <ResetViewIcon />
        </button>
      </div>
    </div>
  );
}
