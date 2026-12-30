/**
 * TabletopMech: the tactical marker on a team base, with its facing wedge,
 * selection and wreck states, clipping by high ground and fog rules.
 */

import { render } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain, IMechToken } from '@/types/gameplay';

import { TabletopOccupiedContext } from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { WeightClass } from '@/types/enums/WeightClass';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

import { useMiniatureImage } from '../miniatureRendering/miniatureImage';
import { TabletopMech } from '../TabletopMech';

jest.mock('../miniatureRendering/miniatureImage', () => ({
  ...jest.requireActual('../miniatureRendering/miniatureImage'),
  useMiniatureImage: jest.fn(),
}));

function token(overrides: Partial<IMechToken> = {}): IMechToken {
  return {
    unitId: 'wasp-1',
    name: 'Wasp WSP-1A',
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: 'WSP-1A',
    unitType: TokenUnitType.Mech,
    weightClass: WeightClass.LIGHT,
    ...overrides,
  };
}

const FLAT = createTabletopProjection([{ q: 0, r: 0 }], new Map(), 0);

function draw(
  t: IMechToken,
  projection = FLAT,
  destroyed = false,
): ReturnType<typeof render> {
  return render(
    <svg>
      <TabletopMech token={t} projection={projection} destroyed={destroyed} />
    </svg>,
  );
}

function q(container: HTMLElement, id: string): Element | null {
  return container.querySelector(`[data-testid="${id}"]`);
}

