/**
 * The view group's own controls: the Tabletop play view (first choice) and
 * the legacy top-down / isometric toggle; plus the 60-degree camera rotation
 * shared by the isometric and Tabletop views, with a short compass heading,
 * which the fixed Camera group hosts so phones never scroll it away.
 */
import React from 'react';

import type { MapIsometricRotationStep } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';

import type { MapView3dToggleState } from './HexMapDisplay.types';
import type { MapInteractionState } from './useMapInteraction';

import { useNamedBoard } from './BoardDirections';
import { controlButtonClass } from './HexMapDisplay.controlParts';
import {
  cameraRotationName,
  formatIsometricCameraControlLabel,
  formatIsometricRotationDegrees,
  formatProjectionModeControlLabel,
  isometricCameraControlAttributes,
  legacyProjectionToggleTarget,
  projectionModeControlAttributes,
} from './HexMapDisplay.projectionControls';
import {
  homeHeading,
  isIsometricProjection,
  normalizeRotationStep,
} from './projection';

/** The needle points to what the names of the board call north. */
function CompassNeedle({
  step,
}: {
  readonly step: MapIsometricRotationStep;
}): React.ReactElement {
  const size = useNamedBoard();
  const degrees = formatIsometricRotationDegrees(
    normalizeRotationStep(step - (size ? homeHeading(size) : 0)),
  );
  return (
    <span data-testid="tabletop-compass" data-compass-degrees={degrees}>
      <AppIcon
        name="compass"
        size="inline"
        className="block"
        transform={`rotate(${degrees})`}
      />
    </span>
  );
}

/**
 * The Tabletop play view: first in the group, spans the row. Its name shows
 * from lg up; phones keep it for assistive tech only, leaving room in the
 * row for the fixed camera turns.
 */
export function TabletopViewButton({
  interaction,
}: {
  readonly interaction: MapInteractionState;
}): React.ReactElement {
  const active = interaction.projectionMode === 'tabletop';
  const tone = active ? 'view-active' : 'idle';
  return (
    <button
      type="button"
      onClick={() => interaction.setProjectionMode('tabletop')}
      className={controlButtonClass(
        tone,
        'font-semibold whitespace-nowrap lg:col-span-2',
      )}
      title="Tabletop: 3D play view with every map overlay"
      aria-label="Tabletop"
      aria-pressed={active}
      data-testid="projection-tabletop"
      data-control-tone={tone}
      {...projectionModeControlAttributes({
        currentMode: interaction.projectionMode,
        targetMode: 'tabletop',
        rotationStep: interaction.isometricRotationStep,
      })}
    >
      <AppIcon name="tabletop" />
      <span className="sr-only lg:not-sr-only">Tabletop</span>
    </button>
  );
}

/**
 * The legacy projection toggle (`projection-toggle`): top-down goes to
 * isometric 2.5D, and isometric or Tabletop go back to top-down.
 */
export function LegacyProjectionToggle({
  interaction,
  spanRow,
}: {
  readonly interaction: MapInteractionState;
  readonly spanRow: boolean;
}): React.ReactElement {
  const mode = interaction.projectionMode;
  const isIsometric = isIsometricProjection(mode);
  const target = legacyProjectionToggleTarget(mode);
  const tone = isIsometric ? 'view-active' : 'idle';
  return (
    <button
      type="button"
      onClick={() =>
        interaction.setProjectionMode(legacyProjectionToggleTarget)
      }
      className={controlButtonClass(tone, spanRow ? 'lg:col-span-2' : '')}
      title={
        mode === 'tabletop'
          ? 'Switch to top-down view'
          : 'Toggle isometric 2.5D view'
      }
      aria-label={formatProjectionModeControlLabel(mode, target)}
      aria-pressed={isIsometric}
      data-testid="projection-toggle"
      data-control-tone={tone}
      {...projectionModeControlAttributes({
        currentMode: mode,
        targetMode: target,
        rotationStep: interaction.isometricRotationStep,
      })}
    >
      {mode === 'topDown' ? (
        <AppIcon name="isometric" />
      ) : (
        <AppIcon name="top-down" />
      )}
    </button>
  );
}

