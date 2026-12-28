/**
 * Ink-steel instrument palette for the friendly gameplay record sheet.
 *
 * The sheet lives in the fixed dark tactical rail, so it carries its own
 * restrained palette: ink-steel surfaces, pale type, cyan for allied
 * identity, coral for damage and amber as the single accent. Every class
 * the sheet's panels use for colour comes from here so the instrument has
 * one owner for its look.
 */
export const SHEET_TONE = {
  panel: 'bg-tactical-surface',
  card: 'bg-tactical-surface-raised',
  well: 'bg-[color-mix(in_oklab,var(--tactical-surface)_70%,black)]',
  border: 'border-tactical-border',
  rowDivider: 'divide-tactical-border/70',
  text: 'text-tactical-text',
  textStrong: 'text-tactical-text-strong',
  muted: 'text-tactical-text-muted',
  amber: 'text-tactical-primary',
  coral: 'text-tactical-danger',
  orange: 'text-tactical-warning',
} as const;

/** Readable column names shared by the armor and weapon tables. */
export const SHEET_COLUMN_LABEL =
  'text-xs leading-[1.25] font-semibold text-tactical-text-secondary';

/** Small-caps section label. */
export const SHEET_LABEL =
  'text-[10px] font-semibold tracking-[0.12em] uppercase text-tactical-text-muted';

/** Aligned numeric readout. */
export const SHEET_NUMBER = 'font-mono tabular-nums';

/** Coral status chip (DESTROYED, UNCONSCIOUS). */
export const SHEET_DAMAGE_CHIP =
  'rounded-sm border border-tactical-danger/50 bg-tactical-danger/15 px-1.5 py-px text-[10px] font-bold tracking-wider text-tactical-danger uppercase';

/**
 * Location table columns: name, then fixed right-aligned armor, rear armor
 * and structure columns so every number lines up down the table.
 */
export const LOCATION_GRID =
  'grid grid-cols-[minmax(0,1fr)_3.25rem_3.25rem_4.75rem] items-baseline gap-x-2 @max-[20rem]/armor:grid-cols-[minmax(0,1fr)_2.625rem_2.5rem_4.25rem] @max-[20rem]/armor:gap-x-1';

/** The heading and every armor row use the same inset in a narrow rail. */
export const LOCATION_ROW = 'px-2.5 py-1.5 @max-[20rem]/armor:px-1';

/** The same row for a unit with no rear armor column. */
export const LOCATION_GRID_NO_REAR =
  'grid grid-cols-[minmax(0,1fr)_3.25rem_4.75rem] items-baseline gap-x-2';

/** The same row for a unit with armor alone by location (aircraft). */
export const LOCATION_GRID_ARMOR_ONLY =
  'grid grid-cols-[minmax(0,1fr)_3.25rem] items-baseline gap-x-2';

/** The columns of a location table: rear only ever goes with structure. */
export function locationGrid(hasRear: boolean, hasStructure: boolean): string {
  if (hasRear) return LOCATION_GRID;
  return hasStructure ? LOCATION_GRID_NO_REAR : LOCATION_GRID_ARMOR_ONLY;
}
