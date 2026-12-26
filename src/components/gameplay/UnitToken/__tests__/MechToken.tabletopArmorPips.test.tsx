/**
 * Armour pips show only projected damage data, in every map view. The live map
 * adapter (`unitStateToToken`) supplies no `armorPipState`, so its tokens draw
 * no ring; a supplied state draws exactly.
 */

import { render } from '@testing-library/react';
import React from 'react';

import type {
  ArmorPipState,
  BipedPipLocation,
  IMechToken,
  IUnitGameState,
  PipLocationState,
} from '@/types/gameplay';

import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';

import { MechToken } from '../MechToken';

const EVENT_STATE = {
  destroyed: false,
  pilotHitCount: 0,
  unconscious: false,
  killed: false,
  critCount: 0,
  damageEntries: [],
} as unknown as Parameters<typeof MechToken>[0]['eventState'];

/** An ordinary live-adapter mech token, as the tabletop map receives it. */
function liveAdapterToken(): IMechToken {
  const state: IUnitGameState = {
    id: 'live-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: { head: 9, center_torso: 20 },
    structure: { head: 3, center_torso: 16 },
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  };
  const token = unitStateToToken(
    'live-1',
    state,
    { name: 'Wolverine WVR-6R', side: GameSide.Player, unitType: 'BattleMech' },
    { isActiveTarget: true },
  );
  if (token.unitType !== TokenUnitType.Mech) {
    throw new Error(`expected a mech token, got ${token.unitType}`);
  }
  return token;
}

const SUPPLIED: Record<BipedPipLocation, PipLocationState> = {
  head: 'full',
  centerTorso: 'partial',
  leftTorso: 'structure',
  rightTorso: 'destroyed',
  leftArm: 'full',
  rightArm: 'partial',
  leftLeg: 'missing',
  rightLeg: 'full',
};
const SUPPLIED_STATE: ArmorPipState = {
  archetype: 'humanoid',
  locations: SUPPLIED,
};

function draw(tabletop: boolean, token: IMechToken): HTMLElement {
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

function pipStates(c: HTMLElement): Record<string, string | null> {
  return Object.fromEntries(
    Array.from(c.querySelectorAll('[data-pip-location]')).map((el) => [
      el.getAttribute('data-pip-location'),
      el.getAttribute('data-pip-state'),
    ]),
  );
}

describe('MechToken tabletop armour pips', () => {
  it('draws no pip ring for a live adapter token without projected pip data', () => {
    const token = liveAdapterToken();
    expect(token.armorPipState).toBeUndefined();
    const c = draw(true, token);
    expect(c.querySelector('[data-testid="armor-pip-ring"]')).toBeNull();
    expect(c.querySelector('[data-pip-state]')).toBeNull();
    // The miniature and target overlay still draw.
    expect(c.querySelector('[data-testid="tabletop-mech"]')).not.toBeNull();
    expect(
      c.querySelector('[data-testid="unit-active-target-pulse"]'),
    ).not.toBeNull();
  });

  it('draws every supplied state exactly on tabletop', () => {
    const c = draw(true, {
      ...liveAdapterToken(),
      armorPipState: SUPPLIED_STATE,
    });
    expect(c.querySelector('[data-testid="armor-pip-ring"]')).not.toBeNull();
    expect(pipStates(c)).toEqual({
      head: 'full',
      centerTorso: 'partial',
      leftTorso: 'structure',
      rightTorso: 'destroyed',
      leftArm: 'full',
      rightArm: 'partial',
      rightLeg: 'full',
    });
  });

  it('draws a supplied all-full state on tabletop', () => {
    const allFull = Object.fromEntries(
      Object.keys(SUPPLIED).map((k) => [k, 'full']),
    ) as Record<BipedPipLocation, PipLocationState>;
    const c = draw(true, {
      ...liveAdapterToken(),
      armorPipState: { archetype: 'humanoid', locations: allFull },
    });
    const states = Object.values(pipStates(c));
    expect(states).toHaveLength(8);
    expect(states.every((s) => s === 'full')).toBe(true);
  });

  it('draws a ring on the flat map only for a token with a state', () => {
    const token = liveAdapterToken();
    const without = draw(false, token);
    expect(without.querySelector('[data-testid="mech-sprite"]')).not.toBeNull();
    expect(without.querySelector('[data-testid="armor-pip-ring"]')).toBeNull();

    const damaged = draw(false, { ...token, armorPipState: SUPPLIED_STATE });
    expect(pipStates(damaged)).toEqual({
      head: 'full',
      centerTorso: 'partial',
      leftTorso: 'structure',
      rightTorso: 'destroyed',
      leftArm: 'full',
      rightArm: 'partial',
      rightLeg: 'full',
    });
  });
});
