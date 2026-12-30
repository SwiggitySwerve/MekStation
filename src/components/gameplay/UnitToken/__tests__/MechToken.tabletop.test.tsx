/**
 * MechToken in tabletop mode swaps the flat sprite and its designation text
 * for the projected TabletopMech, and keeps every status, armour and target
 * overlay. Outside tabletop mode nothing changes.
 */

import { act, render } from '@testing-library/react';
import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import {
  TabletopProjectionContext,
  TabletopScaleContext,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { MechToken } from '../MechToken';
import { EMPTY_EVENT_STATE as EVENT_STATE } from '../tokenTypes';
import { renderUnitTokenForType } from '../UnitTokenForType.renderers';

const TOKEN: IMechToken = {
  unitId: 'm1',
  name: 'Wolverine WVR-6R',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.South,
  isSelected: true,
  isValidTarget: true,
  isActiveTarget: true,
  isDestroyed: false,
  designation: 'WVR-6R',
  unitType: TokenUnitType.Mech,
};

function draw(
  tabletop: boolean,
  token: IMechToken = TOKEN,
  eventState = EVENT_STATE,
): HTMLElement {
  // The dispatcher's renderer adds the damage feedback over the Mech token.
  const ui = renderUnitTokenForType(token, eventState);
  return render(
    <svg>
      {tabletop ? (
        <TabletopProjectionContext.Provider
          value={createTabletopProjection([{ q: 0, r: 0 }], new Map(), 0)}
        >
          <TabletopScaleContext.Provider value={0.5}>
            {ui}
          </TabletopScaleContext.Provider>
        </TabletopProjectionContext.Provider>
      ) : (
        ui
      )}
    </svg>,
  ).container;
}

const has = (c: HTMLElement, id: string): boolean =>
  c.querySelector(`[data-testid="${id}"]`) !== null;

describe('MechToken tabletop mode', () => {
  it('draws the projected miniature without sprite or designation text', () => {
    const c = draw(true);
    expect(has(c, 'tabletop-mech')).toBe(true);
    expect(has(c, 'mech-sprite')).toBe(false);
    expect(c.querySelector('text')).toBeNull();
  });

  it.each([
    ['below the miniature on the tabletop, clear of its name tag', true],
    ['above the token on the flat board', false],
  ])('starts the damage number %s', (_name, tabletop) => {
    jest.useFakeTimers();
    try {
      const c = draw(tabletop, TOKEN, {
        ...EVENT_STATE,
        damageEntries: [{ id: 'hit', amount: 20, location: 'CTR' }],
      });
      act(() => void jest.advanceTimersByTime(1));
      const number = c.querySelector('[data-testid="damage-floater"] text')!;
      expect(number.textContent).toBe('-20 CTR');
      const start = Number(number.getAttribute('y'));
      if (tabletop) {
        expect(start).toBeGreaterThan(30);
        expect(number.closest('[data-tabletop-upright]')).not.toBeNull();
        expect(number.closest('[transform*="scale(2)"]')).not.toBeNull();
      } else expect(start).toBe(-30);
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps target and armour overlays', () => {
    // Tabletop draws pips only from projected data (see
    // MechToken.tabletopArmorPips.test.tsx), so supply a damaged state.
    const c = draw(true, {
      ...TOKEN,
      isSelected: false,
      armorPipState: {
        archetype: 'humanoid',
        locations: {
          head: 'full',
          centerTorso: 'partial',
          leftTorso: 'full',
          rightTorso: 'full',
          leftArm: 'full',
          rightArm: 'full',
          leftLeg: 'full',
          rightLeg: 'full',
        },
      },
    });
    expect(has(c, 'unit-active-target-pulse')).toBe(true);
    const valid = draw(true, {
      ...TOKEN,
      isSelected: false,
      isActiveTarget: false,
    });
    expect(has(valid, 'unit-valid-target-ring')).toBe(true);
    expect(c.querySelector('[data-testid^="armor-pip"]')).not.toBeNull();
  });

  it('keeps the destroyed cross on a wreck', () => {
    const c = draw(true, { ...TOKEN, isDestroyed: true });
    expect(
      c
        .querySelector('[data-testid="tabletop-mech"]')
        ?.getAttribute('data-posture'),
    ).toBe('wrecked');
    expect(c.querySelector('[data-testid*="destroyed"]')).not.toBeNull();
  });

  it('leaves the flat sprite and label outside tabletop mode', () => {
    const c = draw(false);
    expect(has(c, 'mech-sprite')).toBe(true);
    expect(has(c, 'tabletop-mech')).toBe(false);
    expect(c.querySelector('text')?.textContent).toBe('WVR-6R');
  });
});
