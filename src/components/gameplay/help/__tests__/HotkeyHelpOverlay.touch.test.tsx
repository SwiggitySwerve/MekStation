/**
 * Live touch controls use Orders and the Mech name at every width.
 * On a standard board, tap selects and double-tap centres.
 */

import '@testing-library/jest-dom/jest-globals';
import { afterEach, describe, expect, it } from '@jest/globals';
import { render, screen, within } from '@testing-library/react';
import React from 'react';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { HotkeyHelpOverlay } from '../HotkeyHelpOverlay';

type Surface = NonNullable<React.ContextType<typeof BattleSurface>>;

const originalMatchMedia = window.matchMedia;

function mockPointer(coarse: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function surface(desktop: boolean): Surface {
  return {
    desktop,
    panel: null,
    hud: null,
    map: null,
    facing: null,
    menu: null,
    commit: null,
    inspect: () => undefined,
    activeId: null,
    focusedId: null,
    movementActor: null,
    canFocus: () => true,
    focusUnit: () => undefined,
  };
}

function renderIn(layout: 'compact' | 'desktop' | 'standard'): void {
  const overlay = <HotkeyHelpOverlay open onClose={() => undefined} />;
  render(
    layout === 'standard' ? (
      overlay
    ) : (
      <BattleSurface.Provider value={surface(layout === 'desktop')}>
        {overlay}
      </BattleSurface.Provider>
    ),
  );
}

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
        'On the 2D map, pinch to zoom and drag to pan. In 3D, drag to orbit.',
      ]);
    },
  );

  it('keeps tap-to-select and double-tap-to-centre on the standard board', () => {
    mockPointer(true);
    renderIn('standard');

    expect(touchLines()).toEqual([
      'Tap a hex to plot a move, then choose a mode in the movement orders and tap Lock In.',
      'Tap a unit to select it. Double-tap a unit on the 2D map to centre on it.',
      'On the 2D map, pinch to zoom and drag to pan. In 3D, drag to orbit.',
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
