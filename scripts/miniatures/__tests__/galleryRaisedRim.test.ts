/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ExtrudeGeometry, Path, Quaternion, Shape } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { launcherOutline } from '../gallery/launcherOutline';
import { launcherPlate } from '../gallery/stripLaunchers';
import { stripMesh } from '../gallery/stripMesh';
import { confirmsRaisedRim } from '../gallery/stripRaisedRim';

function fixture(sign: number, closed = true) {
  const lip = new Shape();
  lip.moveTo(-2, -2);
  lip.lineTo(2, -2);
  lip.lineTo(2, 2);
  lip.lineTo(-2, 2);
  lip.closePath();
  const scan = [];
  for (const x of [-1, 1])
    for (const y of [-1, 1]) {
      const hole = new Path();
      hole.absarc(x, y, 0.5, 0, Math.PI * 2, true);
      lip.holes.push(hole);
      scan.push({ x, y, radius: 0.5, recess: 0.05, bottom: 0.17 });
    }
  const plate = new ExtrudeGeometry(lip, {
    depth: 0.51,
    bevelEnabled: false,
    curveSegments: 12,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, -0.51, 0)
    .rotateZ(sign === 1 ? 0 : Math.PI);
  const p = [...plate.getAttribute('position').array];
  if (closed) {
    const floor = new BoxGeometry(4, 0.2, 4)
      .translate(0, -sign * 0.61, 0)
      .toNonIndexed();
    p.push(...floor.getAttribute('position').array);
  }
  const mesh = stripMesh(
    [
      {
        positions: Float32Array.from(p),
        normals: new Float32Array(p.length),
        indices: Uint32Array.from({ length: p.length / 3 }, (_, i) => i),
        group: G.Upper,
        material: M.Armor,
      },
    ],
    G.Upper,
  );
  expect(mesh.shells).toHaveLength(1);
  const face = launcherOutline(mesh, 0, sign, 4)!;
  expect(face?.wells).toHaveLength(4);
  return {
    mesh,
    shell: 0,
    sign,
    span: 4,
    expected: 4,
    face,
    view: { inverse: new Quaternion(), front: 0.18 },
    low: scan,
    high: [...scan].reverse(),
  };
}

describe('a recessed insert with a raised rim', () => {
  it('rejects different well floors even when both scans agree with each one', () => {
    const basis = fixture(1);
    const positions = basis.mesh.positions.slice();
    for (let i = 0; i < positions.length; i += 3)
      if (positions[i + 1] < -0.1) positions[i + 1] += positions[i] * 0.08;
    const scan = basis.low.map((w) => ({
      ...w,
      bottom: w.bottom - w.x * 0.02,
    }));
    expect(
      confirmsRaisedRim({
        ...basis,
        mesh: { ...basis.mesh, positions },
        low: scan,
        high: scan,
      }),
    ).toBe(false);
  });
  it.each([1, -1])(
    'requires aligned centers at both resolutions and a real well floor facing %i',
    (sign) => {
      const basis = fixture(sign);
      expect(confirmsRaisedRim(basis)).toBe(true);
      const [first, ...rest] = basis.high;
      expect(
        confirmsRaisedRim({
          ...basis,
          high: [{ ...first, x: first.x + 0.2 }, ...rest],
        }),
      ).toBe(false);
      expect(
        confirmsRaisedRim({
          ...basis,
          low: [{ ...first, radius: 0.2 }, ...rest],
        }),
      ).toBe(false);
      expect(
        confirmsRaisedRim({
          ...basis,
          low: [{ ...first, bottom: 0.12 }, ...rest],
        }),
      ).toBe(false);
      expect(
        confirmsRaisedRim({
          ...basis,
          high: [{ ...first, recess: 0.02 }, ...rest],
        }),
      ).toBe(false);
      expect(
        confirmsRaisedRim({ ...basis, high: [first, ...basis.high] }),
      ).toBe(false);
      expect(confirmsRaisedRim({ ...basis, low: rest })).toBe(false);
      expect(
        confirmsRaisedRim({
          ...basis,
          face: { ...basis.face, projected: true },
        }),
      ).toBe(false);
      expect(confirmsRaisedRim(fixture(sign, false))).toBe(false);
    },
  );
  itWithModels.each(['studio', 'board'] as const)(
    'isolates only the seven-port Kheper cassette on %s',
    (level) => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['kheper-khp-7r']);
      const mesh = stripMesh(
        readGalleryLevel(job.asset, level, directory),
        G.Upper,
      );
      const eligible = (n: number) =>
        mesh.shells
          .filter(({ hi }) => hi[0] < 0)
          .filter(({ id, lo, hi }) =>
            launcherPlate(
              mesh,
              { shell: id, lo, hi, kind: 'shell' },
              1,
              42.93,
              n,
              () => launcherOutline(mesh, id, 1, n),
            ),
          )
          .map((s) => s.id);
      const lip = launcherOutline(mesh, 13, 1, 7);
      expect(lip?.wells).toHaveLength(7);
      if (level === 'studio') {
        const { lo, hi } = mesh.shells[13];
        const part = { shell: 13, lo, hi, kind: 'shell' as const };
        expect(launcherPlate(mesh, part, 1, 42.93, 7)).toBe(false);
        expect(launcherPlate(mesh, part, 1, 42.93, 7, () => undefined)).toBe(
          false,
        );
      }
      expect(eligible(6)).toEqual([]);
      expect(eligible(7)).toEqual([13]);
      expect(eligible(8)).toEqual([]);
    },
  );
});
