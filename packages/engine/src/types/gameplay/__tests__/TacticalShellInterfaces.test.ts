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
  });
});
