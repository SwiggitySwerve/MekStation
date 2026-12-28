/**
 * Visual tokens for the compact battle header (TacticalTurnRail).
 *
 * The header is the tactical HUD's instrument strip. Its colours come from
 * the shared `tactical-*` semantic tokens in `src/styles/globals.css` (steel
 * surfaces, pale type, cyan for the viewer's force, soft coral for the
 * opposing force and a single amber primary for the phase-advance action);
 * this file only maps rail states onto them.
 */

import type { UnitRailStatus } from './TacticalTurnRail.types';

/** `side` is a third side or later: its colour comes from `--side-color`. */
export type ForceTone = 'allied' | 'opposing' | 'unassigned' | 'side';

export const RAIL_SURFACE_CLASS = 'bg-tactical-surface text-tactical-text';

export const RAIL_HAIRLINE_CLASS = 'border-tactical-border';

/** Primary action accent (phase advance only). */
export const RAIL_ACTION_CLASS =
  'bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover focus-visible:outline-tactical-primary';

/** Force label colour per tone. */
export const FORCE_LABEL_CLASS: Record<ForceTone, string> = {
  allied: 'text-tactical-allied',
  opposing: 'text-tactical-opposing',
  unassigned: 'text-tactical-text-secondary',
  side: 'text-(--side-color)',
};

/** Leading rule on the force header and each chip. */
export const FORCE_RULE_CLASS: Record<ForceTone, string> = {
  allied: 'border-l-tactical-allied',
  opposing: 'border-l-tactical-opposing',
  unassigned: 'border-l-tactical-text-muted',
  side: 'border-l-(--side-color)',
};

/**
 * Whether a unit can still act this phase, the one fact a grid cell encodes
 * by fill: available cells are filled, acted cells are hollow with a checked
 * square, unavailable cells are dashed outlines.
 */
export type RailAvailability = 'available' | 'acted' | 'unavailable';

export const STATUS_AVAILABILITY: Record<UnitRailStatus, RailAvailability> = {
  active: 'available',
  upcoming: 'available',
  standby: 'available',
  completed: 'acted',
  skipped: 'unavailable',
  destroyed: 'unavailable',
  withdrawn: 'unavailable',
  captured: 'unavailable',
};

/** Filled cell for a unit that can still act, per force. */
export const FORCE_FILL_CLASS: Record<ForceTone, string> = {
  allied: 'bg-tactical-allied/20 border-tactical-allied/45',
  opposing: 'bg-tactical-opposing/20 border-tactical-opposing/45',
  unassigned: 'bg-tactical-text-secondary/15 border-tactical-text-secondary/45',
  side: 'bg-(--side-color)/20 border-(--side-color)/45',
};

/** The live active unit: stronger fill plus an inset force ring. */
export const FORCE_ACTIVE_CLASS: Record<ForceTone, string> = {
  allied:
    'bg-tactical-allied/35 border-tactical-allied ring-1 ring-inset ring-tactical-allied',
  opposing:
    'bg-tactical-opposing/35 border-tactical-opposing ring-1 ring-inset ring-tactical-opposing',
  unassigned:
    'bg-tactical-text-secondary/30 border-tactical-text-secondary ring-1 ring-inset ring-tactical-text-secondary',
  side: 'bg-(--side-color)/35 border-(--side-color) ring-1 ring-inset ring-(--side-color)',
};

export const FORCE_DOT_CLASS: Record<ForceTone, string> = {
  allied: 'bg-tactical-allied',
  opposing: 'bg-tactical-opposing',
  unassigned: 'bg-tactical-text-secondary',
  side: 'bg-(--side-color)',
};

/**
 * Hollow and dashed treatments plus text colour and weight for every state.
 * Weights carry `!` because the global unlayered `button` rule sets one.
 */
export const STATUS_CELL_CLASS: Record<UnitRailStatus, string> = {
  active: 'text-tactical-text-strong !font-semibold',
  upcoming: 'text-tactical-text-strong !font-semibold',
  standby: 'text-tactical-text !font-semibold',
  completed:
    'bg-transparent border-tactical-border-strong/70 text-tactical-text-secondary !font-normal',
  skipped:
    'border-dashed bg-transparent border-tactical-border-strong/60 text-tactical-text-muted italic',
  destroyed:
    'border-dashed bg-transparent border-tactical-danger/50 text-tactical-danger',
  withdrawn:
    'border-dashed bg-transparent border-tactical-border-strong/60 text-tactical-text-muted italic',
  captured:
    'border-dashed bg-transparent border-tactical-border-strong/60 text-tactical-text-muted italic',
};
