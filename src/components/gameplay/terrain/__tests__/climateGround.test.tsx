/** @spec docs/features/playing-a-battle.md */
import { render } from '@testing-library/react';
import React from 'react';

import { terrainInk } from '../../tabletop/terrainInk';
import { GroundPatterns } from '../GroundPatterns';

const CLIMATE = [
  'snow',
  'ice',
  'sand',
  'mud',
  'shallowWater',
  'deepWater',
] as const;

interface IMark {
  readonly x: number;
  readonly y: number;
  readonly shape: string;
}

function plate(kind: string): Element {
  const { container } = render(
    <svg>
      <defs>
        <GroundPatterns />
      </defs>
    </svg>,
  );
  return container.querySelector(`pattern#ground-${kind}`)!;
}

function marksIn(path: Element): IMark[] {
  return Array.from(
    (path.getAttribute('d') ?? '').matchAll(/M(-?[\d.]+),(-?[\d.]+)([^M]*)/g),
    ([, x, y, shape]) => ({ x: Number(x), y: Number(y), shape }),
  );
}

function marksOf(kind: string): IMark[] {
  return Array.from(plate(kind).querySelectorAll('path')).flatMap(marksIn);
}

/** Bounds of the points a relative mark is drawn through. */
function boundsOf({ x, y, shape }: IMark) {
  let [px, py] = [x, y];
  let start = [x, y];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [, command, args] of Array.from(
    shape.matchAll(/([a-z])([^a-z]*)/g),
  )) {
    if (command === 'z') [px, py] = start;
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const step = command === 'q' ? 4 : 2;
    for (let i = 0; i < n.length; i += step) {
      px += n[i + step - 2];
      py += n[i + step - 1];
      if (command === 'm') start = [px, py];
      xs.push(px);
      ys.push(py);
    }
  }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

const spanOf = (mark: IMark): number => {
  const { left, right } = boundsOf(mark);
  return right - left;
};

describe('climate ground plates', () => {
  it.each(CLIMATE)('draws every %s mark once, never as a stamp', (kind) => {
    const counts = new Map<string, number>();
    for (const { shape } of marksOf(kind))
      counts.set(shape, (counts.get(shape) ?? 0) + 1);
    expect(counts.size).toBeGreaterThan(50);
    // One mark over a corner of the repeat is drawn four times.
    expect(Math.max(...Array.from(counts.values()))).toBeLessThanOrEqual(4);
  });

  it.each(CLIMATE)('continues every %s mark across the repeat', (kind) => {
    const pattern = plate(kind);
    const width = Number(pattern.getAttribute('width'));
    const height = Number(pattern.getAttribute('height'));
    const marks = marksOf(kind);
    const drawn = new Set(marks.map((m) => `${m.x},${m.y}${m.shape}`));
    let crossings = 0;
    for (const mark of marks) {
      const { left, right, top, bottom } = boundsOf(mark);
      if (left >= width || right <= 0 || top >= height || bottom <= 0) continue;
      const dx = left < 0 ? width : right > width ? -width : 0;
      const dy = top < 0 ? height : bottom > height ? -height : 0;
      if (!dx && !dy) continue;
      crossings++;
      expect(drawn).toContain(`${mark.x + dx},${mark.y + dy}${mark.shape}`);
    }
    expect(crossings).toBeGreaterThan(8);
  });

  it.each(['sand', 'snow'])(
    'runs %s crests on across several hexes',
    (kind) => {
      const crests = marksOf(kind).filter((mark) => spanOf(mark) > 60);
      expect(new Set(crests.map((mark) => mark.shape)).size).toBeGreaterThan(
        20,
      );
    },
  );

  it('leaves ice cracks unfinished instead of tiling the sheet', () => {
    const width = Number(plate('ice').getAttribute('width'));
    for (const mark of marksOf('ice'))
      expect(spanOf(mark)).toBeLessThan(width / 2);
  });

  it('breaks mud up with long cracks, silt and pebbles', () => {
    const layer = (name: string) => {
      const path = plate('mud').querySelector(`[data-ground-mark="${name}"]`)!;
      const shapes = new Set<string>();
      const marks = marksIn(path).filter(({ shape }) => {
        const first = !shapes.has(shape);
        shapes.add(shape);
        return first;
      });
      return { marks, opacity: Number(path.getAttribute('opacity')) };
    };
    const broken = layer('broken');
    expect(broken.opacity).toBeGreaterThanOrEqual(0.4);
    // Enough long cracks for every mud hex to show one, none a full road.
    const spans = broken.marks.map(spanOf);
    expect(spans.filter((span) => span > 18).length).toBeGreaterThan(20);
    expect(Math.max(...spans)).toBeLessThan(72);
    expect(spans.filter((span) => span < 5).length).toBeGreaterThan(50);
    // Pale silt is broad enough to divide the brown at board scale.
    const silt = layer('silt');
    expect(silt.opacity).toBeGreaterThanOrEqual(0.2);
    expect(
      silt.marks.filter((mark) => spanOf(mark) > 24).length,
    ).toBeGreaterThan(12);
  });

  it('carries one current from the shallows into the depths', () => {
    const key = (m: IMark) => `${m.x},${m.y}${m.shape}`;
    const deep = new Set(marksOf('deepWater').map(key));
    const shallow = marksOf('shallowWater').map(key);
    const shared = shallow.filter((mark) => deep.has(mark));
    // More than the common sunlight, but not one plate used twice.
    expect(shared.length).toBeGreaterThan(80);
    expect(shared.length).toBeLessThan(shallow.length);
  });

  it.each(CLIMATE)('keeps %s in its pigments and a fixed few paths', (kind) => {
    const paths = Array.from(plate(kind).querySelectorAll('path'));
    const { light, dark } = terrainInk[kind];
    expect(paths.length).toBeLessThanOrEqual(6);
    for (const path of paths)
      expect([light, dark]).toContain(path.getAttribute('fill'));
    const size = paths.reduce(
      (sum, path) => sum + (path.getAttribute('d') ?? '').length,
      0,
    );
    expect(size).toBeLessThan(90_000);
  });
});
