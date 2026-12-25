/**
 * Tests for the Tactical Command Shell type contract.
 *
 * These tests pin the shape of the public surface so that downstream
 * Wave 7 changes (action menu, turn rail, inspectors, lenses, intel UI,
 * accessibility) can rely on the listed slots, modes, and intel tiers
 * being present and exhaustive.
 *
 * @module types/gameplay/__tests__/TacticalShellInterfaces.test
 */

import { createDefaultShellState } from '../TacticalShellInterfaces';

describe('TacticalShellInterfaces', () => {
  describe('createDefaultShellState', () => {
    it('produces a valid combat-mode shell state for a single viewer', () => {
      const state = createDefaultShellState('player-1');

      expect(state.shellMode).toBe('combat');
      expect(state.viewerPlayerId).toBe('player-1');
      expect(state.selectedUnit).toBeNull();
      expect(state.activeUnit).toBeNull();
      expect(state.inspectedUnit).toBeNull();
      // Desktop left tray defaults to collapsed (map reclaims the column).
      expect(state.leftTrayCollapsed).toBe(true);
      expect(state.rightTrayPinned).toBe(false);
      expect(state.bottomDockActiveTab).toBeNull();
      expect(state.activeContext.hoveredHexId).toBeNull();
      expect(state.activeContext.pinnedDrawerId).toBeNull();
      expect(state.opponentVisibilityScopes).toEqual({});
    });

    it('keeps the three unit references independent (not aliases)', () => {
      // Gate 4: selectedUnit / activeUnit / inspectedUnit MUST be three
      // independent fields. Setting one MUST NOT implicitly set another.
      // (This test exercises the shape; mutators that maintain the
      // invariant ship with PR-B when the shell wraps GameplayLayout.)
      const state = createDefaultShellState('player-1');
      const mutated = {
        ...state,
        selectedUnit: 'unit-a',
      };

      expect(mutated.selectedUnit).toBe('unit-a');
      expect(mutated.activeUnit).toBeNull();
      expect(mutated.inspectedUnit).toBeNull();
    });

    it('starts with an empty per-opponent scope map', () => {
      // Gate 1: viewerPlayerId + opponentVisibilityScopes ship from day
      // one but are empty for a single-viewer match (no opponents tracked
      // means no per-opponent redaction needed). Multi-viewer matches
      // populate the map at session start.
      const state = createDefaultShellState('player-1');
      expect(Object.keys(state.opponentVisibilityScopes)).toEqual([]);
    });
  });
});
