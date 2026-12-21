/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ConeGeometry, type BufferGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from '../gallery/stripMesh';

import { barrelAxis } from '../gallery/barrelAxis';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { resolveAmbiguous } from '../gallery/resolveAmbiguous';
import { supported } from '../gallery/stripCandidates';
import { articulatedClaw } from '../gallery/stripClaw';
import { stripMesh } from '../gallery/stripMesh';

function claw(
  change: 'intact' | 'empty' | 'straight' | 'larger' | 'gap' | 'brace',
) {
  const parts: BufferGeometry[] = [
    new BoxGeometry(8, 5, 4).translate(1.5, 4, 0),
    new BoxGeometry(2, 3, 3).translate(4, 6.25, 0),
    new BoxGeometry(0.8, 6, 0.8).translate(4, 10, 0),
    new BoxGeometry(5, 4, 3.5).translate(-0.5, 8, 0),
  ];
  for (const x of [-2, -0.5, 1]) {
    if (x === 1 && change === 'empty') continue;
    parts.push(new BoxGeometry(1, 1.5, 1).translate(x, 10.5, 0));
    const length = x === 1 && change === 'larger' ? 3.4 : 2.6;
    const finger = new ConeGeometry(0.44, length, 16);
    if (change === 'straight') finger.translate(x, 11 + length / 2, 0);
    else
      finger
        .rotateX(Math.PI / 2)
        .translate(x, 11.25, x === 1 && change === 'gap' ? 3 : length / 2);
    parts.push(finger);
  }
  if (change === 'brace')
    parts.push(new BoxGeometry(1, 1, 1).translate(4.65, 12, 0));
  const mesh = stripMesh(
    parts.map((b) => ({
      positions: Float32Array.from(b.getAttribute('position').array),
      normals: Float32Array.from(b.getAttribute('normal').array),
      indices: Uint32Array.from(b.getIndex()!.array),
      group: G.Upper,
      material: M.Armor,
    })),
    G.Upper,
  );
  const { lo, hi } = mesh.shells[2];
  const gun = supported(mesh, { shell: 2, kind: 'shell', lo, hi }, 1, 40)!;
  expect(gun.support).toBe(1);
  return articulatedClaw(mesh, gun, [{ ...gun, shell: 5, support: 4 }]);
}

function shifted(mesh: IStripMesh, shell: number, scale: number) {
  const positions = mesh.positions.slice();
  const vertices = new Set(
    mesh.shells[shell].triangles.flatMap((t) => [
      mesh.indices[t * 3],
      mesh.indices[t * 3 + 1],
      mesh.indices[t * 3 + 2],
    ]),
  );
  const { lo, hi } = mesh.shells[shell];
  for (const v of vertices)
    for (const j of [0, 1, 2]) {
      const middle = (lo[j] + hi[j]) / 2;
      positions[3 * v + j] = middle + scale * (positions[3 * v + j] - middle);
    }
  return { ...mesh, positions };
}

describe('a separate gun beside a three-fingered claw', () => {
  it('checks even the two digits outside the projection of a competing thumb', () => {
    expect(claw('intact')).toBe(true);
    expect(claw('empty')).toBe(false);
    expect(claw('straight')).toBe(false);
    expect(claw('larger')).toBe(false);
    expect(claw('gap')).toBe(false);
    expect(claw('brace')).toBe(false);
  });
  itWithModels.each(['studio', 'board'] as const)(
    'keeps both posed Exhumer hands and resolves only the measured barrels at %s',
    (level) => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['exhumer-exr-2x']);
      const asset = job.body.models.find((s) => s.id === 'exhumer-exr-2x')!;
      const mesh = stripMesh(
        readGalleryLevel(asset, level, directory),
        G.Upper,
      );
      for (const { arm, gun, fingers, other } of [
        { arm: L.LEFT_ARM, gun: 34, fingers: [22, 23], other: 21 },
        { arm: L.RIGHT_ARM, gun: 35, fingers: [31], other: 32 },
      ]) {
        const candidates = [...fingers, gun].map((shell) => {
          const { lo, hi } = mesh.shells[shell];
          return supported(mesh, { lo, hi, shell, kind: 'shell' }, 1, 49.5)!;
        });
        expect(candidates.every(Boolean)).toBe(true);
        expect(
          candidates.filter((c) => barrelAxis(mesh, c, 1)).map((c) => c.shell),
        ).toEqual([gun]);
        const chosen = resolveAmbiguous(mesh, candidates, arm, 1);
        expect(chosen?.shell).toBe(gun);
        expect(resolveAmbiguous(mesh, [...candidates].reverse(), arm, 1)).toBe(
          chosen,
        );
        expect(
          resolveAmbiguous(mesh, candidates, L.LEFT_TORSO, 1),
        ).toBeUndefined();
        expect(
          resolveAmbiguous(mesh, [...candidates, candidates[0]], arm, 1),
        ).toBeUndefined();
        expect(
          resolveAmbiguous(
            mesh,
            [
              { ...candidates[0], support: candidates.at(-1)!.support },
              ...candidates.slice(1),
            ],
            arm,
            1,
          ),
        ).toBeUndefined();
        const protectedFaces = new Set(mesh.protectedFaces).add(
          mesh.shells[other].triangles[0],
        );
        expect(
          resolveAmbiguous({ ...mesh, protectedFaces }, candidates, arm, 1),
        ).toBeUndefined();
        expect(
          resolveAmbiguous(shifted(mesh, other, 1.08), candidates, arm, 1),
        ).toBeUndefined();
      }
    },
  );
});
