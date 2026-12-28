export const trayStyles = {
  padding: {
    row: 'px-2',
    header: 'px-3',
  },
  text: {
    primary: 'text-xs',
    secondary: 'text-xs',
  },
  gap: 'gap-2',
  // Neutral raised card; category shows only as the left accent bar.
  equipmentSurface:
    'bg-surface-raised/60 border-edge-box text-text-theme-primary rounded-control border border-l-4 border-solid',
  // A single item's card: its main line, then its actions while open.
  equipmentRow:
    'flex flex-col transition-colors group my-0.5 hover:bg-surface-raised',
  equipmentRowLine: 'pl-2 min-h-11 flex items-stretch gap-2',
  // A flat label above its cards, not a row: no fill, box or hover, since it
  // cannot be clicked.
  categoryRow: 'flex items-center gap-2 px-2 pt-3 pb-1',
  sectionRow:
    'bg-surface-raised/30 hover:bg-surface-raised/50 flex min-h-11 w-full items-center justify-between gap-2 px-2 text-left transition-colors',
  // Empty, collapsed sections (nothing to show) read as a quiet header only.
  sectionRowQuiet:
    'hover:bg-surface-raised/40 flex min-h-11 w-full items-center justify-between gap-2 bg-transparent px-2 text-left transition-colors',
  // Every card ends in the same trailing cell: a chevron that opens the
  // item's actions, or a group's instances. 45px keeps a 44px target beside
  // the 1px divider.
  rowActionCell:
    'border-edge-box ml-1 flex min-h-11 w-[45px] flex-shrink-0 items-center justify-center border-l',
  categoryDot: 'w-2 h-2 rounded-tag',
} as const;
