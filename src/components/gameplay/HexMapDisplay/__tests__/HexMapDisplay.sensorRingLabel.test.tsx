/**
 * Sensor ring accessible names read a range of one as "1 hex" and every
 * other range as "N hexes".
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import { render } from '@testing-library/react';
import React from 'react';

import type { IMechToken } from '@/types/gameplay';

import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { SensorRingsLayer } from '../HexMapDisplay.layers';

function scout(sensorRange: number): IMechToken {
  return {
    unitId: `scout-${sensorRange}`,
    name: 'Scout',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'SC',
    unitType: TokenUnitType.Mech,
    fogStatus: 'visible',
    sensorRange,
  };
}

describe('sensor ring range label', () => {
  it.each([
    [1, 'range 1 hex;'],
    [2, 'range 2 hexes;'],
  ])('names a range of %i as "%s"', (sensorRange, expected) => {
    const { getByTestId } = render(
      <svg>
        <SensorRingsLayer orderedTokens={[scout(sensorRange)]} />
      </svg>,
    );
    const ring = getByTestId(`sensor-ring-scout-${sensorRange}`);
    expect(ring.getAttribute('aria-label')).toContain(expected);
    expect(ring).toHaveAttribute(
      'data-sensor-range-hexes',
      String(sensorRange),
    );
  });
});
