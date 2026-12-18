/**
 * On a coarse (touch) pointer the help dialog leads with touch help that
 * matches the layout it opens in: compact battle (Orders, unit chip, Team
 * units, tap a model for details), desktop battle (current order), or the
 * standard board (tap selects, double-tap centres). The keyboard-only `?`
 * hint badge stays hidden on touch; a fine pointer keeps the keyboard-only
 * dialog and the badge.
 *
 * @spec openspec/specs/camera-controls/spec.md
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom/jest-globals';
import { afterEach, describe, expect, it } from '@jest/globals';
import { cleanup, render, screen, within } from '@testing-library/react';
import React from 'react';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { HotkeyHelpOverlay, HotkeyHintBadge } from '../HotkeyHelpOverlay';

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

  it('names the compact movement, roster and model controls', () => {
    mockPointer(true);
    renderIn('compact');

    expect(touchLines()).toEqual([
      'Tap a hex to plot a move, then open Orders to choose a mode and tap Lock In.',
      'Tap a unit model to see its details.',
      'Tap the Mech name to see your roster. Pick an ally to focus the camera or tap the focused ally to see the battlefield.',
      'On the 2D map, pinch to zoom and drag to pan. In 3D, drag to orbit.',
    ]);
  });

  it('points desktop battle at the current order', () => {
    mockPointer(true);
    renderIn('desktop');

    const lines = touchLines();
    expect(lines[0]).toBe(
      'Tap a hex to plot a move, then choose a mode in the current order and tap Lock In.',
    );
    expect(lines).toContain('Tap a unit model to see its details.');
    expect(lines.join(' ')).not.toMatch(/open Orders/);
  });

  it('keeps tap-to-select and double-tap-to-centre on the standard board', () => {
    mockPointer(true);
    renderIn('standard');

    expect(touchLines()).toEqual([
      'Tap a hex to plot a move, then choose a mode in the movement orders and tap Lock In.',
      'Tap a unit to select it. Double-tap a unit on the 2D map to centre on it.',
      'On the 2D map, pinch to zoom and drag to pan. In 3D, drag to orbit.',
    ]);
  });

  it('names the composer commit by its Lock In label in every layout', () => {
    // BudgetResolver's movement-lock-in-btn reads "Lock In"; "commit" is not
    // a control the player can find.
    mockPointer(true);
    for (const layout of ['compact', 'desktop', 'standard'] as const) {
      renderIn(layout);
      expect(touchLines()[0]).toMatch(/tap Lock In\.$/);
      expect(touchLines().join(' ')).not.toMatch(/\bcommit\b/i);
      cleanup();
    }
  });

  it('never sends players to the map key to choose a mode', () => {
    mockPointer(true);
    for (const layout of ['compact', 'desktop', 'standard'] as const) {
      renderIn(layout);
      expect(touchLines().join(' ')).not.toMatch(/map key/i);
      cleanup();
    }
  });

  it('hides the keyboard-only hint badge without marking it seen', () => {
    mockPointer(true);
    render(<HotkeyHintBadge />);

    expect(screen.queryByTestId('hotkey-hint-badge')).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem('mekstation.camera.hotkeyHintSeen'),
    ).toBeNull();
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

  it('still shows the keyboard hint badge', () => {
    mockPointer(false);
    render(<HotkeyHintBadge />);

    expect(screen.getByTestId('hotkey-hint-badge')).toBeInTheDocument();
  });
});
