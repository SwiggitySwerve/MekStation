/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { correctMirror, winding } from '../gallery/shellWinding';
import { stripMesh } from '../gallery/stripMesh';

function arm(x: number, inside = false, height = 10): IMiniatureSurface {
  const geo = new BoxGeometry(3, 4, height).translate(x, 1, 22);
  const indices = Uint32Array.from(geo.getIndex()!.array);
  const normals = Float32Array.from(geo.getAttribute('normal').array);
  if (inside) {
    for (let i = 0; i < indices.length; i += 3)
      [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
    for (let i = 0; i < normals.length; i++) normals[i] *= -1;
  }
  return {
    group: G.Upper,
    material: M.Armor,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals,
    indices,
  };
}

const left = arm(-8, true);
const right = arm(8);
function repair(a: IMiniatureSurface, b: IMiniatureSurface = right) {
  const body = [a, b];
  const mesh = stripMesh(body, G.Upper);
  const [one, two] = mesh.shells;
  return correctMirror(body, mesh, one, two);
}

describe('closed mirrored-shell winding', () => {
  it('corrects only the negative shell and preserves all positions and original buffers', () => {
    const before = surfaceDigest([left, right]);
    const fit = repair(left)!;
    expect(fit.shell.id).toBe(0);
    expect(fit.surfaces[1]).toBe(right);
    expect(fit.surfaces[0].positions).toBe(left.positions);
    expect(fit.surfaces[0].indices).toEqual(arm(-8).indices);
    expect(fit.surfaces[0].normals).toEqual(arm(-8).normals);
    expect(surfaceDigest([left, right])).toBe(before);
    expect(repair(right, left)?.shell.id).toBe(1);
  });

  it('requires opposing and similarly sized volumes with consistent normals', () => {
    expect(repair(arm(-8))).toBeUndefined();
    expect(repair(left, arm(8, true))).toBeUndefined();
    expect(repair(left, arm(8, false, 8))).toBeUndefined();
    expect(repair({ ...left, normals: arm(-8).normals })).toBeUndefined();
    expect(repair({ ...left, material: M.Helmet })).toBeUndefined();
  });

  it('rejects missing or inconsistently wound faces even if total volume is still negative', () => {
    const oneBack = left.indices.slice();
    [oneBack[0], oneBack[1]] = [oneBack[1], oneBack[0]];
    for (const indices of [oneBack, left.indices.slice(3)]) {
      const bad = { ...left, indices };
      const mesh = stripMesh([bad], G.Upper);
      const stats = winding(mesh, mesh.shells[0]);
      expect(stats.volume).toBeLessThan(0);
      expect(stats.closed).toBe(false);
      expect(repair(bad)).toBeUndefined();
    }
    expect(
      repair(left, { ...right, indices: right.indices.slice(3) }),
    ).toBeUndefined();
  });
});
