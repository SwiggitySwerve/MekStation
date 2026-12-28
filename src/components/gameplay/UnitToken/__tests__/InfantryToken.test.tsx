/**
 * Tests for InfantryToken — stack icon + trooper count + motive badge +
 * platoon stack indicator.
 *
 * Focuses on behaviours not already exercised by UnitTokenForType tests:
 *   - Trooper count label reflects infantryCount (counter decrements)
 *   - Motive-type badge mapping (FT / MT / JP / MZ / BS)
 *   - Stack indicator "×N" appears only when platoonCount > 1
 *   - Destroyed overlay
 */

import { screen } from '@testing-library/react';
import React from 'react';

import type { IInfantryToken } from '@/types/gameplay';

import {
  Facing,
  GameSide,
  InfantryMotiveType,
  TokenUnitType,
} from '@/types/gameplay';

import { InfantryToken } from '../InfantryToken';
import { EMPTY_EVENT_STATE } from '../tokenTypes';
import { renderInSvg } from './renderInSvg.test-helpers';

function makeInfantryToken(
  overrides: Partial<IInfantryToken> = {},
): IInfantryToken {
  return {
    unitId: 'inf-1',
    name: 'Test Infantry',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'INF-1',
    unitType: TokenUnitType.Infantry,
    infantryCount: 28,
    platoonCount: 1,
    infantryMotiveType: InfantryMotiveType.Foot,
    ...overrides,
  };
}

// -----------------------------------------------------------------------------
// Trooper-count label (counter decrements as troopers are lost)
// -----------------------------------------------------------------------------

describe('InfantryToken trooper count', () => {
  it('renders the provided infantryCount value', () => {
    const token = makeInfantryToken({ infantryCount: 15 });
    renderInSvg(<InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.getByTestId('infantry-count').textContent).toBe('15');
  });
});

describe('InfantryToken motive-type badge', () => {
  const cases: Array<[InfantryMotiveType, string]> = [
    [InfantryMotiveType.Foot, 'FT'],
    [InfantryMotiveType.Motorized, 'MT'],
    [InfantryMotiveType.Jump, 'JP'],
    [InfantryMotiveType.Mechanized, 'MZ'],
    [InfantryMotiveType.Beast, 'BS'],
  ];

  it.each(cases)('renders "%s" label for motive %s', (motive, expected) => {
    const token = makeInfantryToken({ infantryMotiveType: motive });
    const { container } = renderInSvg(
      <InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    const texts = Array.from(container.querySelectorAll('text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain(expected);
  });

  it('defaults to "FT" when motive type is undefined', () => {
    const token = makeInfantryToken({ infantryMotiveType: undefined });
    const { container } = renderInSvg(
      <InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />,
    );
    const texts = Array.from(container.querySelectorAll('text')).map(
      (t) => t.textContent,
    );
    expect(texts).toContain('FT');
  });
});

describe('InfantryToken stack indicator', () => {
  it('omits the stack indicator for a single platoon', () => {
    const token = makeInfantryToken({ platoonCount: 1 });
    renderInSvg(<InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.queryByTestId('infantry-stack-indicator')).toBeNull();
  });

  it('renders "×3" when three platoons share the hex', () => {
    const token = makeInfantryToken({ platoonCount: 3 });
    renderInSvg(<InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />);
    const indicator = screen.getByTestId('infantry-stack-indicator');
    expect(indicator.textContent).toBe('×3');
  });
});

describe('InfantryToken destroyed state', () => {
  it('renders destroyed overlay when isDestroyed is true', () => {
    const token = makeInfantryToken({ isDestroyed: true });
    renderInSvg(<InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.getByTestId('unit-destroyed-overlay')).toBeInTheDocument();
  });

  it('omits destroyed overlay when not destroyed', () => {
    const token = makeInfantryToken({ isDestroyed: false });
    renderInSvg(<InfantryToken token={token} eventState={EMPTY_EVENT_STATE} />);
    expect(screen.queryByTestId('unit-destroyed-overlay')).toBeNull();
  });
});
