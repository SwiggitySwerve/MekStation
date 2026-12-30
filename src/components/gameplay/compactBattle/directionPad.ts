/** The same 44px keys and 2px gutters for movement and withdrawal. */
export const PAD_GRID =
  'pointer-events-none grid grid-cols-[repeat(3,44px)] grid-rows-[repeat(3,44px)] gap-0.5';
export const PAD_KEY =
  'pointer-events-auto grid size-11 shrink-0 touch-manipulation place-items-center p-0! text-tactical-text-strong';
export const PAD_ARM = {
  up: 'col-start-2 row-start-1',
  left: 'col-start-1 row-start-2',
  right: 'col-start-3 row-start-2',
  down: 'col-start-2 row-start-3',
} as const;
