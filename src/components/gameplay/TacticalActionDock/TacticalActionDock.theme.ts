/**
 * Command deck palette, matching the map controls and attack composer:
 * ink steel surfaces, pale type, amber for the live action and cyan for
 * information. Class strings stay literal so Tailwind can see them.
 */

export const DOCK_SURFACE =
  'border-t border-tactical-border bg-tactical-surface text-tactical-text';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tactical-primary/70 focus-visible:ring-offset-1 focus-visible:ring-offset-tactical-surface';

const BUTTON_FRAME = `relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[13px] font-medium transition-colors ${FOCUS_RING}`;

/** 44px for coarse (and unknown) pointers, the dense 36px for a mouse. */
const BUTTON_BASE = `${BUTTON_FRAME} min-h-11 lg:pointer-fine:min-h-9`;

export const ORDER_BUTTON = `${BUTTON_BASE} cursor-pointer border-tactical-border bg-tactical-surface-raised text-tactical-text hover:border-tactical-primary/55 hover:text-tactical-text-strong`;

export const ADVANCE_BUTTON = `${BUTTON_BASE} cursor-pointer border-tactical-primary/70 bg-tactical-primary/15 text-tactical-primary hover:bg-tactical-primary/25`;

export const RISKY_BUTTON = `${BUTTON_BASE} cursor-pointer border-tactical-danger/35 bg-transparent text-tactical-danger hover:border-tactical-danger/70 hover:bg-tactical-danger/10`;

const GATED_TONE =
  'cursor-not-allowed border-tactical-border/60 bg-transparent text-tactical-text-muted';

export const GATED_BUTTON = `${BUTTON_BASE} ${GATED_TONE}`;

/** Disabled row inside the locked-orders list: not a touch target, so it stays dense. */
export const LOCKED_ORDER_BUTTON = `${BUTTON_FRAME} ${GATED_TONE} h-7 self-start border-transparent px-1`;

export const QUIET_BUTTON = `${BUTTON_BASE} cursor-pointer border-tactical-border bg-transparent text-tactical-text-secondary hover:border-tactical-border-strong hover:text-tactical-text aria-expanded:border-tactical-border-strong aria-expanded:text-tactical-text`;

/** A phone has no keyboard, and no room for the key. */
export const HOTKEY_CHIP =
  'max-sm:hidden rounded border border-tactical-border px-1 font-mono text-[10px] leading-4 text-tactical-text-muted';

export const POPOVER_PANEL =
  'absolute right-0 bottom-full z-30 mb-2 max-h-[50vh] w-[min(22rem,calc(100vw-2rem))] overflow-y-auto rounded-lg border border-tactical-border bg-tactical-surface p-2 text-tactical-text shadow-xl shadow-black/50 focus:outline-none';

export const SECTION_LABEL =
  'px-1 pt-1 text-[10px] font-semibold tracking-[0.12em] text-tactical-text-muted uppercase';

export const DIVIDER = 'h-5 w-px shrink-0 bg-tactical-border';
