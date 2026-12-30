/**
 * The published weapon files are the shapes their manifest describes.
 * @spec docs/miniature-weapon-mounts.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describeWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { decodeSurfaces } from '../../miniatureAssets/decode';
import { weaponUrl } from '../../miniatureAssets/pack';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { WEAPON_FITTINGS, type IWeaponShape } from '../fittings';

const LEVELS = ['board', 'studio'] as const;

function measure(shape: IWeaponShape, level: (typeof LEVELS)[number]) {
  const path = weaponUrl(shape, level).replace(/\?.*/, '');
  const surfaces = decodeSurfaces(readFileSync(join('public', path)), {
    id: shape.id,
    sourceHash: shape.sourceHash,
    level,
  });
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const { positions } of surfaces)
    positions.forEach((v, i) => {
      lo[i % 3] = Math.min(lo[i % 3], v);
      hi[i % 3] = Math.max(hi[i % 3], v);
    });
  return {
    groups: [...new Set(surfaces.map((s) => s.group))],
    triangles: surfaces.reduce((n, s) => n + s.indices.length / 3, 0),
    corners: [...lo, ...hi],
  };
}

describeWithModels('the published weapon files', () => {
  it('hold every shape at both levels, with its own triangles, size and place', () => {
    expect(WEAPON_FITTINGS.shapes.length).toBeGreaterThan(100);
    const wrong: string[] = [];
    for (const shape of WEAPON_FITTINGS.shapes)
      for (const level of LEVELS) {
        const { groups, triangles, corners } = measure(shape, level);
        // The board mesh is a simpler one, so its corners may lie a little in.
        const slack = level === 'studio' ? 0.001 : 0.35;
        const off = Math.max(
          ...shape.box.flat().map((v, i) => Math.abs(v - corners[i])),
        );
        if (
          groups.join() !== String(MechPartGroup.Lower) ||
          triangles !== shape[level].triangles ||
          off > slack
        )
          wrong.push(`${shape.id} ${level} ${triangles} ${off.toFixed(3)}`);
      }
    expect(wrong).toEqual([]);
  });
});
