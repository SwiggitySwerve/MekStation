/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { matchesShaftTwin } from '../gallery/shaftTwin';
import { stripMesh } from '../gallery/stripMesh';

function insert(x: number, material: M, dent = 0): IMiniatureSurface {
  const geo = new BoxGeometry(2, 6, 2, 4, 4, 4).translate(x, 1, 22);
  const positions = Float32Array.from(geo.getAttribute('position').array);
  // Small dents inside a side plate leave each extent untouched.
  for (let i = 0; i < positions.length; i += 3) {
    if (
      positions[i] === x + 1 &&
      positions[i + 1] === 1 &&
      Math.abs(positions[i + 2] - 22) === 0.5
    )
      positions[i] -= dent;
  }
  return {
    group: G.Upper,
    material,
    positions,
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
}

const candidate = insert(-8, M.Helmet);
const reference = insert(8, M.Armor);
function matches(first = candidate, second = reference, studio = true) {
  const mesh = stripMesh([first, second], G.Upper);
  return matchesShaftTwin(mesh, mesh.shells[0], mesh.shells[1], studio);
}

describe('translated shaft skins', () => {
  it('needs an independent, closed and unprotected reference', () => {
    expect(matches()).toBe(true);
    const mesh = stripMesh([reference], G.Upper);
    expect(matchesShaftTwin(mesh, mesh.shells[0], mesh.shells[0], true)).toBe(
      false,
    );
    expect(matches(candidate, { ...reference, material: M.Eye })).toBe(false);
    expect(
      matches(candidate, { ...reference, indices: reference.indices.slice(3) }),
    ).toBe(false);
  });

  it('checks skin relief on both copies even if shaft extents agree', () => {
    expect(matches(insert(-8, M.Helmet, 0.1))).toBe(false);
    expect(matches(candidate, insert(8, M.Armor, 0.1))).toBe(false);
    expect(matches(insert(-8, M.Helmet, 0.25), reference, false)).toBe(false);
  });
});
