import { render, screen } from '@testing-library/react';
import React from 'react';

import { HEX_COLORS } from '@/constants/hexMap';
import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import {
  MovementType,
  type IHexTerrain,
  type IMovementRangeHex,
} from '@/types/gameplay';
import {
  coordToKey,
  hexDistance,
  hexesInRange,
} from '@/utils/gameplay/hexMath';

import { compactMovementChip } from '../../HexMapDisplay/HexCell.compactMovementChip';
import { projectMapPoint } from '../../HexMapDisplay/projection';
import { hexToPixel } from '../../HexMapDisplay/renderHelpers';
import {
  TabletopOccupiedContext,
  TabletopProjectionContext,
  TabletopScaleContext,
} from '../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { placeThresholdMarks } from '../movementBandMarks';
import { MovementBands } from '../MovementBandsLayer';

const origin = { q: 0, r: 0 };
const range = [
  { hex: { q: 1, r: 0 }, movementType: MovementType.Walk },
  { hex: { q: 2, r: 0 }, movementType: MovementType.Walk },
  { hex: { q: 3, r: 0 }, movementType: MovementType.Run },
  { hex: { q: 4, r: 0 }, movementType: MovementType.Run },
  { hex: { q: 5, r: 0 }, movementType: MovementType.Run },
].map((cell) => ({ ...cell, mpCost: 1, reachable: true }));
const cells = buildMovementBands(range, origin);

const segments = (testId: string) =>
  (screen.getByTestId(testId).getAttribute('d')!.match(/M/g) ?? []).length;

it('draws one non-interactive stroke per boundary kind and marks thresholds discreetly', () => {
  const { container } = render(
    <svg>
      <MovementBands cells={cells} />
    </svg>,
  );
  const root = screen.getByTestId('movement-bands');
  expect(root).toHaveAttribute('pointer-events', 'none');
  const walk = cells.flatMap((c) => c.edges.filter((e) => e.kind === 'walk'));
  const run = cells.flatMap((c) => c.edges.filter((e) => e.kind === 'run'));
  const evasion = cells.flatMap((c) =>
    c.edges.filter((e) => e.kind === 'evasion'),
  );
  expect(segments('movement-band-walk')).toBe(walk.length);
  expect(segments('movement-band-run')).toBe(run.length);
  expect(segments('movement-band-evasion')).toBe(evasion.length);
  expect(screen.getByTestId('movement-band-walk')).toHaveAttribute(
    'stroke',
    HEX_COLORS.movementBandWalkEdge,
  );
  expect(screen.getByTestId('movement-band-run')).toHaveAttribute(
    'stroke',
    HEX_COLORS.movementBandRunEdge,
  );
  expect(screen.getByTestId('movement-band-evasion')).toHaveAttribute(
    'stroke',
    HEX_COLORS.movementBandEvasionEdge,
  );
  // No per-cell outline polygons, and no fills that would compound alpha.
  expect(container.querySelectorAll('polygon')).toHaveLength(0);
  for (const path of Array.from(root.querySelectorAll('path')))
    expect(path).toHaveAttribute('fill', 'none');
  const marks = screen
    .getAllByTestId('movement-band-mark')
    .map((mark) => mark.textContent);
  expect(marks).toEqual(['+1', '+2']);
});

it('follows the raised, rotated tabletop surface and keeps marks upright', () => {
  const terrain = new Map<string, IHexTerrain>([
    ['1,0', { coordinate: { q: 1, r: 0 }, elevation: 2, features: [] }],
  ]);
  const hexes = [origin, ...range.map((cell) => cell.hex)];
  const flat = render(
    <svg>
      <MovementBands cells={cells} />
    </svg>,
  );
  const flatWalk = screen.getByTestId('movement-band-walk').getAttribute('d');
  flat.unmount();
  const projection = createTabletopProjection(hexes, terrain, 2);
  render(
    <svg>
      <TabletopProjectionContext.Provider value={projection}>
        <MovementBands cells={cells} />
      </TabletopProjectionContext.Provider>
    </svg>,
  );
  expect(screen.getByTestId('movement-band-walk').getAttribute('d')).not.toBe(
    flatWalk,
  );
  for (const mark of screen.getAllByTestId('movement-band-mark'))
    expect(mark.getAttribute('transform')).toContain(projection.upright);
});

