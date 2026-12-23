/**
 * The bytes of a model file for one fixed input. Every released model was
 * written by this encoder, so a changed byte here is a changed SHA-256 in the
 * manifests. The input uses every paint in both moving groups.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { createHash } from 'node:crypto';

import type { IMiniatureSurface } from '../format';

import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { encodeMiniature } from '../encode';

function surface(
  group: MechPartGroup,
  material: MechPartMaterial,
  vertices: number,
  seed: number,
): IMiniatureSurface {
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  for (let i = 0; i < positions.length; i++)
    positions[i] = (((i + seed) * 7919) % 2003) / 97 - 9;
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  const indices = new Uint32Array(9);
  for (let i = 0; i < indices.length; i++)
    indices[i] = (i * 5 + seed) % vertices;
  return { group, material, positions, normals, indices };
}

it('writes the same bytes for the same surfaces', () => {
  const surfaces = [MechPartGroup.Lower, MechPartGroup.Upper].flatMap(
    (group, k) =>
      Object.values(MechPartMaterial).map((material, i) =>
        surface(group, material, 4 + i, i + k),
      ),
  );
  const file = encodeMiniature(surfaces, {
    id: 'proof',
    sourceHash: 'abc',
    level: 'board',
    credit: 'Proof credit',
  });
  expect(createHash('sha256').update(file).digest('hex')).toBe(
    '1a06c41eb47f04b60c89d295b5cb5d6cea56bb2b595ea75df837e5654fbbeb4f',
  );
});
