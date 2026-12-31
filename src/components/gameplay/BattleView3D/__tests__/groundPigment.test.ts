/** @spec docs/features/playing-a-battle.md */
import type { TabletopSurfaceKind } from '../../tabletop/TabletopTile.surface';

import { pigment, wash } from '../groundPigment';

const TEXEL = 1 / 36;
const NATURAL: readonly TabletopSurfaceKind[] = [
  'shallowWater',
  'deepWater',
  'sand',
  'snow',
  'ice',
  'rough',
  'rubble',
  'mud',
  'swamp',
];

// Hold the shared fine noise still, leaving each material's own brushwork.
const still = (kind: TabletopSurfaceKind, x: number, z: number) =>
  pigment(kind, x, z, 0, 0);

const painted = (kind: TabletopSurfaceKind, x: number, z: number) =>
  pigment(
    kind,
    x,
    z,
    wash(3.15 * x - 1.4 * z, 3.3 * z + 0.8 * x),
    wash(31 * x + 9 * z, 29 * z - 13 * x),
  );

/** Points over a wide board, at a pitch unrelated to the hex or the noise. */
const points = Array.from({ length: 4000 }, (_, i) => ({
  x: ((i * 0.7548) % 1) * 36 - 18,
  z: ((i * 0.5698) % 1) * 36 - 18,
}));

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function correlation(a: number[], b: number[]): number {
  const ma = mean(a);
  const mb = mean(b);
  const spread = (values: number[], m: number) =>
    Math.sqrt(mean(values.map((value) => (value - m) ** 2)));
  return (
    mean(a.map((value, i) => (value - ma) * (b[i] - mb))) /
    (spread(a, ma) * spread(b, mb))
  );
}

/** Mean change over a short move, relative to the material's whole range. */
function change(kind: TabletopSurfaceKind, dx: number, dz: number): number {
  return mean(
    points.map(({ x, z }) =>
      Math.abs(still(kind, x + dx, z + dz) - still(kind, x, z)),
    ),
  );
}

describe('Orbit ground pigments', () => {
  it.each(NATURAL)('%s has soft edges, with no jump to shimmer', (kind) => {
    const jumps = points.map(({ x, z }) =>
      Math.abs(still(kind, x, z + TEXEL / 50) - still(kind, x, z)),
    );
    expect(Math.max(...jumps)).toBeLessThan(0.03);
  });

  it.each(NATURAL)('%s stays quiet between adjacent texels', (kind) => {
    expect(change(kind, TEXEL, 0)).toBeLessThan(0.045);
    expect(change(kind, 0, TEXEL)).toBeLessThan(0.045);
  });

  it.each(NATURAL)('%s leaves the base fill dominant', (kind) => {
    const strengths = points.map(({ x, z }) => painted(kind, x, z));
    expect(Math.max(...strengths.map(Math.abs))).toBeLessThan(0.75);
    expect(Math.abs(mean(strengths))).toBeLessThan(0.12);
    expect(mean(strengths.map(Math.abs))).toBeGreaterThan(0.04);
  });

  it('combs sand into long crests that wander instead of ruling straight lines', () => {
    // Across the wind the shade turns over quickly. Along it a crest holds.
    expect(change('sand', 0, 0.1)).toBeGreaterThan(
      2 * change('sand', 0.1, -0.029),
    );
    const here = points.map(({ x, z }) => still('sand', x, z));
    const along = points.map(({ x, z }) => still('sand', x + 3.1, z - 0.9));
    expect(correlation(here, along)).toBeLessThan(0.5);
  });

  it('gives sand and snow different wind patterns', () => {
    const sand = points.map(({ x, z }) => still('sand', x, z));
    const snow = points.map(({ x, z }) => still('snow', x, z));
    expect(correlation(sand, snow)).toBeLessThan(0.75);
    expect(change('snow', 0, 0.05)).toBeLessThan(change('sand', 0, 0.05));
  });

  it.each(NATURAL)('%s does not repeat at the hex pitch', (kind) => {
    const here = points.map(({ x, z }) => still(kind, x, z));
    for (const [dx, dz] of [
      [1.5, Math.sqrt(3) / 2],
      [0, Math.sqrt(3)],
      [3, 0],
    ]) {
      const next = points.map(({ x, z }) => still(kind, x + dx, z + dz));
      expect(Math.abs(correlation(here, next))).toBeLessThan(0.6);
    }
  });
});
