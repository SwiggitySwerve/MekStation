/**
 * Tactical shortcut owner: the one place that names the player-facing
 * posture keys, the waypoint-pop key, the map camera-rotation keys and the
 * shared "who owns this keystroke" guard.
 *
 * Posture keys deliberately avoid every board key (WASD / arrows pan,
 * Q / E rotate the focused tabletop or isometric map, Shift+A arcs, M, L,
 * Space, +/-), so one keystroke never both pans the camera and edits the
 * movement composition. The composer listener, the palette chips, the dock's
 * Evade command and the help overlay all read the keys from here.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 * @spec openspec/specs/camera-controls/spec.md
 */

import type { PostureActionType } from '@/types/gameplay';

export interface IPostureShortcut {
  readonly action: PostureActionType;
  readonly label: string;
  /** Upper-case key-cap label; matching is case-insensitive. */
  readonly key: string;
}

export const POSTURE_SHORTCUTS: readonly IPostureShortcut[] = [
  { action: 'STAND_UP', label: 'Stand Up', key: 'U' },
  { action: 'CAREFUL_STAND', label: 'Careful Stand', key: 'C' },
  { action: 'HULL_DOWN', label: 'Hull Down', key: 'H' },
  { action: 'GO_PRONE', label: 'Go Prone', key: 'P' },
  { action: 'EVADE', label: 'Evade', key: 'V' },
];

export function postureShortcutFor(
  action: PostureActionType,
): IPostureShortcut {
  const shortcut = POSTURE_SHORTCUTS.find((entry) => entry.action === action);
  if (!shortcut) throw new Error(`No posture shortcut for ${action}`);
  return shortcut;
}

export function postureActionForKey(key: string): PostureActionType | null {
  const upper = key.length === 1 ? key.toUpperCase() : '';
  return POSTURE_SHORTCUTS.find((entry) => entry.key === upper)?.action ?? null;
}

/** Removes the last waypoint while the movement composer is active. */
export const REMOVE_LAST_WAYPOINT_KEY = 'Backspace';

/** Rotate the tabletop or isometric camera while the map has focus. */
export const MAP_ROTATE_LEFT_KEY = 'Q';
export const MAP_ROTATE_RIGHT_KEY = 'E';

/** Firing-arc overlay toggle; plain A (any case) pans left. */
export const ARC_TOGGLE_LABEL = 'Shift+A';

/**
 * Board camera / overlay keys handled by `useGameplayHotkeys` plus the
 * map-focused rotation keys. Posture keys must stay disjoint from these.
 */
export const BOARD_SHORTCUT_KEYS: readonly string[] = [
  'W',
  'A',
  'S',
  'D',
  MAP_ROTATE_LEFT_KEY,
  MAP_ROTATE_RIGHT_KEY,
  'M',
  'L',
];

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

/** Heading id that labels the shortcuts help dialog. */
export const HOTKEY_HELP_TITLE_ID = 'hotkey-help-title';

const HOTKEY_HELP_SELECTOR = `[role="dialog"][aria-labelledby="${HOTKEY_HELP_TITLE_ID}"]`;

// The shortcuts-help overlay deliberately keeps Escape and ? active for the
// board hotkeys. Other rendered modal dialogs own their keyboard events,
// including Space.
const INTERACTION_MODAL_SELECTOR = `[role="dialog"][aria-modal="true"]:not([aria-labelledby="${HOTKEY_HELP_TITLE_ID}"]), [role="alertdialog"][aria-modal="true"], dialog[open][aria-modal="true"]`;

/** True while the shortcuts help dialog is rendered. */
export function isHotkeyHelpOpen(): boolean {
  return document.querySelector(HOTKEY_HELP_SELECTOR) !== null;
}

const INTERACTIVE_CONTROL_SELECTOR =
  'button, a[href], input, textarea, select, summary, [contenteditable="true"], [role="button"], [role="link"], [role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="menu"], [role="checkbox"], [role="switch"], [role="tab"], [role="option"], [role="radio"]';

/** True when a focused control answers Space / Enter natively. */
export function isInteractiveControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest(INTERACTIVE_CONTROL_SELECTOR) !== null
  );
}

const ANY_DIALOG_SELECTOR =
  '[role="dialog"], [role="alertdialog"], dialog[open]';

const HIDDEN_ANCESTOR_SELECTOR = '[hidden], [aria-hidden="true"], [inert]';

function isRenderedVisibly(element: Element): boolean {
  if (element.closest(HIDDEN_ANCESTOR_SELECTOR)) return false;
  if (typeof element.checkVisibility === 'function')
    return element.checkVisibility({ visibilityProperty: true });
  // jsdom lacks checkVisibility; walk computed display / visibility.
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (window.getComputedStyle(node).display === 'none') return false;
  }
  return window.getComputedStyle(element).visibility !== 'hidden';
}

/**
 * True while a menu (hex / token context menu, top-bar menu) is visibly
 * open. Always-mounted menus hidden by CSS or `hidden` never count.
 */
function isVisibleMenuOpen(): boolean {
  return Array.from(document.querySelectorAll('[role="menu"]')).some(
    isRenderedVisibly,
  );
}

/**
 * True while any dialog, modal or not (record sheet drawer, GM intervention,
 * shortcuts help), or a visible menu is rendered; phase commits wait until it
 * closes.
 */
export function isAnyDialogOpen(): boolean {
  return (
    document.querySelector(ANY_DIALOG_SELECTOR) !== null || isVisibleMenuOpen()
  );
}

function isModalInteraction(target: EventTarget | null): boolean {
  // Keep ownership even if Escape removes the dialog before window receives it.
  if (target instanceof Element && target.closest(INTERACTION_MODAL_SELECTOR))
    return true;
  return document.querySelector(INTERACTION_MODAL_SELECTOR) !== null;
}

/**
 * True when a form field, an open modal dialog, a visible menu or an earlier
 * handler owns the keystroke, so no global gameplay shortcut may act on it.
 * The menu keeps Escape, arrows and Enter for its own close and native
 * keyboard navigation.
 */
export function isShortcutOwnedElsewhere(event: KeyboardEvent): boolean {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    isTypingTarget(event.target) ||
    isModalInteraction(event.target) ||
    isVisibleMenuOpen()
  );
}

/** Ctrl / Cmd / Alt chords belong to the browser and OS, never to the board. */
export function hasCommandModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/**
 * Guard for one-shot gameplay actions (posture, waypoint pop): also rejects
 * command chords, auto-repeat from a held key and any key while the shortcuts
 * help is open.
 */
export function isOneShotShortcutBlocked(event: KeyboardEvent): boolean {
  return (
    isShortcutOwnedElsewhere(event) ||
    hasCommandModifier(event) ||
    event.repeat ||
    isHotkeyHelpOpen() ||
    // A hidden composer never owns a command behind another compact surface.
    document.querySelector(
      '[data-battle-panel]:not([data-battle-panel="orders"])',
    ) !== null
  );
}
