/** Keep the labels, figures and commands aligned across dashboard sections. */
const rowGrid =
  'border-edge-box grid min-w-0 grid-cols-2 items-center gap-x-2 gap-y-1 border-t text-sm tabular-nums min-[640px]:grid-cols-[128px_minmax(0,1fr)_168px] min-[640px]:gap-x-6 min-[1200px]:grid-cols-[280px_minmax(0,1fr)_184px] min-[1200px]:gap-x-8';

export const dashboardRow = `${rowGrid} py-3`;
export const dashboardFooter = `${rowGrid} mt-4 pt-2`;

export const dashboardRowValue =
  'text-text-theme-secondary col-span-full row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1';

/** A figure and its reason: the reason starts under the second roster figure. */
export const dashboardRowFigures =
  'grid max-w-[560px] items-center gap-x-2 gap-y-1 min-[640px]:grid-cols-[minmax(max-content,1fr)_repeat(3,minmax(0,1fr))]';

export const dashboardRowReason =
  'min-w-0 [overflow-wrap:anywhere] min-[640px]:col-span-3 min-[640px]:col-start-2 min-[640px]:self-end min-[1200px]:self-center';

/**
 * Why the button of the row is on or off: under the button on a phone, and
 * from 640 px in the space before it. The padding there keeps the figure of
 * the row, which stands at the start of the same cell, free.
 */
export const dashboardRowActionReason =
  'text-text-theme-secondary col-start-2 row-start-2 min-w-0 [overflow-wrap:anywhere] max-sm:self-baseline sm:row-start-1 sm:justify-self-end sm:pl-28 sm:text-right';

export const dashboardRowAction =
  'col-start-2 row-start-1 min-w-0 sm:col-start-3';

/** A lone unit stands under the figures; more share the whole width. */
export function unitColumns(count: number): string {
  if (count === 1) return 'sm:col-span-2 sm:col-start-2';
  return count === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3';
}
