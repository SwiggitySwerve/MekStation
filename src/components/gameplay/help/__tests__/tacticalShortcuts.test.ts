/**
 * Single-owner contract for tactical shortcuts: posture keys never share a
 * key with a board camera/overlay key, every posture has exactly one key, and
 * the dock's Evade command shows the same key the composer listens for.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 * @spec openspec/specs/camera-controls/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import { MovementTraversalCommands } from '@/components/gameplay/TacticalActionDock/commands/movementTraversalCommands';

import {
  BOARD_SHORTCUT_KEYS,
  POSTURE_SHORTCUTS,
  postureActionForKey,
  postureShortcutFor,
} from '../tacticalShortcuts';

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

  it('gives the dock Evade command the composer Evade key', () => {
    const evade = MovementTraversalCommands.find(
      (command) => command.id === 'movement.evade',
    );
    expect(evade?.hotkey).toBe(postureShortcutFor('EVADE').key);
  });
});
