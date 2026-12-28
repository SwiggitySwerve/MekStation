/**
 * Pointer stub and battle-surface render shared by the Help overlay suites.
 * Each suite restores `originalMatchMedia` after its cases.
 */

import { render } from '@testing-library/react';
import React from 'react';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { HotkeyHelpOverlay } from '../HotkeyHelpOverlay';

type Surface = NonNullable<React.ContextType<typeof BattleSurface>>;

export const originalMatchMedia = window.matchMedia;

export function mockPointer(coarse: boolean): void {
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

export function renderIn(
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
