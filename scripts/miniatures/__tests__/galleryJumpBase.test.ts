/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { jumpBase } from '../gallery/jumpBase';
import { stripMesh } from '../gallery/stripMesh';

function base(x = 0): IMiniatureSurface {
  const geom = new BoxGeometry(6, 6, 5).translate(x, 0, 2.5);
  const positions = new Float32Array(geom.getAttribute('position').array);
  const idx = geom.getIndex()!.array;
  const indices = [];
  for (let i = 0; i < idx.length; i += 3)
    if ([0, 1, 2].some((k) => positions[idx[i + k] * 3 + 2] > 0))
      indices.push(idx[i], idx[i + 1], idx[i + 2]);
  return {
    group: G.Lower,
    material: M.Frame,
    positions,
    normals: new Float32Array(geom.getAttribute('normal').array),
    indices: new Uint32Array(indices),
  };
}
const run = (...body: IMiniatureSurface[]) =>
  jumpBase(stripMesh(body, G.Lower));

it('closes the unique planar floor rim with a downward face per triangle', () => {
  const shell = base();
  const cap = run(shell)!;
  expect(cap.indices).toHaveLength(6);
  const { indices: t, positions: p } = cap;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [3 * t[i], 3 * t[i + 1], 3 * t[i + 2]];
    expect(
      (p[b] - p[a]) * (p[c + 1] - p[a + 1]) -
        (p[c] - p[a]) * (p[b + 1] - p[a + 1]),
    ).toBeLessThan(0);
  }
  expect(run(shell, cap)).toBeUndefined();
});
it('rejects multiple contours, an interrupted rim, duplicate triangles and a lifted corner', () => {
  const part = base();
  expect(run(part, base(8))).toBeUndefined();
  const omit = part.indices.slice(6);
  expect(run({ ...part, indices: omit })).toBeUndefined();
  expect(run(part, part)).toBeUndefined();
  expect(run({ ...part, material: M.Armor })).toBeUndefined();
  const shifted = part.positions.slice();
  for (let i = 0; i < shifted.length; i += 3)
    if (shifted[i] > 0 && shifted[i + 1] > 0 && !shifted[i + 2])
      shifted[i + 2] = 0.2;
  expect(run({ ...part, positions: shifted })).toBeUndefined();
});
