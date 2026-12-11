import React from 'react';

import type { MapView3dToggleState } from './HexMapDisplay.types';

/** The opt-in "3D View" toggle in the map controls. */
export function View3dToggleButton({
  toggle,
}: {
  readonly toggle: MapView3dToggleState;
}): React.ReactElement {
  return (
    <button
      ref={toggle.buttonRef}
      type="button"
      onClick={toggle.onToggle}
      className={`flex min-h-[44px] min-w-[44px] flex-shrink-0 items-center justify-center rounded px-2 text-xs font-semibold shadow transition-colors ${
        toggle.pressed
          ? 'bg-accent text-on-accent hover:bg-accent-hover'
          : 'bg-surface-base text-text-theme-primary hover:bg-surface-raised'
      }`}
      title="Toggle 3D View"
      aria-pressed={toggle.pressed}
      data-testid="battle-view-3d-toggle"
    >
      <span data-testid="battle-view-3d-toggle-label">3D View</span>
    </button>
  );
}

/**
 * Map controls while another board (the 3D view) replaces the SVG board:
 * zoom, reset, projection and layer toggles all act on the hidden SVG board,
 * so only the 3D View toggle and a hint render.
 */
export function OverriddenBoardControls({
  view3dToggle,
}: {
  readonly view3dToggle: MapView3dToggleState | undefined;
}): React.ReactElement {
  return (
    <div
      className="absolute right-2 bottom-2 left-2 z-10 flex gap-2 lg:right-4 lg:left-auto"
      data-testid="zoom-controls"
      data-map-fit-inset
      data-board-overridden="true"
    >
      <div
        className="flex min-w-0 flex-1 items-center gap-2 lg:flex-none lg:flex-col lg:items-end"
        data-testid="overlay-toggles"
      >
        {view3dToggle && <View3dToggleButton toggle={view3dToggle} />}
        <p
          className="bg-surface-deep/85 text-text-theme-primary pointer-events-none rounded px-2 py-1 text-[10px] font-semibold shadow lg:max-w-[10rem]"
          data-testid="battle-view-3d-overlay-hint"
        >
          Movement and attack overlays show in 2.5D only
        </p>
      </div>
    </div>
  );
}
