/**
 * Every PlayableBattle, compact or full desktop, opens the existing Help
 * dialog with a short Battle Screen guide to its round controls. The
 * standard board keeps the dialog without it, and nothing renders while Help
 * is closed. A fine pointer also learns that clicks stand in for taps.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */

import '@testing-library/jest-dom/jest-globals';
import { afterEach, describe, expect, it } from '@jest/globals';
import { cleanup, render, screen, within } from '@testing-library/react';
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

function renderIn(
  layout: 'compact' | 'desktop' | 'standard',
  open = true,
): void {
  const overlay = <HotkeyHelpOverlay open={open} onClose={() => undefined} />;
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

  it('names the right rail in order and what each group holds', () => {
    mockPointer(true);
    renderIn('compact');
    const text = guideText();

    expect(text).toMatch(/Battle menu, Map, Terrain and Targeting/);
    expect(text).toMatch(/fullscreen/);
    expect(text).toMatch(/minimap/);
    expect(text).toMatch(/bottom center.*turn the board/i);
    expect(text).toMatch(/below the name.*allies/i);
    expect(text).toMatch(/tap the Mech name.*roster.*Record/i);
    expect(text).not.toMatch(/team button|below reset/i);
    expect(text).toMatch(/reset the view/);
    expect(text).toMatch(/Three lower edges mark partial cover/);
    expect(text).toMatch(/complete hex outline marks full cover/);
    expect(text).toMatch(/firing arcs, line of sight/);
    expect(text).toMatch(
      /Tap a group again to close it\. Layers you turned on stay on\./,
    );
  });

  it('explains the speeds, final facing and the explicit lock in', () => {
    mockPointer(true);
    renderIn('compact');
    const text = guideText();

    expect(text).toMatch(/bottom right/);
    expect(text).toMatch(/Tap or drag/);
    expect(text).toMatch(/> walk/);
    expect(text).toMatch(/>> run/);
    expect(text).toMatch(/>> pointing up for jump/);
    expect(text).toMatch(/Turn left or Turn right/);
    expect(text).toMatch(/Nothing moves until you tap the gold check/);
  });

  // @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
  it('explains both ways to aim, a persistent torso choice, undo and explicit Fire', () => {
    mockPointer(true);
    renderIn('compact');
    const text = guideText();
    expect(text).toMatch(/map or .*left.*chance/i);
    expect(text).toMatch(/target name.*compare/i);
    expect(text).toMatch(/weapon wheel.*drag/i);
    expect(text).toMatch(/number.*map/i);
    expect(text).toMatch(/tap .*weapon.*before.*aim/i);
    expect(text).toMatch(/next .*weapon.*Undo/i);
    expect(text).toMatch(/left, straight or right.*torso/i);
    expect(text).toMatch(/Fire sends.*volley/i);
  });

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

  it('explains the camera and the difference between a near miss and a cover hit', () => {
    mockPointer(true);
    renderIn('compact');
    const text = guideText();

    expect(text).toMatch(/left side/i);
    expect(text).toMatch(/near miss/i);
    expect(text).toMatch(/absorbed|stopped by cover/i);
    expect(text).not.toMatch(/stripes|solid gray/i);
  });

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
    cleanup();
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
      expect(
        screen.getByRole('list', { name: 'Shot symbols' }),
      ).toBeInTheDocument();
      expect(/mouse wheel zooms/.test(text)).toBe(!coarse);
      cleanup();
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