/** Rotate buttons and heading for a view whose camera turns in 60° steps. */
export function CameraRotationControls({
  interaction,
}: {
  readonly interaction: MapInteractionState;
}): React.ReactElement {
  const mode = interaction.projectionMode;
  const tabletop = mode === 'tabletop';
  const camera = cameraRotationName(mode);
  const cameraTitle = tabletop ? 'Tabletop' : 'Isometric';
  const step = interaction.isometricRotationStep;
  const degrees = formatIsometricRotationDegrees(step);
  return (
    <div
      className="flex shrink-0 items-center gap-0 lg:col-span-full lg:grid lg:grid-cols-2 lg:gap-0.5"
      data-testid="isometric-rotation-controls"
      data-camera-rotation-view={camera}
    >
      <div
        // Phones under 360px drop the compass so both turns, zoom and reset
        // fit beside one whole scroll-strip control; the turn buttons'
        // labels still carry the heading.
        className={`text-tactical-text-muted pointer-events-none items-center justify-center gap-1 text-center text-xs font-semibold tracking-wide tabular-nums lg:col-span-2 ${tabletop ? 'hidden px-1 min-[360px]:flex' : 'hidden lg:flex'}`}
        role="img"
        aria-label={`${cameraTitle} camera heading ${degrees} degrees`}
        data-testid="isometric-rotation-heading"
        data-isometric-rotation-step={step}
        data-isometric-rotation-degrees={degrees}
      >
        {tabletop && <CompassNeedle step={step} />}
        <span className={tabletop ? 'hidden lg:inline' : undefined}>
          View {degrees} deg
        </span>
      </div>
      <button
        type="button"
        onClick={interaction.rotateIsometricLeft}
        className={controlButtonClass('idle')}
        title={`Rotate ${camera} camera left (Q)`}
        aria-label={formatIsometricCameraControlLabel('left', step, mode)}
        data-testid="projection-rotate-left"
        data-control-tone="idle"
        {...isometricCameraControlAttributes(step, 'left')}
      >
        <AppIcon name="turn-map-left" />
      </button>
      <button
        type="button"
        onClick={interaction.rotateIsometricRight}
        className={controlButtonClass('idle')}
        title={`Rotate ${camera} camera right (E)`}
        aria-label={formatIsometricCameraControlLabel('right', step, mode)}
        data-testid="projection-rotate-right"
        data-control-tone="idle"
        {...isometricCameraControlAttributes(step, 'right')}
      >
        <AppIcon name="turn-map-right" />
      </button>
    </div>
  );
}

/**
 * Toolbar zoom step. Clamping stays with `zoomBy`, which shares the camera
 * spec's limits with the keys, wheel and pinch, so switching inputs at a
 * limit never steps the wrong way.
 */
const TOOLBAR_ZOOM_STEP = 1.2;

/** Zoom in, zoom out and reset, shared by both toolbar layouts. */
export function ZoomButtons({
  interaction,
  withReset = true,
}:
  | {
      readonly interaction: Pick<MapInteractionState, 'zoomBy'>;
      readonly withReset: false;
    }
  | {
      readonly interaction: MapInteractionState;
      readonly withReset?: true;
    }): React.ReactElement {
  return (
    <>
      <button
        type="button"
        onClick={() => interaction.zoomBy(TOOLBAR_ZOOM_STEP)}
        className={controlButtonClass('idle')}
        title="Zoom in"
        aria-label="Zoom in"
        data-testid="zoom-in-btn"
        data-control-tone="idle"
      >
        <AppIcon name="zoom-in" />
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
        <AppIcon name="zoom-out" />
      </button>
      {withReset && 'resetView' in interaction && (
        <ResetViewButton interaction={interaction} />
      )}
    </>
  );
}

export function ResetViewButton({
  interaction,
  extraClass = '',
}: {
  readonly interaction: MapInteractionState;
  readonly extraClass?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={interaction.resetView}
      className={controlButtonClass('idle', extraClass)}
      title="Reset View"
      aria-label="Reset map view"
      data-testid="reset-view-btn"
      data-control-tone="idle"
    >
      <AppIcon name="reset-view" />
      {extraClass && <span aria-hidden="true">Reset View</span>}
    </button>
  );
}

/** Leave Orbit for the Tabletop play view, from either toolbar layout. */
export function returnToTabletop(
  interaction: MapInteractionState,
  view3dToggle: MapView3dToggleState | undefined,
): void {
  interaction.setProjectionMode('tabletop');
  view3dToggle?.onToggle();
}

/** Tabletop-only Details toggle: full costs and rules on hover. */
export function DetailsToggle({
  iconOnly = false,
  showDetails,
  onToggleDetails,
  extraClass = '',
}: {
  readonly iconOnly?: boolean;
  readonly showDetails: boolean;
  readonly onToggleDetails: () => void;
  readonly extraClass?: string;
}): React.ReactElement {
  const tone = showDetails ? 'layer-active' : 'idle';
  return (
    <button
      type="button"
      onClick={onToggleDetails}
      className={controlButtonClass(tone, extraClass)}
      title={
        showDetails
          ? 'Use concise map labels and hovers'
          : 'Show full map costs and rules on hover'
      }
      aria-label="Map details"
      aria-pressed={showDetails}
      data-testid="tabletop-details-toggle"
      data-control-tone={tone}
    >
      {iconOnly ? <AppIcon name="info" className="size-5" /> : 'Details'}
    </button>
  );
}
