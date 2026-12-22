/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import {
  firstHit,
  type Face,
} from '../../../../../scripts/miniatures/gallery/barrelSections';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { groupBounds } from '../surfaces';
import { LEVELS, sculpt, surfaces } from '../weaponGeometry';
import { sculptModule } from '../weapons';

describe.each(LEVELS)('machine gun openings on %s', (level) => {
  it.each([
    { style: 'machine-gun.light.s1', count: 1, front: 5.4 },
    { style: 'machine-gun.ams.s1', count: 4, front: 4.85 },
  ] as const)(
    'exposes every graphite bore in $style',
    ({ style, count, front }) => {
      const parts = sculpt(level, (f) => sculptModule(f, style));
      const bores = parts.filter((part) => part.id.endsWith('/bore'));
      expect(bores).toHaveLength(count);
      const crowns = parts.filter((part) => part.id.endsWith('/crown'));
      expect(crowns).toHaveLength(count);
      for (const crown of crowns) {
        expect(groupBounds(surfaces([crown]), G.Upper).hi[1]).toBeCloseTo(
          front,
          5,
        );
      }

      // A capped pipe can sit inside a recessed crown and still hide its bore.
      const other: Face[] = [];
      for (const { positions, indices } of surfaces(
        parts.filter((part) => !bores.includes(part)),
      )) {
        const vertex = (i: number) =>
          new Vector3().fromArray(positions, indices[i] * 3);
        for (let i = 0; i < indices.length; i += 3)
          other.push([vertex(i), vertex(i + 1), vertex(i + 2)]);
      }
      for (const bore of bores) {
        expect(bore.material).toBe(M.Frame);
        const { lo, hi } = groupBounds(surfaces([bore]), G.Upper);
        expect(hi[1]).toBeLessThan(front);
        for (const fraction of [0.3, 0.5, 0.7]) {
          const x = lo[0] + (hi[0] - lo[0]) * fraction;
          const ray = new Ray(
            new Vector3(x, front + 1, (lo[2] + hi[2]) / 2),
            new Vector3(0, -1, 0),
          );
          expect(firstHit(ray, other)).toBeGreaterThan(ray.origin.y - hi[1]);
        }
      }
    },
  );
});
