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

/** Primary action accent (phase advance only). */
export const RAIL_ACTION_CLASS =
  'bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover focus-visible:outline-tactical-primary';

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

export const FORCE_DOT_CLASS: Record<ForceTone, string> = {
  allied: 'bg-tactical-allied',
  opposing: 'bg-tactical-opposing',
  unassigned: 'bg-tactical-text-secondary',
  side: 'bg-(--side-color)',
};
