import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { tallyEdges } from '../gallery/edgeTally';
import { correctMirror, winding } from '../gallery/shellWinding';
import { stripMesh } from '../gallery/stripMesh';

function arm(
  x: number,
  inside = false,
  height = 10,
  segments = 1,
): IMiniatureSurface {
  const geo = new BoxGeometry(
    3,
    4,
    height,
    segments,
    segments,
    segments,
  ).translate(x, 1, 22);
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

describe('edge tally', () => {
  it('lists every use of an edge and nets the two directions', () => {
    // Two triangles meet properly on edge 1-2; the third repeats a corner.
    const indices = [9, 9, 9, 0, 1, 2, 2, 1, 3, 3, 3, 1];
    const uses = tallyEdges(indices, [1, 2, 3], 10).map(
      ({ ends, faces, balance }) => [ends.join('-'), faces, balance],
    );
    expect(uses).toEqual([
      ['0-1', [1], 1],
      ['1-2', [1, 2], 0],
      ['0-2', [1], -1],
      ['1-3', [2, 3, 3], 1],
      ['2-3', [2], -1],
      ['3-3', [3], -1],
    ]);
  });
});

describe('closed mirrored-shell winding', () => {
  it('rejects a repeated corner even within the reference hole allowance', () => {
    // More than 100 edges keep one open edge below the reference limit.
    // The other two edges of the added triangle cancel on a shared edge.
    const box = arm(8, false, 10, 3);
    const [a, b] = box.indices;
    const indices = Uint32Array.from([...box.indices, a, a, b]);
    const mesh = stripMesh([{ ...box, indices }], G.Upper);
    expect(winding(mesh, mesh.shells[0])).toMatchObject({
      open: 1,
      reference: false,
    });
  });

  it('rejects two closed boxes joined only at a corner', () => {
    const other = arm(11);
    for (let i = 0; i < other.positions.length; i += 3) {
      other.positions[i + 1] += 4;
      other.positions[i + 2] += 10;
    }
    const mesh = stripMesh([right, other], G.Upper);
    expect(mesh.shells).toHaveLength(1);
    expect(winding(mesh, mesh.shells[0])).toMatchObject({
      open: 0,
      closed: false,
      reference: false,
    });
  });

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
