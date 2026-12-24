/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { prism } from '../bodies/concave';
import { firestarter, FIRESTARTER_PRINT } from '../bodies/firestarter';
import { HEAD_DROP, SIDE_CUT_SHARE } from '../bodies/galleryCuts';
import { bounds, shells } from '../bodies/measure';
import { type IPart } from '../bodies/mesh';
import { asDownload, written } from './bodyShapes.test-support';

// A single arch in place of the fused print. Vary the stance and foot depth
// independently to catch guards that only fit one set of measurements.
function stand(spread = 12, front = 9) {
  const inner = spread - 5;
  const outer = spread + 5;
  return asDownload(
    prism(
      [
        [-outer, 0],
        [-inner, 0],
        [-inner, 40],
        [inner, 40],
        [inner, 0],
        [outer, 0],
        [outer, 100],
        [-outer, 100],
      ],
      -9,
      front,
    ),
    '-y',
  );
}

function model(parts: IPart[]) {
  const body = written(parts.flatMap((p) => p.mesh));
  const part = (name: string) =>
    bounds(parts.find((p) => p.name === name)!.mesh);
  return { body, part };
}

it('requires the pinned base-free print and two separate legs below the hips', () => {
  expect(BODIES.firestarter.inputs).toEqual([FIRESTARTER_PRINT]);
  expect(FIRESTARTER_PRINT.original).toContain('no_base');
  expect(() =>
    firestarter(
      prism(
        [
          [-16, 0],
          [16, 0],
          [16, 100],
          [-16, 100],
        ],
        -8,
        8,
      ),
    ),
  ).toThrow(/leg/);
});

it('keeps the two cut legs and seats their armor on the measured print', () => {
  const a = model(firestarter(stand()));
  const b = model(firestarter(stand(14, 13)));
  for (const side of ['left', 'right']) {
    const sign = side === 'left' ? -1 : 1;
    for (const piece of ['leg', 'greave', 'knee', 'toe-inner', 'toe-outer']) {
      const key = piece + '-' + side;
      expect(b.part(key).hi[0] - a.part(key).hi[0]).toBeCloseTo(sign * 2);
      expect(b.part(key).hi[1] - a.part(key).hi[1]).toBeCloseTo(2);
    }
  }
});

it('writes a connected, closed body with flat sockets and no fixed weapons', () => {
  const parts = firestarter(stand());
  const { body, part } = model(parts);
  expect(brokenParts(parts)).toEqual([]);
  expect(repeatedParts(parts)).toEqual([]);
  expect(attachedGroups(body)).toHaveLength(1);
  expect(parts.filter((p) => p.name.startsWith('WEAPON-'))).toHaveLength(0);
  expect(shells(body).length).toBeGreaterThan(2);
  const { lo, hi, size } = bounds(body);
  expect([lo[2], hi[2]]).toEqual([0, 100]);
  const split = size[0] * SIDE_CUT_SHARE;
  expect(part('core').hi[0]).toBeLessThan(split);
  expect(part('flank-right').lo[0]).toBeGreaterThan(split);
  const glass = part('glass');
  expect(glass.size[2]).toBeCloseTo(2.4);
  expect(part('core').hi[2]).toBeLessThan(glass.lo[2] - HEAD_DROP);
  expect(part('canopy').lo[2]).toBeGreaterThan(glass.lo[2] - HEAD_DROP);
  for (const side of ['left', 'right']) {
    const pad = part('wrist-' + side);
    expect(pad.size[0]).toBeGreaterThan(11);
    expect(pad.hi[1]).toBeGreaterThan(part('receiver-' + side).hi[1]);
  }
});
