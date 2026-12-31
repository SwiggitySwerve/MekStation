/** @spec docs/features/playing-a-battle.md */
import { render } from '@testing-library/react';
import React from 'react';

import { terrainInk } from '../../tabletop/terrainInk';
import { GroundPatterns } from '../GroundPatterns';

const NATURAL = [
  'grass',
  'woods',
  'field',
  'swamp',
  'rough',
  'rubble',
] as const;

interface IMark {
  readonly x: number;
  readonly y: number;
  readonly shape: string;
}

/** Each brush mark starts at an absolute point and is relative after it. */
function marksOf(path: Element): IMark[] {
  return (path.getAttribute('d') ?? '')
    .split('M')
    .slice(1)
    .map((mark) => {
      const [, x, y, shape] = /^(-?[\d.]+),(-?[\d.]+)(.*)$/.exec(mark) ?? [];
      return { x: Number(x), y: Number(y), shape };
    });
}

/** Control-point bounds of a relative path, which contain the painted mark. */
function boundsOf({ x, y, shape }: IMark) {
  let [px, py] = [x, y];
  let [sx, sy] = [x, y];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [, command, args] of Array.from(
    shape.matchAll(/([a-z])([^a-z]*)/g),
  )) {
    if (command === 'z') {
      [px, py] = [sx, sy];
      continue;
    }
    const n = (args.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const step = command === 'q' ? 4 : 2;
    for (let i = 0; i < n.length; i += step) {
      for (let k = 0; k < step; k += 2) {
        if (command !== 'm') {
          xs.push(px + n[i + k]);
          ys.push(py + n[i + k + 1]);
        }
      }
      if (command !== 'm') {
        xs.push(px);
        ys.push(py);
      }
      px += n[i + step - 2];
      py += n[i + step - 1];
      if (command === 'm') [sx, sy] = [px, py];
    }
  }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** Blade tips from the root of a mark: where each blade's first curve ends. */
function tipsOf({ shape }: IMark): [number, number][] {
  const tips: [number, number][] = [];
  let [x, y] = [0, 0];
  for (const [, move, curve] of Array.from(
    shape.matchAll(/(?:m([^a-z]*))?q([^a-z]*)q[^a-z]*z/g),
  )) {
    const numbers = (text = '') =>
      (text.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    const [dx = 0, dy = 0] = numbers(move);
    [x, y] = [x + dx, y + dy];
    const [, , tx, ty] = numbers(curve);
    tips.push([x + tx, y + ty]);
  }
  return tips;
}

function plate(kind: string): Element {
  const { container } = render(
    <svg>
      <defs>
        <GroundPatterns />
      </defs>
    </svg>,
  );
  const [pattern] = Array.from(
    container.querySelectorAll(`pattern#ground-${kind}`),
  );
  return pattern;
}

describe('natural ground plates', () => {
  it.each(NATURAL)('draws %s by hand rather than stamping one icon', (kind) => {
    const shapes = Array.from(plate(kind).querySelectorAll('path'))
      .flatMap(marksOf)
      .map((mark) => mark.shape);
    const counts = new Map<string, number>();
    for (const shape of shapes) counts.set(shape, (counts.get(shape) ?? 0) + 1);
    expect(counts.size).toBeGreaterThan(100);
    // A mark on a corner of the plate is drawn four times, never more often
    // than a coincidence of two such marks.
    expect(Math.max(...Array.from(counts.values()))).toBeLessThanOrEqual(8);
  });

  it.each(NATURAL)('continues every %s mark across the repeat', (kind) => {
    const pattern = plate(kind);
    const width = Number(pattern.getAttribute('width'));
    const height = Number(pattern.getAttribute('height'));
    let crossings = 0;
    for (const path of Array.from(pattern.querySelectorAll('path'))) {
      const marks = marksOf(path);
      const drawn = new Set(marks.map((m) => `${m.x},${m.y}${m.shape}`));
      for (const mark of marks) {
        const { left, right, top, bottom } = boundsOf(mark);
        if (left >= width || right <= 0 || top >= height || bottom <= 0)
          continue;
        const dx = left < 0 ? width : right > width ? -width : 0;
        const dy = top < 0 ? height : bottom > height ? -height : 0;
        if (dx) {
          crossings++;
          expect(drawn).toContain(`${mark.x + dx},${mark.y}${mark.shape}`);
        }
        if (dy) {
          crossings++;
          expect(drawn).toContain(`${mark.x},${mark.y + dy}${mark.shape}`);
        }
      }
    }
    expect(crossings).toBeGreaterThan(8);
  });

  it('stands clumps in the meadow, thick in places and open in others', () => {
    const pattern = plate('grass');
    const path = pattern.querySelector('[data-ground-mark="clumps"]')!;
    expect(Number(path.getAttribute('opacity'))).toBeGreaterThanOrEqual(0.4);
    const width = Number(pattern.getAttribute('width'));
    const height = Number(pattern.getAttribute('height'));
    // A clump on the repeat boundary is drawn again on the other side.
    const clumps = marksOf(path).filter(
      ({ x, y }) => x >= 0 && x < width && y >= 0 && y < height,
    );
    for (const clump of clumps) {
      const { top, bottom } = boundsOf(clump);
      // Tall enough to see on a phone, far below the height of a tree.
      expect(bottom - top).toBeGreaterThan(6);
      expect(bottom - top).toBeLessThan(16);
    }
    // Count in hex-sized windows: ground varies, and nothing fills a hex.
    const countsIn = (wide: number, high: number) => {
      const counts: number[] = [];
      for (let x = 0; x < width; x += wide)
        for (let y = 0; y < height; y += high)
          counts.push(
            clumps.filter(
              (c) => c.x >= x && c.x < x + wide && c.y >= y && c.y < y + high,
            ).length,
          );
      return counts;
    };
    const windows = countsIn(72, 56);
    expect(new Set(windows).size).toBeGreaterThanOrEqual(4);
    expect(Math.max(...windows)).toBeLessThanOrEqual(7);
    expect(windows.filter((n) => n > 0).length).toBeGreaterThanOrEqual(11);
    // Some patches stay plain grass, so the clumps never become a grid.
    const open = countsIn(48, 56).filter((n) => n === 0).length;
    expect(open).toBeGreaterThanOrEqual(3);
  });

  it('spreads each clump outward, so the board can turn to any angle', () => {
    const pattern = plate('grass');
    const { light, dark } = terrainInk.grass;
    const clumps = marksOf(
      pattern.querySelector('[data-ground-mark="clumps"]')!,
    );
    const pathsIn = (ink: string) =>
      Array.from(pattern.querySelectorAll(`path[fill="${ink}"]`));
    // Clumps are painted last, so their marks close each shared layer.
    const lastOf = (path: Element) => marksOf(path).slice(-clumps.length);
    const highlights = lastOf(pathsIn(light).at(-1)!);
    const feet = lastOf(pathsIn(dark)[0]);
    const places = (marks: IMark[]) => marks.map(({ x, y }) => [x, y]);
    expect(places(highlights)).toEqual(places(clumps));
    expect(places(feet)).toEqual(places(clumps));

    // Blades leave no side bare: a fan pointing one way has a wide gap.
    for (const [marks, widest] of [
      [clumps, 120],
      [highlights, 175],
    ] as const) {
      for (const mark of marks) {
        const headings = tipsOf(mark)
          .map(([x, y]) => (Math.atan2(y, x) * 180) / Math.PI)
          .sort((a, b) => a - b);
        const gaps = headings.map(
          (heading, i) => (headings[i + 1] ?? headings[0] + 360) - heading,
        );
        expect(Math.max(...gaps)).toBeLessThan(widest);
      }
    }
    // The shade under a clump is round, not flattened toward one viewer.
    for (const foot of feet) {
      const { left, right, top, bottom } = boundsOf(foot);
      const ratio = (right - left) / (bottom - top);
      expect(ratio).toBeGreaterThan(0.6);
      expect(ratio).toBeLessThan(1.6);
    }
  });

  it.each(NATURAL)('keeps %s in its pigments and a fixed few paths', (kind) => {
    const paths = Array.from(plate(kind).querySelectorAll('path'));
    const { light, dark } = terrainInk[kind];
    expect(paths.length).toBeLessThanOrEqual(8);
    for (const path of paths) {
      const inks = [path.getAttribute('fill'), path.getAttribute('stroke')];
      for (const ink of inks.filter((value) => value && value !== 'none'))
        expect([light, dark]).toContain(ink);
    }
  });
});
