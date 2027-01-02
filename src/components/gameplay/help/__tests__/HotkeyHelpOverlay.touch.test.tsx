/**
 * Live touch controls use Orders and the Mech name at every width.
 * On a standard board, tap selects and double-tap centres.
 */

import '@testing-library/jest-dom/jest-globals';
import { afterEach, describe, expect, it } from '@jest/globals';
import { screen, within } from '@testing-library/react';

import {
  mockPointer,
  originalMatchMedia,
  renderIn,
} from './hotkeyHelp.test-helpers';

function touchLines(): string[] {
  return within(screen.getByTestId('hotkey-group-touch'))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '');
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  window.localStorage.clear();
});

describe('HotkeyHelpOverlay on touch', () => {
  it('leads with touch help and keeps the modal semantics', () => {
    mockPointer(true);
    renderIn('compact');

    const dialog = screen.getByRole('dialog', {
      name: 'Touch and Keyboard Help',
    });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Close shortcuts help' }),
    );
    expect(
      dialog.firstElementChild?.nextElementSibling?.firstElementChild,
    ).toBe(screen.getByTestId('hotkey-group-touch'));
  });

  // BudgetResolver's movement-lock-in-btn reads "Lock In"; "commit" is not a
  // control the player can find.
  it.each(['compact', 'desktop'] as const)(
    'names the shared movement, roster and model controls in %s play',
    (layout) => {
      mockPointer(true);
      renderIn(layout);

      expect(touchLines()).toEqual([
        layout === 'compact'
          ? 'Tap a hex to plot a move, tap the speed button to choose a speed, then tap the gold check.'
          : 'Tap a hex to plot a move, choose a speed, then tap the gold check.',
        'Tap a unit model to see its details.',
        'Tap the Mech name to see your roster. Pick an ally to focus the camera or tap the focused ally to see the battlefield.',
        'Pinch to zoom. On the 2D map, drag to pan. In 3D, drag to turn and use two fingers to slide.',
      ]);
    },
  );

  it('keeps tap-to-select and double-tap-to-centre on the standard board', () => {
    mockPointer(true);
    renderIn('standard');

    expect(touchLines()).toEqual([
      'Tap a hex to plot a move, then choose a mode in the movement orders and tap Lock In.',
      'Tap a unit to select it. Double-tap a unit on the 2D map to centre on it.',
      'Pinch to zoom. On the 2D map, drag to pan. In 3D, drag to turn and use two fingers to slide.',
    ]);
  });
});

describe('HotkeyHelpOverlay on a fine pointer', () => {
  it('keeps the keyboard-only dialog in every layout', () => {
    mockPointer(false);
    renderIn('compact');

    expect(
      screen.getByRole('dialog', { name: 'Keyboard Shortcuts' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('hotkey-group-touch')).not.toBeInTheDocument();
  });
});
