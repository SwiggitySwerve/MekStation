/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { charger } from '../bodies/charger';
import { bounds, shells } from '../bodies/measure';
import { type Mesh } from '../bodies/mesh';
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
                sign * 19 + (z === 100 ? 7 : 0),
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
  const parts = charger(print(10));
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  const mesh = written(parts.flatMap((p) => p.mesh));
  expect(bounds(mesh).lo[2]).toBe(0);
  expect(bounds(mesh).hi[2]).toBe(100);
  expect(attachedGroups(mesh)).toHaveLength(1);
  const legs = parts.filter((p) => p.name.startsWith('print-leg'));
  expect(legs).toHaveLength(2);
  for (const { mesh: leg } of legs) {
    expect(shells(written(leg))).toHaveLength(1);
    expect(bounds(leg).hi[2]).toBeLessThan(54);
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
