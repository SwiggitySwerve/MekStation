import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';

import type { IStarmapLegendEntry } from './StarmapDisplay.model';

interface StarmapFactionLegendProps {
  readonly entries: readonly IStarmapLegendEntry[];
  readonly isOpen: boolean;
  readonly onToggle: (isOpen: boolean) => void;
}

interface StarmapZoomControlsProps {
  readonly zoom: number;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onOverview: () => void;
  readonly onResetView: () => void;
}

export function StarmapFactionLegend({
  entries,
  isOpen,
  onToggle,
}: StarmapFactionLegendProps): React.ReactElement | null {
  if (entries.length === 0) return null;
  return (
    <div className="text-text-theme-primary absolute top-3 right-3 text-xs">
      {isOpen ? (
        <div className="border-edge-box bg-surface-deep/90 rounded-control border p-3 shadow-lg">
          <button
            type="button"
            onClick={() => onToggle(false)}
            className="text-text-theme-primary mb-2 flex w-full items-center justify-between gap-4 font-semibold pointer-coarse:min-h-11"
            data-testid="starmap-legend-toggle"
            aria-expanded="true"
          >
            <span>Factions</span>
            <AppIcon name="close" size="inline" aria-hidden="true" />
          </button>
          <div className="grid max-h-72 gap-x-4 gap-y-1 overflow-y-auto sm:grid-cols-2">
            {entries.map(({ name, color }) => (
              <div key={name} className="flex items-center gap-2">
                <div
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span>{name}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => onToggle(true)}
          className="border-edge-press bg-surface-deep/90 text-text-theme-primary hover:bg-surface-base rounded-control border px-3 py-1 font-semibold shadow-lg transition-colors pointer-coarse:min-h-11"
          data-testid="starmap-legend-toggle"
          aria-expanded="false"
        >
          Legend
        </button>
      )}
    </div>
  );
}

const BUTTON_CLASS =
  'bg-surface-base text-text-theme-primary hover:bg-surface-raised flex min-h-11 min-w-11 items-center justify-center rounded-control p-2 text-xs font-semibold shadow-lg transition-colors';

export function StarmapZoomControls({
  zoom,
  onZoomIn,
  onZoomOut,
  onOverview,
  onResetView,
}: StarmapZoomControlsProps): React.ReactElement {
  return (
    <div
      className="absolute right-4 bottom-4 flex flex-col items-end gap-1"
      data-testid="zoom-controls"
    >
      <span
        className="bg-surface-base/90 text-text-theme-primary rounded-tag px-2 py-1 text-xs shadow-lg"
        data-testid="starmap-detail-status"
      >
        Zoom {(zoom * 100).toFixed(0)}%
      </span>
      <button
        type="button"
        onClick={onZoomIn}
        className={BUTTON_CLASS}
        title="Zoom In"
        aria-label="Zoom In"
        data-testid="zoom-in-btn"
      >
        <AppIcon name="add" size="control" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onZoomOut}
        className={BUTTON_CLASS}
        title="Zoom Out"
        aria-label="Zoom Out"
        data-testid="zoom-out-btn"
      >
        <AppIcon name="remove" size="control" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={onOverview}
        className={BUTTON_CLASS}
        data-testid="overview-btn"
      >
        Overview
      </button>
      <button
        type="button"
        onClick={onResetView}
        className={BUTTON_CLASS}
        title="Go to Current Location"
        data-testid="reset-view-btn"
      >
        Location
      </button>
    </div>
  );
}
