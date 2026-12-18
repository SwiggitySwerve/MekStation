/**
 * The view group's own controls: the Tabletop play view (first choice) and
 * the legacy top-down / isometric toggle; plus the 60-degree camera rotation
 * shared by the isometric and Tabletop views, with a short compass heading,
 * which the fixed Camera group hosts so phones never scroll it away.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { SvgIcon } from '@/components/ui/SvgIcon';

import type { MapView3dToggleState } from './HexMapDisplay.types';
import type { MapInteractionState } from './useMapInteraction';

import {
  IsometricIcon,
  ResetViewIcon,
  ZoomInIcon,
  ZoomOutIcon,
  RotateLeftIcon,
  RotateRightIcon,
  TopDownIcon,
} from './HexMapDisplay.controlIcons';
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
import { isIsometricProjection } from './projection';

function ViewIcon({
  children,
  className = 'h-5 w-5',
}: {
  readonly children: React.ReactNode;
  readonly className?: string;
}): React.ReactElement {
  return (
    <SvgIcon
      size="control"
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </SvgIcon>
  );
}

/** A raised hex tile seen at a low angle: the Tabletop view. */
function TabletopIcon(): React.ReactElement {
  return (
    <ViewIcon>
      <path d="M7 6h10l4 5-4 5H7l-4-5 4-5Z" />
      <path d="M3 11v3l4 5h10l4-5v-3" />
      <path d="M7 16v3M17 16v3" />
    </ViewIcon>
  );
}

/** North needle turned with the camera so map north stays readable. */
function CompassNeedle({
  degrees,
}: {
  readonly degrees: number;
}): React.ReactElement {
  return (
    <span data-testid="tabletop-compass" data-compass-degrees={degrees}>
      <ViewIcon className="h-4 w-4">
        <circle cx="12" cy="12" r="9" strokeOpacity="0.45" />
        <g transform={`rotate(${degrees} 12 12)`}>
          <path d="M12 4.5 15 12h-6l3-7.5Z" fill="currentColor" />
          <path d="M12 19.5 9 12h6l-3 7.5Z" strokeOpacity="0.6" />
        </g>
      </ViewIcon>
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
      <TabletopIcon />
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
      {mode === 'topDown' ? <IsometricIcon /> : <TopDownIcon />}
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
        className={`text-tactical-text-muted pointer-events-none items-center justify-center gap-1 text-center text-[10px] font-semibold tracking-wide tabular-nums lg:col-span-2 ${tabletop ? 'hidden px-1 min-[360px]:flex' : 'hidden lg:flex'}`}
        role="img"
        aria-label={`${cameraTitle} camera heading ${degrees} degrees`}
        data-testid="isometric-rotation-heading"
        data-isometric-rotation-step={step}
        data-isometric-rotation-degrees={degrees}
      >
        {tabletop && <CompassNeedle degrees={degrees} />}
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
        <RotateLeftIcon />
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
        <RotateRightIcon />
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
}: {
  readonly interaction: MapInteractionState;
  readonly withReset?: boolean;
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
      {withReset && <ResetViewButton interaction={interaction} />}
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
      title="Reset view"
      aria-label="Reset map view"
      data-testid="reset-view-btn"
      data-control-tone="idle"
    >
      <ResetViewIcon />
      {extraClass && <span aria-hidden="true">Reset view</span>}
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
