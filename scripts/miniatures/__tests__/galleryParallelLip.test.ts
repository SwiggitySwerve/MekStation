/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { launcherOutline } from '../gallery/launcherOutline';
import { launcherFace } from '../gallery/stripLaunchers';
import { stripMesh } from '../gallery/stripMesh';

describe('a thin launcher rim beside a broader slanted chamfer', () => {
  const center = new Vector3();
  const span = 5;
  const parallelTo = new Vector3(0, 1, 0);
  const edge = [0, 2, 0, 0, 2, 2, 4, 2.5, 0];
  const lip = [0, 2, 0, 0, 2, 1, 1, 2, 0];
  const face = (triangles: number[]) =>
    launcherFace(Float32Array.from(triangles), 1, { center, span, parallelTo });

  it('recognizes the actual parallel patch in either triangle order', () => {
    for (const triangles of [
      [...edge, ...lip],
      [...lip, ...edge],
    ]) {
      expect(
        launcherFace(Float32Array.from(triangles), 1, { center, span })!.normal
          .x,
      ).toBeLessThan(-0.1);
      expect(face(triangles)?.normal).toEqual(parallelTo);
      expect(face(triangles)?.point.y).toBe(2);
    }
  });

  it('requires an independently parallel patch facing the well axis', () => {
    expect(face(edge)).toBeUndefined();
    expect(face([...edge, 0, 2, 0, 0, 2, 1, 1, 2.02, 0])).toBeUndefined();
    expect(face([...edge, 0, 2, 0, 1, 2, 0, 0, 2, 1])).toBeUndefined();
  });

  itWithModels(
    'keeps the Bruin four-port lips at the same depth and opposite yaw',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['bruin-unknown']);
      const asset = job.body.models.find((m) => m.id === 'bruin-standard')!;
      const mesh = stripMesh(
        readGalleryLevel(asset, 'studio', directory),
        G.Upper,
      );
      const sides = [-1, 1].map((sign) => {
        const candidates = mesh.shells.filter(
          ({ lo, hi }) =>
            lo[2] < 42 &&
            hi[2] > 42 &&
            lo[0] < sign * 11 &&
            hi[0] > sign * 11 &&
            hi[1] > 7 &&
            hi[2] - lo[2] < 3,
        );
        expect(candidates).toHaveLength(1);
        const { id } = candidates[0];
        const plate = launcherOutline(mesh, id, 1, 4)!;
        expect(plate.wells).toHaveLength(4);
        expect(plate.frame.origin[1]).toBeCloseTo(5.58, 1);
        expect(plate.frame.forward[0]).toBeCloseTo(sign * 0.4471, 3);
        expect(launcherOutline(mesh, id, 1, 5)?.wells).toBeUndefined();
        return plate;
      });
      expect(sides[0].frame.origin[1]).toBeCloseTo(sides[1].frame.origin[1], 3);
      expect(sides[0].width).toBeCloseTo(sides[1].width, 2);
    },
  );
});
