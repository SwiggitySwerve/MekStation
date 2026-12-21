/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh } from '../gallery/stripMesh';
import { matchingShell } from '../gallery/stripShellGeometry';

// One triangle per entry. Only the first corner is shared within a group.
function mesh(groups: number[]) {
  const positions = Float32Array.from(
    groups.flatMap((x, i) => [x, 0, 0, x + 1, 1, i + 1, x + 1, -1, i + 1]),
  );
  return stripMesh(
    [
      {
        group: G.Upper,
        material: M.Armor,
        positions,
        normals: new Float32Array(positions.length),
        indices: Uint32Array.from({ length: groups.length * 3 }, (_, i) => i),
      },
    ],
    G.Upper,
  );
}
const source = mesh([0, 10, 0]);
const part = source.shells[source.shellByTriangle[0]];
it('matches an entire transformed shell even when all coordinates moved', () => {
  const moved = mesh([7, 17, 7]);
  expect(matchingShell(moved, part)).toBe(
    moved.shells[moved.shellByTriangle[0]],
  );
});
it.each([
  ['merge', [0, 0, 0]],
  ['split', [0, 10, 20]],
  ['equal-count exchange', [0, 0, 20]],
] as const)('rejects %s after re-welding', (_name, groups) => {
  expect(matchingShell(mesh([...groups]), part)).toBeUndefined();
});
