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

// The shortcuts-help overlay deliberately keeps Escape and ? active.
// Other rendered modal dialogs own their keyboard events, including Space.
const INTERACTION_MODAL_SELECTOR =
  '[role="dialog"][aria-modal="true"]:not([aria-labelledby="hotkey-help-title"]), [role="alertdialog"][aria-modal="true"], dialog[open][aria-modal="true"]';

function isModalInteraction(target: EventTarget | null): boolean {
  // Keep ownership even if Escape removes the dialog before window receives it.
  if (target instanceof Element && target.closest(INTERACTION_MODAL_SELECTOR))
    return true;
  return document.querySelector(INTERACTION_MODAL_SELECTOR) !== null;
}

/**
 * True when a form field, an open modal dialog or an earlier handler owns the
 * keystroke, so no global gameplay shortcut may act on it.
 */
export function isShortcutOwnedElsewhere(event: KeyboardEvent): boolean {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    isTypingTarget(event.target) ||
    isModalInteraction(event.target)
  );
}

/** Ctrl / Cmd / Alt chords belong to the browser and OS, never to the board. */
export function hasCommandModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.metaKey || event.altKey;
}

/**
 * Guard for one-shot gameplay actions (posture, waypoint pop): also rejects
 * command chords and auto-repeat from a held key.
 */
export function isOneShotShortcutBlocked(event: KeyboardEvent): boolean {
  return (
    isShortcutOwnedElsewhere(event) || hasCommandModifier(event) || event.repeat
  );
}
