/**
 * Tests: a +2 hill that blocks line of sight paints both its elevation
 * tab and its LOS blocker badge, and the two rectangles must not overlap.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/specs/terrain-rendering/spec.md
 */

import { render } from '@testing-library/react';
import * as React from 'react';

import type { MapProjectionMode } from '@/types/gameplay';
import type { ITacticalMapCombatLosBlockerReference } from '@/utils/gameplay/tacticalMapProjection';

import { HexCellBadgeStack } from '../HexCell.badgeStack';

const HILL = { q: 2, r: -1 };

const HILL_BLOCKER: ITacticalMapCombatLosBlockerReference = {
  targetHex: { q: 4, r: -2 },
  targetUnitIds: ['enemy-1'],
  losState: 'blocked',
  blocker: {
    hex: HILL,
    kind: 'elevation',
    reason: 'Intervening elevation +2 blocks line of sight',
  },
};

interface IRect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function rectOf(element: Element | null): IRect {
  const rect = element?.querySelector('rect');
  if (!rect) throw new Error('badge has no painted rectangle');
  const left = Number(rect.getAttribute('x'));
  const top = Number(rect.getAttribute('y'));
  return {
    left,
    top,
    right: left + Number(rect.getAttribute('width')),
    bottom: top + Number(rect.getAttribute('height')),
  };
}

function overlaps(a: IRect, b: IRect): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

function renderHillStack(projectionMode: MapProjectionMode) {
  return render(
    <svg>
      <HexCellBadgeStack
        x={100}
        y={100}
        hex={HILL}
        elevation={2}
        elevationLabel="+2"
        showElevationBadge
        terrainFeatures={[]}
        movementOptions={[]}
        projectionMode={projectionMode}
        combatLosBlockerFor={[HILL_BLOCKER]}
      />
    </svg>,
  );
}

describe('HexCell badge stack on a +2 LOS-blocking hill', () => {
  it.each<MapProjectionMode>(['topDown', 'tabletop'])(
    'keeps the elevation tab clear of the LOS blocker badge in %s',
    (projectionMode) => {
      const { getByTestId } = renderHillStack(projectionMode);
      const elevationTab = getByTestId('hex-elevation-label-2--1');
      const blockerBadge = getByTestId('hex-combat-los-blocker-badge-2--1');

      expect(elevationTab).toHaveAttribute('data-elevation-label', '+2');
      expect(blockerBadge).toHaveAttribute(
        'data-combat-los-blocker-kind',
        'elevation',
      );
      expect(blockerBadge).toHaveTextContent('LOS ELEV');
      expect(overlaps(rectOf(elevationTab), rectOf(blockerBadge))).toBe(false);
    },
  );
});
