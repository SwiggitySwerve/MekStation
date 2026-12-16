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

export type ForceTone = 'allied' | 'opposing' | 'unassigned';

export const RAIL_SURFACE_CLASS = 'bg-tactical-surface text-tactical-text';
export const RAIL_RAISED_CLASS = 'bg-tactical-surface-raised';
export const RAIL_HAIRLINE_CLASS = 'border-tactical-border';

/** Primary action accent (phase advance only). */
export const RAIL_ACTION_CLASS =
  'bg-tactical-primary text-tactical-surface hover:bg-tactical-primary-hover focus-visible:outline-tactical-primary';

/** Force label colour per tone. */
export const FORCE_LABEL_CLASS: Record<ForceTone, string> = {
  allied: 'text-tactical-allied',
  opposing: 'text-tactical-opposing',
  unassigned: 'text-tactical-text-secondary',
};

/** Leading rule on the force header and each chip. */
export const FORCE_RULE_CLASS: Record<ForceTone, string> = {
  allied: 'border-l-tactical-allied',
  opposing: 'border-l-tactical-opposing',
  unassigned: 'border-l-tactical-text-muted',
};

/** Active-unit emphasis per tone. */
export const FORCE_ACTIVE_CLASS: Record<ForceTone, string> = {
  allied: 'bg-tactical-allied/15 border-tactical-allied/70',
  opposing: 'bg-tactical-opposing/15 border-tactical-opposing/70',
  unassigned: 'bg-tactical-text-secondary/15 border-tactical-text-secondary/70',
};

export const FORCE_DOT_CLASS: Record<ForceTone, string> = {
  allied: 'bg-tactical-allied',
  opposing: 'bg-tactical-opposing',
  unassigned: 'bg-tactical-text-secondary',
};

/** Chip treatment per activation status (non-active states). */
export const STATUS_CHIP_CLASS: Record<UnitRailStatus, string> = {
  active: 'text-tactical-text-strong',
  upcoming:
    'border-tactical-border bg-tactical-surface-raised text-tactical-text',
  standby:
    'border-tactical-border bg-tactical-surface-raised text-tactical-text-secondary',
  completed:
    'border-tactical-border/60 bg-transparent text-tactical-text-muted',
  skipped:
    'border-tactical-border/60 bg-transparent text-tactical-text-muted italic',
  destroyed:
    'border-tactical-danger/40 bg-tactical-danger/10 text-tactical-danger',
  withdrawn:
    'border-tactical-border/60 bg-transparent text-tactical-text-muted italic',
};
