/** Keep the labels, figures and commands aligned across dashboard sections. */
const rowGrid =
  'border-edge-box grid min-w-0 grid-cols-2 items-center gap-x-2 gap-y-1 border-t text-sm tabular-nums min-[640px]:grid-cols-[128px_minmax(0,1fr)_168px] min-[640px]:gap-x-6 min-[1200px]:grid-cols-[280px_minmax(0,1fr)_184px] min-[1200px]:gap-x-8';

export const dashboardRow = `${rowGrid} py-3`;
export const dashboardFooter = `${rowGrid} mt-4 pt-2`;

export const dashboardRowValue =
  'text-text-theme-secondary col-span-full row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1';

export const dashboardRowAction =
  'col-start-2 row-start-1 min-w-0 sm:col-start-3';
