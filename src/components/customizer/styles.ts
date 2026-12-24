/** Class names that several customizer components share. */

import { disabledButtonClasses } from '@/components/ui/Button';

const panel = {
  /** Main content panel - bg-surface-base with border */
  main: 'bg-surface-base rounded-lg border border-border-theme p-4',

  /** Compact summary bar at top of tabs */
  summary:
    'bg-surface-base/50 rounded-lg border border-border-theme-subtle px-4 py-2',
} as const;

const text = {
  /** Card title - one size for every card/section heading across tabs */
  cardTitle: 'text-lg font-semibold text-text-theme-primary',

  /** Sub-section label inside a card (CHASSIS, DRIVE SYSTEM, SYSTEM MANUFACTURERS) */
  subsection:
    'text-xs font-semibold tracking-wider uppercase text-text-theme-secondary',

  /** The same card title with its gap to the fields below */
  sectionTitle: 'text-lg font-semibold text-text-theme-primary mb-4',

  /** Form field label */
  label: 'text-sm text-text-theme-secondary',

  /** Secondary/helper text */
  secondary: 'text-xs text-text-theme-secondary',

  /** Stat value */
  value: 'font-medium text-text-theme-primary',

  /** Negative/error value - red */
  valueNegative: 'font-medium text-red-400',

  /** Warning value - amber (kept for semantic warning indication) */
  valueWarning: 'font-medium text-amber-400',
} as const;

const input = {
  /** Hide number input spinners - append to number inputs */
  noSpinners:
    '[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none',
} as const;

const button = {
  /** Shared disabled-button style (solid subtle border, dimmed text, never dashed). */
  disabledVisible: disabledButtonClasses,
} as const;

const layout = {
  /** Tab content container with responsive padding */
  tabContent: 'space-y-4 p-2 sm:p-4',

  /**
   * Two-column grid for sidebar-adjacent layouts.
   * Uses lg breakpoint instead of md because sidebar reduces available width.
   * Use this when the loadout sidebar is visible.
   */
  twoColumnSidebar: 'grid grid-cols-1 lg:grid-cols-2 gap-4',

  /** Three-column grid - stacks on mobile, side-by-side on sm+ */
  threeColumn: 'grid grid-cols-1 sm:grid-cols-3 gap-3',

  /** Vertical form fields */
  formStack: 'space-y-3',

  /** Field with label above */
  field: 'space-y-1',

  /** Flex row spaced between */
  rowBetween: 'flex items-center justify-between',

  /** Summary stat row */
  statRow: 'flex items-center gap-2',

  /** Divider/separator */
  divider: 'pt-3 mt-1 border-t border-border-theme',
} as const;

const dialog = {
  /** Dialog header row */
  header: 'dialog-header',

  /** Dialog header title */
  headerTitle: 'dialog-header-title',

  /** Dialog header subtitle */
  headerSubtitle: 'dialog-header-subtitle',

  /** Dialog footer with space-between */
  footerBetween: 'dialog-footer-between',

  /** Table wrapper */
  table: 'dialog-table',

  /** Table header row */
  tableHeader: 'dialog-table-header',

  /** Table body */
  tableBody: 'dialog-table-body',

  /** Table row (hoverable) */
  tableRow: 'dialog-table-row',

  /** Table row selected state */
  tableRowSelected: 'dialog-table-row-selected',
} as const;

export const customizerStyles = {
  panel,
  text,
  input,
  button,
  layout,
  dialog,
} as const;
