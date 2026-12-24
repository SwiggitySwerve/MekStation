/** @spec scripts/miniatures/README.md#bodies-modelled-in-code */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { bounds } from '../bodies/measure';
import { type Mesh, type Vec3 } from '../bodies/mesh';
import { mirrorX } from '../bodies/shapes';
import { wolverine, WOLVERINE_PRINT } from '../bodies/wolverine';
import { asDownload, gridBox, written } from './bodyShapes.test-support';

/** Only the coarse regions matter. The asymmetric outlying barrel shifts the
 * bounding box away from the bearing, as it does on the download. */
function standIn(reach: number): Mesh {
  const brick = (lo: Vec3, hi: Vec3) => gridBox(lo, hi, () => 2);
  const leg = brick([4, -9, 0], [16, 9, 47]);

  return asDownload(
    [
      ...leg,
      ...mirrorX(leg),
      ...brick([-16, -9, 47], [16, 9, 62]),
      ...brick([-31, -12, 62], [31, 11, 84]),
      ...brick([26, 1, 54], [reach, 33, 60]),
      ...brick([2, -4, 80], [4, 11, 100]),
    ],
    '-y',
  );
}

it('pins the standing 6R and refuses to build without it', () => {
  expect(BODIES.wolverine.inputs).toEqual([WOLVERINE_PRINT]);
  expect(() => buildBody('wolverine', 'unused.stl')).toThrow(
    WOLVERINE_PRINT.original,
  );
});

it('centers on the thighs, discards the printed weapons and closes every cut', () => {
  const parts = wolverine(standIn(40));
  const body = written(parts.flatMap((p) => p.mesh));
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  expect(attachedGroups(body)).toHaveLength(1);
  const { lo, hi } = bounds(body);
  expect([lo[2], hi[2]]).toEqual([0, 100]);
  expect(lo[0]).toBe(-hi[0]);
  expect(hi[1]).toBeLessThan(30);
  expect(wolverine(standIn(52))).toEqual(parts);
  // Head loss clips at the glass half-width plus the cockpit margin.
  const headHalf = 4.8 + 0.4 * 6;
  for (const { name, mesh } of parts.filter((p) =>
    p.name.startsWith('aerial'),
  )) {
    const { lo, hi } = bounds(mesh);
    expect([name, Math.max(-lo[0], hi[0]) < headHalf]).toEqual([name, true]);
  }
  const byName = new Map(parts.map((p) => [p.name, bounds(p.mesh)]));
  for (const side of ['left', 'right']) {
    expect(byName.get('leg-' + side)?.lo[2]).toBe(0);
    expect(byName.get('print-shoulder-' + side)?.hi[2]).toBe(84);
    expect(byName.get('receiver-' + side)?.size[0]).toBeGreaterThan(10);
  }
  // The print's own laser and launcher sit above the deck.
  expect(byName.get('hull')?.hi[2]).toBeCloseTo(75.6, 3);
  expect(byName.get('glass')!.lo[2]).toBeGreaterThan(byName.get('chin')!.hi[2]);
}, 30000);
