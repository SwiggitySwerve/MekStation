/**
 * Single-owner contract for tactical shortcuts: posture keys never share a
 * key with a board camera/overlay key, every posture has exactly one key, and
 * the dock's Evade command shows the same key the composer listens for.
 */

import { describe, expect, it } from '@jest/globals';

import { MovementTraversalCommands } from '@/components/gameplay/TacticalActionDock/commands/movementTraversalCommands';
import {
  PAN_DIRECTION_BY_KEY,
  TOGGLE_BY_KEY,
  ZOOM_BY_KEY,
} from '@/hooks/useGameplayHotkeys';

import {
  HOTKEY_HELP_TITLE_ID,
  isAnyDialogOpen,
  isOneShotShortcutBlocked,
  isShortcutOwnedElsewhere,
  MAP_ROTATE_LEFT_KEY,
  MAP_ROTATE_RIGHT_KEY,
  POSTURE_SHORTCUTS,
  postureActionForKey,
  postureShortcutFor,
} from '../tacticalShortcuts';

/** Camera and overlay keys of the board handler, plus the rotation keys. */
const BOARD_SHORTCUT_KEYS: readonly string[] = [
  ...Object.keys(PAN_DIRECTION_BY_KEY),
  ...Object.keys(ZOOM_BY_KEY),
  ...Object.keys(TOGGLE_BY_KEY),
  MAP_ROTATE_LEFT_KEY,
  MAP_ROTATE_RIGHT_KEY,
];

describe('tactical shortcut owner', () => {
  it('keeps posture keys disjoint from board camera and overlay keys', () => {
    const postureKeys = POSTURE_SHORTCUTS.map((entry) => entry.key);
    expect(new Set(postureKeys).size).toBe(postureKeys.length);
    for (const key of postureKeys) {
      expect(BOARD_SHORTCUT_KEYS).not.toContain(key);
    }
    for (const key of BOARD_SHORTCUT_KEYS) {
      expect(postureActionForKey(key)).toBeNull();
      expect(postureActionForKey(key.toLowerCase())).toBeNull();
    }
  });

  it('resolves posture keys case-insensitively and nothing else', () => {
    for (const { action, key } of POSTURE_SHORTCUTS) {
      expect(postureActionForKey(key)).toBe(action);
      expect(postureActionForKey(key.toLowerCase())).toBe(action);
    }
    expect(postureActionForKey('Backspace')).toBeNull();
    expect(postureActionForKey('Enter')).toBeNull();
  });

  it('blocks one-shot posture and waypoint keys while the shortcuts help is open', () => {
    const press = (key: string) => new KeyboardEvent('keydown', { key });
    expect(isOneShotShortcutBlocked(press('p'))).toBe(false);

    const help = document.createElement('div');
    help.setAttribute('role', 'dialog');
    help.setAttribute('aria-labelledby', HOTKEY_HELP_TITLE_ID);
    document.body.appendChild(help);
    try {
      expect(isOneShotShortcutBlocked(press('p'))).toBe(true);
      expect(isOneShotShortcutBlocked(press('Backspace'))).toBe(true);
    } finally {
      help.remove();
    }
  });

  it('blocks one-shot keys behind a non-orders compact battle panel only', () => {
    const press = (key: string) => new KeyboardEvent('keydown', { key });
    const panel = document.createElement('section');
    document.body.appendChild(panel);
    try {
      // Closed panel: CompactBattle renders no data-battle-panel attribute.
      expect(isOneShotShortcutBlocked(press('p'))).toBe(false);
      panel.setAttribute('data-battle-panel', 'orders');
      expect(isOneShotShortcutBlocked(press('p'))).toBe(false);
      expect(isOneShotShortcutBlocked(press('Backspace'))).toBe(false);
      for (const surface of ['menu', 'map', 'roster', 'unit', 'log', 'team']) {
        panel.setAttribute('data-battle-panel', surface);
        expect(isOneShotShortcutBlocked(press('p'))).toBe(true);
        expect(isOneShotShortcutBlocked(press('Backspace'))).toBe(true);
      }
    } finally {
      panel.remove();
    }
  });

  it('blocks one-shot keys on auto-repeat and command chords', () => {
    const press = (init: KeyboardEventInit) =>
      new KeyboardEvent('keydown', init);
    expect(isOneShotShortcutBlocked(press({ key: 'Backspace' }))).toBe(false);
    expect(
      isOneShotShortcutBlocked(press({ key: 'Backspace', repeat: true })),
    ).toBe(true);
    for (const chord of ['ctrlKey', 'metaKey', 'altKey'] as const)
      expect(isOneShotShortcutBlocked(press({ key: 'p', [chord]: true }))).toBe(
        true,
      );
  });

  it('gives a visible board context menu every global keystroke and phase commit', () => {
    const press = (key: string) => new KeyboardEvent('keydown', { key });
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.appendChild(menu);
    try {
      for (const key of ['p', 'Backspace', 'w', 'Enter', ' ']) {
        expect(isShortcutOwnedElsewhere(press(key))).toBe(true);
        expect(isOneShotShortcutBlocked(press(key))).toBe(true);
      }
      expect(isAnyDialogOpen()).toBe(true);
    } finally {
      menu.remove();
    }
    expect(isShortcutOwnedElsewhere(press('w'))).toBe(false);
    expect(isOneShotShortcutBlocked(press('p'))).toBe(false);
    expect(isAnyDialogOpen()).toBe(false);
  });

  it('ignores hidden menus and non-menu roles when deciding ownership', () => {
    const press = (key: string) => new KeyboardEvent('keydown', { key });
    const hiddenMenus: Array<(menu: HTMLElement, host: HTMLElement) => void> = [
      (menu) => menu.setAttribute('hidden', ''),
      (menu) => (menu.style.visibility = 'hidden'),
      (_menu, host) => (host.style.display = 'none'),
      (_menu, host) => host.setAttribute('aria-hidden', 'true'),
      (_menu, host) => host.setAttribute('inert', ''),
    ];
    for (const hide of hiddenMenus) {
      const host = document.createElement('div');
      const menu = document.createElement('div');
      menu.setAttribute('role', 'menu');
      host.appendChild(menu);
      document.body.appendChild(host);
      try {
        hide(menu, host);
        expect(isShortcutOwnedElsewhere(press('w'))).toBe(false);
        expect(isOneShotShortcutBlocked(press('p'))).toBe(false);
        expect(isAnyDialogOpen()).toBe(false);
      } finally {
        host.remove();
      }
    }
    for (const role of ['menubar', 'listbox', 'toolbar', 'menuitem']) {
      const element = document.createElement('div');
      element.setAttribute('role', role);
      document.body.appendChild(element);
      try {
        expect(isShortcutOwnedElsewhere(press('w'))).toBe(false);
        expect(isAnyDialogOpen()).toBe(false);
      } finally {
        element.remove();
      }
    }
  });

  it('gives the dock Evade command the composer Evade key', () => {
    const evade = MovementTraversalCommands.find(
      (command) => command.id === 'movement.evade',
    );
    expect(evade?.hotkey).toBe(postureShortcutFor('EVADE').key);
  });
});