describe('evasion marks on the compact tilted tabletop', () => {
  // Walk 3 / run 5 around a unit, as in the 320px hosted capture: +1 and +2
  // thresholds ring the unit with a cost chip in every reachable cell.
  const board = [origin];
  const phoneRange: IMovementRangeHex[] = [];
  for (let q = -6; q <= 6; q++)
    for (let r = -6; r <= 6; r++) {
      const hex = { q, r };
      const distance = hexDistance(origin, hex);
      if (distance === 0 || distance > 6) continue;
      board.push(hex);
      if (distance > 5) continue;
      phoneRange.push({
        hex,
        mpCost: distance,
        reachable: true,
        movementType: distance <= 3 ? MovementType.Walk : MovementType.Run,
      });
    }
  const phoneCells = buildMovementBands(phoneRange, origin);
  const occupied = new Set([coordToKey(origin)]);

  type Box = { x0: number; y0: number; x1: number; y1: number };
  const overlap = (a: Box, b: Box) =>
    Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
    Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const nearestHex = (p: { x: number; y: number }) =>
    board.reduce((best, hex) => {
      const c = hexToPixel(hex);
      const b = hexToPixel(best);
      return Math.hypot(c.x - p.x, c.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y)
        ? hex
        : best;
    });

  it('moves a threshold mark off a route crossing its first candidate', () => {
    const view = {
      scale: 1,
      center: hexToPixel,
      occupied,
      markSize: () => ({ width: 22, height: 13 }),
    };
    const first = placeThresholdMarks(phoneCells, view)[0];
    const outer = phoneCells.find(
      (cell) => coordToKey(cell.hex) === first.key,
    )!;
    const inner = phoneCells.find((cell) =>
      cell.edges.some(
        (edge) =>
          edge.kind === 'evasion' && coordToKey(edge.neighbor) === first.key,
      ),
    )!;
    const [moved] = placeThresholdMarks(phoneCells, {
      ...view,
      traces: [{ path: [inner.hex, outer.hex] }],
    });
    expect(moved.evasion).toBe(first.evasion);
    const a = hexToPixel(inner.hex);
    const b = hexToPixel(outer.hex);
    // Include the 7-unit arrow outline and the edges of the 22 x 13 badge.
    expect(
      Math.max(
        Math.min(a.x, b.x) - moved.at.x - 11,
        moved.at.x - Math.max(a.x, b.x) - 11,
        Math.min(a.y, b.y) - moved.at.y - 6.5,
        moved.at.y - Math.max(a.y, b.y) - 6.5,
      ),
    ).toBeGreaterThan(3.5);
  });

  // A deployment at the edge clips almost all of the outer band. The
  // remaining exposed end of a threshold may be its only clear position.
  it.each([0.53, 0.59])(
    'keeps a clipped threshold clear on a radius-four board at %p',
    (scale) => {
      const start = { q: -2, r: 4 };
      const terrain = hexesInRange(origin, 4);
      const projection = createTabletopProjection(terrain, new Map(), 1);
      const range = terrain
        .filter(
          (h) =>
            h.r >= -1 &&
            hexDistance(start, h) <= 5 &&
            h.q >= -2 &&
            h.q <= 2 &&
            h.q + h.r <= 3 &&
            (h.r > -1 || h.q === -2) &&
            (h.q !== start.q || h.r !== start.r),
        )
        .map((hex) => ({
          hex,
          reachable: true,
          mpCost: hexDistance(start, hex),
          movementType: MovementType.Run,
        }));
      const taken = new Set([coordToKey(start)]);
      const marks = placeThresholdMarks(buildMovementBands(range, start), {
        scale,
        center: projection.center,
        rotationStep: 1,
        occupied: taken,
        markSize: () => ({ width: 19.4 / scale, height: 13 / scale }),
      });
      expect(marks.map((m) => m.evasion)).toEqual([1, 2]);
      for (const mark of marks) {
        const at = projectMapPoint(mark.at, 'tabletop', 1);
        const badge = {
          x0: at.x - 9.7 / scale,
          x1: at.x + 9.7 / scale,
          y0: at.y - 6.5 / scale,
          y1: at.y + 6.5 / scale,
        };
        for (const info of range) {
          const chip = compactMovementChip(info, 0, 0, {
            scale,
            rotationStep: 1,
            occupied: taken,
          })!;
          const anchor = projection.screen(info.hex);
          const x0 = anchor.x + chip.rect.x,
            y0 = anchor.y + chip.rect.y;
          expect(
            overlap(badge, {
              x0,
              y0,
              x1: x0 + chip.rect.width,
              y1: y0 + chip.rect.height,
            }),
          ).toBe(0);
        }
      }
    },
  );

  // 0.53 and 0.6 are the hosted landscape and 320px portrait camera scales.
  const cases = ([0.53, 0.565, 0.6, 1] as const).flatMap((scale) =>
    ([0, 1, 2, 3, 4, 5] as const).map((step) => [scale, step] as const),
  );
  it.each(cases)(
    'keeps every cost chip clear at scale %s, rotation %s',
    (scale, step) => {
      const projection = createTabletopProjection(board, new Map(), step);
      render(
        <svg>
          <TabletopProjectionContext.Provider value={projection}>
            <TabletopScaleContext.Provider value={scale}>
              <TabletopOccupiedContext.Provider value={occupied}>
                <MovementBands cells={phoneCells} />
              </TabletopOccupiedContext.Provider>
            </TabletopScaleContext.Provider>
          </TabletopProjectionContext.Provider>
        </svg>,
      );
      // Everything is compared in the screen-upright frame the chips use.
      const upright = (p: { x: number; y: number }) =>
        projectMapPoint(p, 'tabletop', step);
      const chips: Box[] = phoneRange.flatMap((info) => {
        const chip = compactMovementChip(info, 0, 0, {
          scale,
          rotationStep: step,
          occupied,
        });
        if (!chip) return [];
        const at = upright(projection.center(info.hex));
        return [
          {
            x0: at.x + chip.rect.x,
            y0: at.y + chip.rect.y,
            x1: at.x + chip.rect.x + chip.rect.width,
            y1: at.y + chip.rect.y + chip.rect.height,
          },
        ];
      });
      expect(chips).toHaveLength(phoneRange.length);
      const marks = screen.getAllByTestId('movement-band-mark');
      expect(marks.map((m) => m.textContent)).toEqual(['+1', '+2']);
      const boxes: Box[] = [];
      for (const mark of marks) {
        const [, x, y] = mark
          .getAttribute('transform')!
          .match(/translate\(([-\d.]+) ([-\d.]+)\)/)!
          .map(Number);
        expect(mark.getAttribute('transform')).toContain(projection.upright);
        const rect = mark.querySelector('rect')!;
        const at = upright({ x, y });
        const box = {
          x0: at.x + Number(rect.getAttribute('x')),
          y0: at.y + Number(rect.getAttribute('y')),
          x1:
            at.x +
            Number(rect.getAttribute('x')) +
            Number(rect.getAttribute('width')),
          y1:
            at.y +
            Number(rect.getAttribute('y')) +
            Number(rect.getAttribute('height')),
        };
        expect(
          Number(mark.querySelector('text')?.getAttribute('font-size')) * scale,
        ).toBeGreaterThanOrEqual(10.99);
        for (const chip of chips) {
          expect(overlap(box, chip)).toBe(0);
          if (scale >= 0.565) {
            const gap = Math.max(
              box.x0 - chip.x1,
              chip.x0 - box.x1,
              box.y0 - chip.y1,
              chip.y0 - box.y1,
            );
            expect(gap * scale).toBeGreaterThanOrEqual(
              scale >= 0.6 ? 1.99 : 1.75,
            );
          }
        }
        for (const other of boxes) expect(overlap(box, other)).toBe(0);
        boxes.push(box);
        // The mark stays on its own threshold: in the outer cell it names,
        // or the inner cell across an evasion edge from it.
        const evasion = Number(mark.getAttribute('data-evasion'));
        const outer = phoneCells.find(
          (c) => coordToKey(c.hex) === mark.getAttribute('data-hex'),
        )!;
        expect(outer.evasion).toBe(evasion);
        const owner = coordToKey(nearestHex({ x, y }));
        const inner = phoneCells
          .filter((c) =>
            c.edges.some(
              (e) =>
                e.kind === 'evasion' &&
                coordToKey(e.neighbor) === coordToKey(outer.hex),
            ),
          )
          .map((c) => coordToKey(c.hex));
        expect([coordToKey(outer.hex), ...inner]).toContain(owner);
      }
    },
  );
});

it('renders nothing without achievable cells', () => {
  const { container } = render(
    <svg>
      <MovementBands cells={[]} />
    </svg>,
  );
  expect(container.querySelector('[data-testid="movement-bands"]')).toBeNull();
});
