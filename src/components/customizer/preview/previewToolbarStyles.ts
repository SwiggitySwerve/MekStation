/**
 * Shared look of every control in the record-sheet preview toolbar (paper size,
 * zoom, Print, Download), so they sit on one baseline with one treatment.
 */

/** Height shared by every toolbar control; also the 44px touch target. */
const CONTROL_BOX =
  'min-h-11 rounded-md border border-border-theme bg-surface-raised text-[0.8125rem] font-medium leading-none text-text-theme-primary';

const CONTROL_FOCUS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent';

/** A standalone bordered control (select, Print). */
export const PREVIEW_CONTROL_CLASS = `${CONTROL_BOX} ${CONTROL_FOCUS} px-3 hover:border-border-theme-strong disabled:cursor-not-allowed disabled:opacity-70`;

/** A bordered box that holds several joined segments (zoom stepper, fit modes). */
export const PREVIEW_SEGMENT_GROUP_CLASS = `${CONTROL_BOX} inline-flex items-stretch divide-x divide-border-theme overflow-hidden p-0`;

/**
 * One part of a joined control (the zoom stepper): no box of its own, square
 * corners and a hover fill, inside a `PREVIEW_SEGMENT_GROUP_CLASS` box.
 */
export const PREVIEW_JOINED_SEGMENT_CLASS = `${CONTROL_FOCUS} inline-flex min-h-11 items-center justify-center rounded-none! bg-transparent text-[0.8125rem] font-medium text-text-theme-primary transition-colors hover:bg-surface-base`;
