/**
 * MechToken in tabletop mode swaps the flat sprite and its designation text
 * for the projected TabletopMech, and keeps every status, armour and target
 * overlay. Outside tabletop mode nothing changes.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import { render } from '@testing-library/react';
import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { MechToken } from '../MechToken';

const EVENT_STATE = {
  destroyed: false,
  pilotHitCount: 0,
  unconscious: false,
  killed: false,
  critCount: 0,
  damageEntries: [],
} as unknown as Parameters<typeof MechToken>[0]['eventState'];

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

function draw(tabletop: boolean, token: IMechToken = TOKEN): HTMLElement {
  const ui = <MechToken token={token} eventState={EVENT_STATE} />;
  return render(
    <svg>
      {tabletop ? (
        <TabletopProjectionContext.Provider
          value={createTabletopProjection([{ q: 0, r: 0 }], new Map(), 0)}
        >
          {ui}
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
