import { render, screen } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { TabletopProjectionContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import {
  createTabletopProjection,
  projectTabletopVertex,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { UnitTokenForType } from '../UnitTokenForType';

const FACINGS = [0, 1, 2, 3, 4, 5] as const;

const FAMILIES = [
  TokenUnitType.Mech,
  TokenUnitType.Vehicle,
  TokenUnitType.Aerospace,
  TokenUnitType.ProtoMech,
] as const;

function token(unitType: TokenUnitType, facing: number, extra = {}) {
  return {
    unitId: 'u',
    unitType,
    name: 'Unit',
    designation: 'U-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: facing as Facing,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    vehicleMotionType: 'tracked',
    altitude: 3,
    velocity: 2,
    protoCount: 5,
    ...extra,
  } as unknown as IUnitToken;
}

/** Screen bearing of a marker's tip, its outermost point, with every rotate above it. */
function bearing(marker: Element): number {
  const [[x, y]] = marker
    .getAttribute('points')!
    .split(' ')
    .map((point) => point.split(',').map(Number))
    .sort((a, b) => Math.hypot(b[0], b[1]) - Math.hypot(a[0], a[1]));
  let degrees = (Math.atan2(x, -y) * 180) / Math.PI;
  for (let node: Element | null = marker; node; node = node.parentElement) {
    const turn = /rotate\((-?[\d.]+)/.exec(
      node.getAttribute('transform') ?? '',
    );
    if (turn) degrees += Number(turn[1]);
  }
  return Math.round((degrees + 360) % 360);
}

const show = (unit: IUnitToken) =>
  render(
    <svg>
      <UnitTokenForType token={unit} onClick={() => {}} />
    </svg>,
  );

describe('front marker', () => {
  describe.each(FAMILIES)('%s token', (unitType) => {
    it.each(FACINGS)('points along heading %i', (facing) => {
      show(token(unitType, facing));
      const marker = screen.getByTestId('front-marker');
      expect(bearing(marker)).toBe(facing * 60);
      // Shape plus two contrasting outlines, so it reads without colour.
      expect(marker.getAttribute('stroke')).toBeTruthy();
      expect(
        marker.previousElementSibling?.getAttribute('stroke'),
      ).toBeTruthy();
      expect(marker.getAttribute('stroke')).not.toBe(
        marker.previousElementSibling?.getAttribute('stroke'),
      );
      expect(screen.getByTestId('unit-token-u')).toHaveAccessibleName(
        new RegExp(`facing ${facing}`),
      );
    });

    it('draws no live heading on a wreck', () => {
      show(token(unitType, 2, { isDestroyed: true }));
      expect(screen.queryByTestId('front-marker')).toBeNull();
    });
  });

  describe.each([TokenUnitType.Mech, TokenUnitType.ProtoMech])(
    'the torso of a %s token',
    (unitType) => {
      it.each([1, 3, 5])('points at hex side %i', (secondaryFacing) => {
        show(token(unitType, 0, { secondaryFacing }));
        expect(bearing(screen.getByTestId('torso-marker'))).toBe(
          secondaryFacing * 60,
        );
        // The legs keep their own marker.
        expect(bearing(screen.getByTestId('front-marker'))).toBe(0);
        expect(screen.getByTestId('unit-token-u')).toHaveAccessibleName(
          new RegExp(`torso facing ${secondaryFacing}`),
        );
      });

      it.each([
        ['it is not turned', {}],
        ['on a wreck', { secondaryFacing: 1, isDestroyed: true }],
      ])('has no marker when %s', (_, extra) => {
        show(token(unitType, 0, extra));
        expect(screen.queryByTestId('torso-marker')).toBeNull();
      });

      it('dots the turn being chosen, beside the declared one', () => {
        show(token(unitType, 0, { secondaryFacing: 1, plannedTorso: 5 }));
        const dotted = screen.getByTestId('planned-torso-marker');
        const declared = screen.getByTestId('torso-marker');
        expect(bearing(dotted)).toBe(300);
        expect(bearing(declared)).toBe(60);
        expect(dotted.getAttribute('stroke-dasharray')).toBeTruthy();
        expect(declared.getAttribute('stroke-dasharray')).toBeNull();
        expect(screen.getByTestId('unit-token-u')).toHaveAccessibleName(
          /torso about to turn to 5/,
        );
      });

      it('dots nothing on a wreck', () => {
        show(token(unitType, 0, { plannedTorso: 5, isDestroyed: true }));
        expect(screen.queryByTestId('planned-torso-marker')).toBeNull();
      });
    },
  );

  it.each([TokenUnitType.Infantry, TokenUnitType.BattleArmor])(
    '%s has no facing and so no marker',
    (unitType) => {
      show(token(unitType, 2, { trooperCount: 4 }));
      expect(screen.queryByTestId('front-marker')).toBeNull();
    },
  );

  it.each(FACINGS)('points the tabletop mech along heading %i', (facing) => {
    const projection = createTabletopProjection([{ q: 0, r: 0 }], new Map(), 0);
    render(
      <svg>
        <TabletopProjectionContext.Provider value={projection}>
          <UnitTokenForType
            token={token(TokenUnitType.Mech, facing)}
            onClick={() => {}}
          />
        </TabletopProjectionContext.Provider>
      </svg>,
    );
    const marker = screen.getByTestId('tabletop-mech-wedge');
    const [x, y] = marker.getAttribute('points')!.split(' ')[0].split(',');
    const along = projectTabletopVertex(0, -1, 0, facing);
    expect(Math.atan2(Number(x), Number(y))).toBeCloseTo(
      Math.atan2(along.x, along.y),
      3,
    );
    expect(marker.previousElementSibling?.getAttribute('stroke')).toBeTruthy();
  });
});
