/**
 * Every PlayableBattle, compact or full desktop, opens the existing Help
 * dialog with a short Battle Screen guide to its round controls. The
 * standard board keeps the dialog without it, and nothing renders while Help
 * is closed. A fine pointer also learns that clicks stand in for taps.
 */

import '@testing-library/jest-dom/jest-globals';
import { afterEach, describe, expect, it } from '@jest/globals';
import { screen, within } from '@testing-library/react';

import {
  mockPointer,
  originalMatchMedia,
  renderIn,
} from './hotkeyHelp.test-helpers';

function guideText(): string {
  return within(screen.getByTestId('hotkey-group-battle-screen'))
    .getAllByRole('listitem')
    .map((item) => item.textContent ?? '')
    .join(' ');
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  window.localStorage.clear();
});

describe('HotkeyHelpOverlay battle screen guide', () => {
  it.each([true, false])(
    'adds a titled guide to compact battle help (coarse pointer %s)',
    (coarse) => {
      mockPointer(coarse);
      renderIn('compact');

      const dialog = screen.getByRole('dialog');
      const guide = within(dialog).getByTestId('hotkey-group-battle-screen');
      expect(
        within(guide).getByRole('heading', { name: 'Battle Screen' }),
      ).toBeInTheDocument();
      // Modal contract is unchanged: Close still takes focus on open.
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Close shortcuts help' }),
      );
      // Keyboard groups still follow it.
      expect(screen.getByTestId('hotkey-group-camera')).toBeInTheDocument();
    },
  );

  it.each(['compact', 'desktop'] as const)(
    'shows wheel shortcuts and explains how to hold fire in %s play',
    (layout) => {
      mockPointer(false);
      renderIn(layout);
      const combat = screen.getByTestId('hotkey-group-combat');
      expect(combat).toHaveTextContent(/Browse.*weapon wheel/i);
      expect(combat).toHaveTextContent(/Enter.*Space.*choose.*weapon/i);
      expect(combat).not.toHaveTextContent(/weapon slots/i);
      expect(guideText()).toMatch(/Undo.*last shot.*Hold Fire/i);
      expect(guideText()).toMatch(/Hold Fire.*empty|no shots.*Hold Fire/i);
    },
  );

  it('pairs each shot symbol with its meaning inside the compact guide', () => {
    renderIn('compact');
    const key = screen.getByRole('list', { name: 'Shot symbols' });
    for (const [symbol, text] of [
      ['pilot', 'Pilot gunnery'],
      ['range', 'Range'],
      ['cover', 'Cover'],
      ['obstruction', 'Obstruction'],
      ['roll', 'Roll needed'],
      ['expected', 'Expected damage'],
    ]) {
      const item = key.querySelector('[data-shot-symbol="' + symbol + '"]');
      expect(item).toHaveTextContent(text);
      expect(item?.querySelector('svg')).toBeInTheDocument();
    }
  });

  it('leaves the standard board help without the guide', () => {
    mockPointer(true);
    renderIn('standard');

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByText(/weapon wheel/i)).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('hotkey-group-battle-screen'),
    ).not.toBeInTheDocument();
  });

  it.each([true, false])(
    'gives the full desktop battle the same round-control guide (coarse pointer %s)',
    (coarse) => {
      mockPointer(coarse);
      renderIn('desktop');
      const text = guideText();

      expect(text).toMatch(/Battle menu, Map, Terrain and Targeting/);
      expect(text).toMatch(/On the left side you can enter fullscreen/);
      expect(text).toMatch(/bottom center.*turn the board/i);
      expect(text).toMatch(/arrows beneath the tilted boards/i);
      expect(text).toMatch(/checked hex.*Hold Position/i);
      expect(text).toMatch(/crossed-out gun.*Hold Fire/i);
      expect(
        screen.getByRole('list', { name: 'Shot symbols' }),
      ).toBeInTheDocument();
      expect(/mouse wheel zooms/.test(text)).toBe(!coarse);
    },
  );

  it('tells a mouse user in compact battle that clicks stand in for taps', () => {
    mockPointer(false);
    renderIn('compact');
    expect(guideText()).toMatch(/click wherever this guide says tap/);
  });

  it('renders no guide copy while Help is closed', () => {
    mockPointer(true);
    renderIn('compact', false);

    expect(
      screen.queryByTestId('hotkey-group-battle-screen'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Battle Screen/)).not.toBeInTheDocument();
  });
});
