/**
 * Shared visual parts of the map's camera toolbar: the steel panel, its
 * group and divider chrome, and one button treatment with a quiet idle
 * state and two restrained active tones (amber for map layers, cyan for
 * view modes). Every control in the toolbar uses these, so the panel
 * reads as one object instead of a column of unrelated colours.
 */
import React from 'react';

/** Visual tone of a toolbar button, mirrored to `data-control-tone`. */
export type ControlTone = 'idle' | 'layer-active' | 'view-active';

/**
 * The panel itself. Phones: a compact row along the bottom edge that
 * scrolls sideways rather than wrapping. `lg`: a column anchored at the
 * bottom right, capped to the map's height and scrolling if a very short
 * map cannot hold it.
 */
export const TOOLBAR_PANEL_CLASS =
  'absolute right-2 bottom-2 z-10 flex max-w-[calc(100%-1rem)] items-center gap-1 rounded-control border border-tactical-border bg-tactical-surface/92 p-1 text-tactical-text-secondary shadow-lg shadow-black/40 backdrop-blur-sm lg:right-3 lg:bottom-3 lg:mr-[var(--tactical-tray-width,0px)] lg:max-h-[calc(100%-1.5rem)] lg:max-w-none lg:flex-col lg:items-stretch lg:overflow-y-auto';

/** Pack the six layer icons into two rows so Reset fits on short maps. */
const GROUP_BASE =
  'flex shrink-0 items-center gap-0.5 lg:grid lg:items-stretch';
export const TOOLBAR_GROUP_CLASS = GROUP_BASE + ' lg:grid-cols-2';
export const TOOLBAR_ICON_GROUP_CLASS = GROUP_BASE + ' lg:grid-cols-3';

/**
 * The fixed Camera group. On phones its 44px buttons sit flush (no gap) so
 * the group plus one whole scroll-strip control fit a 320px row; `lg`
 * puts zoom in, zoom out and reset together under the camera turns.
 */
export const TOOLBAR_CAMERA_GROUP_CLASS =
  'flex shrink-0 items-center gap-0 lg:grid lg:grid-cols-3 lg:items-stretch lg:gap-0.5';

/**
 * The phone scroll strip (view and layer groups). It shrinks before the
 * Camera group does, but never below one whole 44px control, so the
 * remaining controls stay reachable by scrolling. `lg`: a column.
 */
export const TOOLBAR_SCROLL_STRIP_CLASS =
  'flex min-w-[44px] items-center gap-1 overflow-x-auto lg:flex-col lg:items-stretch lg:overflow-visible';

const TONE_CLASS: Record<ControlTone, string> = {
  idle: 'text-tactical-text-secondary hover:bg-tactical-surface-raised hover:text-tactical-text-strong',
  'layer-active':
    'bg-tactical-primary/15 text-tactical-primary ring-1 ring-inset ring-tactical-primary/45 hover:bg-tactical-primary/20',
  'view-active':
    'bg-tactical-allied/15 text-tactical-allied ring-1 ring-inset ring-tactical-allied/45 hover:bg-tactical-allied/20',
};

/**
 * Button chrome: 44px minimum hit area, steel idle, one focus ring. The
 * unlayered `button` rule in globals.css sets 1rem side padding, which beats
 * a layered `px-2` and widens every icon to 52px; below `lg` the important
 * `max-lg:px-[8px]!` keeps a 20px icon inside its 44px target even at
 * double text size.
 */
export function controlButtonClass(
  tone: ControlTone,
  extra: string = '',
): string {
  return [
    'flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-2 rounded-control px-2 max-lg:px-[8px]! text-xs font-normal transition-colors',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary/70',
    TONE_CLASS[tone],
    extra,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Hairline between groups: vertical on phones, horizontal on `lg`. */
export function ToolbarDivider(): React.ReactElement {
  return (
    <span
      aria-hidden="true"
      className="bg-tactical-border mx-0.5 w-px shrink-0 self-stretch lg:mx-1 lg:my-0.5 lg:h-px lg:w-auto"
    />
  );
}
