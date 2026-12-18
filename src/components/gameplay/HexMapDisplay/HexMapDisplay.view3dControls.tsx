import React from 'react';

import type { MapView3dToggleState } from './HexMapDisplay.types';

import { OrbitIcon, IsometricIcon } from './HexMapDisplay.controlIcons';
import {
  controlButtonClass,
  TOOLBAR_PANEL_CLASS,
} from './HexMapDisplay.controlParts';

export const ORBIT_HINT =
  'Orbit shows movement. Tabletop adds attack overlays.';

/**
 * The opt-in Orbit toggle: a free-camera WebGL inspection of the battle. It
 * keeps the `battle-view-3d-toggle` id; Tabletop is the 3D play view.
 */
export function View3dToggleButton({
  toggle,
  iconOnly = false,
}: {
  readonly iconOnly?: boolean;
  readonly toggle: MapView3dToggleState;
}): React.ReactElement {
  const tone = toggle.pressed ? 'view-active' : 'idle';
  return (
    <button
      ref={toggle.buttonRef}
      type="button"
      onClick={toggle.onToggle}
      className={controlButtonClass(
        tone,
        'px-1 text-[11px] leading-none font-semibold whitespace-nowrap',
      )}
      title="Orbit with a free camera and movement routes"
      aria-label="Orbit 3D inspection"
      aria-pressed={toggle.pressed}
      data-testid="battle-view-3d-toggle"
      data-control-tone={tone}
    >
      {iconOnly && <OrbitIcon />}
      <span
        className={iconOnly ? 'sr-only' : undefined}
        data-testid="battle-view-3d-toggle-label"
      >
        Orbit
      </span>
    </button>
  );
}

/** Describe the overlays available in each view. */
export function OrbitOverlayHint({
  className,
}: {
  readonly className: string;
}): React.ReactElement {
  return (
    <p className={className} data-testid="battle-view-3d-overlay-hint">
      {ORBIT_HINT}
    </p>
  );
}

/** Leaves Orbit for the Tabletop play view. */
export function OrbitReturnButton({
  onReturnToTabletop,
  iconOnly = false,
}: {
  readonly iconOnly?: boolean;
  readonly onReturnToTabletop: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onReturnToTabletop}
      className={controlButtonClass(
        'idle',
        'font-semibold whitespace-nowrap text-tactical-text-strong',
      )}
      title="Leave Orbit and play on the Tabletop view"
      aria-label="Back to Tabletop"
      data-testid="orbit-return-tabletop"
      data-control-tone="idle"
    >
      {iconOnly ? <IsometricIcon /> : 'Back to Tabletop'}
    </button>
  );
}

/**
 * Map controls while the Orbit inspection replaces the SVG board: zoom,
 * reset, projection and layer toggles all act on the hidden SVG board, so
 * only the Orbit toggle, a hint about attack overlays and a way back to
 * the Tabletop play view render.
 */
export function OverriddenBoardControls({
  view3dToggle,
  onReturnToTabletop,
  iconOnly = false,
}: {
  readonly iconOnly?: boolean;
  readonly view3dToggle: MapView3dToggleState | undefined;
  readonly onReturnToTabletop?: () => void;
}): React.ReactElement {
  return (
    <div
      className={TOOLBAR_PANEL_CLASS}
      data-testid="zoom-controls"
      data-map-fit-inset
      data-board-overridden="true"
    >
      <div
        className="flex min-w-0 items-center gap-1 lg:flex-col lg:items-stretch"
        data-testid="overlay-toggles"
      >
        {view3dToggle && (
          <View3dToggleButton toggle={view3dToggle} iconOnly={iconOnly} />
        )}
        <OrbitOverlayHint
          className={
            iconOnly
              ? 'sr-only'
              : 'text-tactical-text-secondary pointer-events-none px-2 py-1 text-[11px] leading-snug font-medium lg:max-w-[9rem]'
          }
        />
        {onReturnToTabletop && (
          <OrbitReturnButton
            iconOnly={iconOnly}
            onReturnToTabletop={onReturnToTabletop}
          />
        )}
      </div>
    </div>
  );
}