describe('TabletopMech', () => {
  it('clears the rear base with the foreground model only, following camera rotation', () => {
    const painted = jest.mocked(useMiniatureImage).mockReturnValue({
      x: -20,
      y: -55,
      width: 40,
      height: 65,
      href: 'mech.png',
      outline: 'M0 0',
    });
    const hexes = [token().position, { q: 0, r: -1 }];
    const view = (step: 0 | 1, occupied: string[]) => (
      <svg>
        <TabletopOccupiedContext.Provider value={new Set(occupied)}>
          <TabletopMech
            token={token()}
            projection={createTabletopProjection(hexes, new Map(), step)}
            destroyed={false}
          />
        </TabletopOccupiedContext.Provider>
      </svg>
    );
    try {
      const { container, rerender } = render(view(0, ['0,0', '0,-1']));
      const scale = () =>
        Number(
          q(container, 'tabletop-mech-model')
            ?.getAttribute('transform')
            ?.match(/scale\((.+)\)/)?.[1] ?? 1,
        );
      expect(scale() * 55).toBeLessThan(
        FLAT.screen(hexes[0]).y - FLAT.screen(hexes[1]).y - 14,
      );
      expect(scale()).toBeGreaterThan(0.5);
      expect(q(container, 'tabletop-mech')?.getAttribute('transform')).toBe(
        FLAT.upright,
      );
      rerender(view(1, ['0,0', '0,-1']));
      expect(scale()).toBe(1);
      rerender(view(0, ['0,0']));
      expect(scale()).toBe(1);
    } finally {
      painted.mockReset();
    }
  });

  it('draws a clean tactical marker on a base and ground wedge with no blocky robot and no text when no artist miniature is loaded', () => {
    const { container } = draw(token());
    const root = q(container, 'tabletop-mech');
    expect(root?.getAttribute('transform')).toBe(FLAT.upright);
    expect(root?.getAttribute('data-profile')).toBe('scout');
    expect(root?.getAttribute('data-kit')).toBe('fins');
    const model = q(container, 'tabletop-mech-model');
    expect(model?.getAttribute('data-tactical-marker')).toBe('true');
    const paths = model?.querySelectorAll('path').length ?? 0;
    expect(paths).toBeGreaterThanOrEqual(1);
    expect(paths).toBeLessThanOrEqual(4);
    expect(q(container, 'tabletop-mech-base')).not.toBeNull();
    expect(q(container, 'tabletop-mech-wedge')).not.toBeNull();
    expect(container.querySelector('text')).toBeNull();
  });

  it('keeps the model clickable and decorations pass-through', () => {
    const { container } = draw(token());
    expect(
      q(container, 'tabletop-mech-model')?.getAttribute('pointer-events'),
    ).toBeNull();
    expect(
      q(container, 'tabletop-mech-wedge')?.getAttribute('pointer-events'),
    ).toBe('none');
  });

  it('gives sibling scouts different kits', () => {
    const stinger = draw(token({ name: 'Stinger STG-3R' })).container;
    expect(q(stinger, 'tabletop-mech')?.getAttribute('data-kit')).toBe('pods');
  });

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'keeps the heading cue clear of the body at step %i',
    (step) => {
      const projection = createTabletopProjection(
        [token().position],
        new Map(),
        step,
      );
      const { container } = draw(token(), projection);
      const model = q(container, 'tabletop-mech-model')!;
      const wedge = q(container, 'tabletop-mech-wedge')!;
      // The figure can hide any part painted before it, especially to the north.
      expect(
        model.compareDocumentPosition(wedge) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(wedge.getAttribute('pointer-events')).toBe('none');
    },
  );

  it.each([0, 1, 2, 3, 4, 5] as const)(
    'points the stand-in arrow the same way as the front marker at facing %i',
    (facing) => {
      const { container } = draw(token({ facing: facing as Facing }));
      const tipOf = (text: string | null | undefined) =>
        (text ?? '').replace('M', '').split(/[\s,]/).slice(0, 2).map(Number);
      const arrow = tipOf(
        q(container, 'tabletop-mech-model')
          ?.querySelector('path')
          ?.getAttribute('d'),
      );
      const front = tipOf(
        q(container, 'tabletop-mech-wedge')?.getAttribute('points'),
      );
      // The arrow lies on the raised base, so compare across the screen, and
      // up and down only where the heading has no sideways part.
      if (Math.abs(front[0]) > 1)
        expect(Math.sign(arrow[0])).toBe(Math.sign(front[0]));
      else expect(arrow[1] < -5).toBe(front[1] < 0);
    },
  );

  it('points the wedge along the projected heading', () => {
    const tip = (facing: Facing, step: 0 | 1 = 0): { x: number; y: number } => {
      const projection = createTabletopProjection(
        [{ q: 0, r: 0 }],
        new Map(),
        step,
      );
      const points = q(
        draw(token({ facing }), projection).container,
        'tabletop-mech-wedge',
      )!
        .getAttribute('points')!
        .split(' ')[0]!
        .split(',')
        .map(Number);
      return { x: points[0]!, y: points[1]! };
    };
    expect(tip(Facing.North).y).toBeLessThan(0);
    expect(Math.abs(tip(Facing.North).x)).toBeLessThan(0.01);
    expect(tip(Facing.South).y).toBeGreaterThan(0);
    expect(tip(Facing.Northeast).x).toBeGreaterThan(0);
    // Turning the camera one step turns a north-facing wedge with it.
    expect(tip(Facing.North, 1).x).toBeGreaterThan(0);
  });

  it('clips only the base at the foreground clearance', () => {
    const terrain = new Map<string, IHexTerrain>([
      ['0,1', { coordinate: { q: 0, r: 1 }, elevation: 3, features: [] }],
    ]);
    const projection = createTabletopProjection(
      [
        { q: 0, r: 0 },
        { q: 0, r: 1 },
      ],
      terrain,
      0,
    );
    const clearance = projection.baseClearance({ q: 0, r: 0 });
    const { container } = draw(token(), projection);
    const rect = container.querySelector('clipPath rect')!;
    const bottom =
      Number(rect.getAttribute('y')) + Number(rect.getAttribute('height'));
    expect(bottom).toBeCloseTo(clearance, 5);
    const clipped = q(container, 'tabletop-mech-ground');
    expect(clipped?.getAttribute('clip-path')).toMatch(/^url\(#/);
    expect(
      q(container, 'tabletop-mech-model')?.getAttribute('clip-path'),
    ).toBeNull();
  });

  it('shows a selection ring only when selected', () => {
    expect(
      q(draw(token()).container, 'tabletop-mech-selection-ring'),
    ).toBeNull();
    expect(
      q(
        draw(token({ isSelected: true })).container,
        'tabletop-mech-selection-ring',
      ),
    ).not.toBeNull();
  });

  it('slumps and greys a wreck', () => {
    const { container } = draw(token(), FLAT, true);
    expect(q(container, 'tabletop-mech')?.getAttribute('data-posture')).toBe(
      'wrecked',
    );
    expect(q(container, 'tabletop-mech-wedge')).toBeNull();
  });

  it('lays a prone unit down', () => {
    const { container } = draw(token({ isProne: true }));
    expect(q(container, 'tabletop-mech')?.getAttribute('data-posture')).toBe(
      'prone',
    );
  });

  it('does not measure a hidden unit at its actual hex', () => {
    for (const fogStatus of ['hidden', 'lastKnown'] as const) {
      const baseClearance = jest.fn(FLAT.baseClearance);
      const { container } = draw(token({ fogStatus, isSelected: true }), {
        ...FLAT,
        baseClearance,
      });
      expect(baseClearance).not.toHaveBeenCalled();
      expect(q(container, 'tabletop-mech')).toBeNull();
    }
  });
  it('clips a neutral mark only at its observed position', () => {
    const baseClearance = jest.fn(FLAT.baseClearance);
    const lastKnownPosition = { q: 3, r: -2 };
    const { container } = draw(
      token({ fogStatus: 'lastKnown', lastKnownPosition, isSelected: true }),
      { ...FLAT, baseClearance },
    );
    expect(baseClearance).toHaveBeenCalledWith(lastKnownPosition);
    expect(baseClearance).not.toHaveBeenCalledWith(token().position);
    const root = q(container, 'tabletop-mech');
    expect(root?.getAttribute('data-fog')).toBe('neutral');
    expect(root?.getAttribute('data-profile')).toBeNull();
    expect(root?.getAttribute('data-kit')).toBeNull();
    expect(q(container, 'tabletop-mech-model')).toBeNull();
    expect(q(container, 'tabletop-mech-wedge')).toBeNull();
    expect(q(container, 'tabletop-mech-base')).not.toBeNull();
  });
});
