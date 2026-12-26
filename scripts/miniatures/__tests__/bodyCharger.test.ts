/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { charger } from '../bodies/charger';
import { bounds, shells } from '../bodies/measure';
import { lerp, type Mesh } from '../bodies/mesh';
import { hull } from '../bodies/solids';
import { asDownload, written } from './bodyShapes.test-support';

// One fused print. The legs flare out towards the toes. An overhanging
// upper body puts the middle of the file well away from the feet.
function print(toe: number): Mesh {
  return asDownload(
    hull(
      [0, 48, 100].flatMap((z) =>
        [-1, 1].flatMap((sign) =>
          [-1, 1].map(
            (end) =>
              [
                sign * 13 + (z === 100 ? 7 : 0),
                end * 11 + (z === 0 && end > 0 ? toe : 0),
                z,
              ] as const,
          ),
        ),
      ),
    ),
    '-y',
  );
}

it('pins the input and refuses a print without a standing shell', () => {
  expect(() => buildBody('charger', 'unused.stl')).toThrow('charger_iic.stl');
  expect(() =>
    charger(
      asDownload(
        hull([
          [0, 0, 0],
          [1, 1, 0],
          [1, 0, 0],
          [0, 1, 50],
        ]),
        '-y',
      ),
    ),
  ).toThrow(/Charger print/);
});

it('writes two independent capped legs and a connected, unarmed body', () => {
  const source = print(10);
  const parts = charger(source);
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  const mesh = written(parts.flatMap((p) => p.mesh));
  expect(bounds(mesh).lo[2]).toBe(0);
  expect(bounds(mesh).hi[2]).toBe(100);
  expect(attachedGroups(mesh)).toHaveLength(1);

  // Split every triangle without changing the shape. Only the two retained
  // legs may carry the extra faces through to the written parts.
  const split = source.flatMap(([a, b, c]): Mesh => {
    const p = lerp(lerp(a, b, 0.5), c, 0.5);
    return [
      [a, b, p],
      [b, c, p],
      [c, a, p],
    ];
  });
  const legs = parts.filter((p) => p.name.startsWith('print-leg'));
  expect(legs).toHaveLength(2);
  const refined = charger(split);
  expect(refined.map((p) => p.name)).toEqual(parts.map((p) => p.name));
  for (const [i, { name, mesh }] of parts.entries()) {
    if (name === 'print-leg-left' || name === 'print-leg-right')
      expect(refined[i].mesh.length).toBeGreaterThan(mesh.length);
    else expect(written(refined[i].mesh)).toEqual(written(mesh));
  }

  // The sloping inner cuts are closest at the soles. The overhang shifts
  // the two knee midpoints by different amounts on this synthetic print.
  for (const side of ['left', 'right']) {
    const leg = written(legs.find((p) => p.name === 'print-leg-' + side)!.mesh);
    expect(shells(leg)).toHaveLength(1);
    const { lo, hi } = bounds(leg);
    expect(hi[2]).toBe(51.5);
    if (side === 'left') expect(hi[0]).toBeCloseTo(-2.0875, 4);
    else expect(lo[0]).toBeCloseTo(1.0725, 4);
  }
  expect(parts.some((p) => p.name.startsWith('WEAPON-'))).toBe(false);
});

it('fits the toe armor to the print even when the foot projects farther forward', () => {
  const toe = (length: number) =>
    bounds(
      charger(print(length)).find((p) => p.name === 'toe-outer-right')!.mesh,
    ).hi[1];
  // The front moves 99% of the extension at the fitting plane (z 1).
  // Centering on the hip at z 48 takes back half of the 52% there.
  expect(toe(15) - toe(10)).toBeCloseTo(5 * (0.99 - 0.52 / 2), 4);
});
