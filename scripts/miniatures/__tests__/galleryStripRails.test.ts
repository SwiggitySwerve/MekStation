/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { stripGalleryWeapons } from '../gallery/strip';
import { supported } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { barrelRails } from '../gallery/stripRails';
import { physicalSectionsForBody } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function assembly(sign: 1 | -1 = 1, roll = 0, armDepth = 6) {
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
  ): IMiniatureSurface {
    const g = new BoxGeometry(w, d, h).translate(x, y, z).rotateY(roll);
    if (sign < 0) g.rotateZ(Math.PI);
    return {
      positions: Float32Array.from(g.getAttribute('position').array),
      normals: Float32Array.from(g.getAttribute('normal').array),
      indices: Uint32Array.from(g.getIndex()!.array),
      group: G.Upper,
      material: M.Frame,
    };
  }
  const arm = box(0, -armDepth / 2, 0, 10, armDepth, 9);
  const collar = box(0, -7, 0, 5.2, 8, 5.2);
  const sleeve = box(0, 2, 0, 3, 12, 3);
  const rails = [
    box(1.3, 1, 0, 0.65, 9, 0.8),
    box(-1.3, 1, 0, 0.65, 9, 0.8),
    box(0, 1, 1.3, 0.8, 9, 0.65),
    box(0, 1, -1.3, 0.8, 9, 0.65),
  ];
  function fit(parts: readonly IMiniatureSurface[]) {
    const mesh = stripMesh([arm, sleeve, ...parts], G.Upper);
    const { lo, hi } = mesh.shells[1];
    const gun = supported(mesh, { lo, hi, shell: 1, kind: 'shell' }, sign, 50)!;
    const picked = barrelRails(mesh, gun, {
      width: 3,
      height: 3,
      reach: 8,
      frame: {
        origin: [0, 8 * sign, 0],
        forward: [0, sign, 0],
        up: [0, 0, 1],
        scale: 1,
      },
    });
    return picked.map((t) => mesh.shellByTriangle[t]).sort();
  }
  return { box, collar, rails, fit };
}

describe('separate barrel splines', () => {
  it.each([1, -1] as const)(
    'requires all four rotated rails, facing %d',
    (sign) => {
      const { collar, rails, fit } = assembly(sign, 0.33);
      expect(fit([rails[2], collar, rails[0], rails[3], rails[1]])).toEqual(
        [2, 4, 5, 6].flatMap((id) => Array<number>(12).fill(id)),
      );
    },
  );
  const { box, collar, rails, fit } = assembly();
  const withoutFirst = rails.slice(1);
  it('leaves the splines when the collar would lose its only support', () => {
    const sample = assembly(1, 0, 2.8);
    expect(sample.fit([sample.collar, ...sample.rails])).toEqual([]);
  });
  it.each([
    ['missing a rail', [collar, ...withoutFirst]],
    ['missing recessed collar', rails],
    ['a fifth rail', [collar, ...rails, box(0.95, 1, 0.95, 0.7, 9, 0.7)]],
    [
      'one shorter rail',
      [collar, ...withoutFirst, box(1.3, 0.65, 0, 0.65, 8.3, 0.8)],
    ],
    ['offset rail', [collar, ...withoutFirst, box(1.3, 1, 0.35, 0.65, 9, 0.8)]],
    [
      'protected rail',
      [collar, ...withoutFirst, { ...rails[0], material: M.Helmet }],
    ],
    ['extra attachment', [collar, ...rails, box(1.75, 3, 0, 0.4, 1, 0.5)]],
    ['gap to collar', [box(0, -7.5, 0, 5.2, 7.5, 5.2), ...rails]],
    [
      'rails extending behind the barrel',
      [
        collar,
        box(1.3, 0, 0, 0.65, 11, 0.8),
        box(-1.3, 0, 0, 0.65, 11, 0.8),
        box(0, 0, 1.3, 0.8, 11, 0.65),
        box(0, 0, -1.3, 0.8, 11, 0.65),
      ],
    ],
  ] as const)('does not claim an assembly with %s', (_, parts) => {
    expect(fit(parts)).toEqual([]);
  });
});

itWithModels(
  'clears the four splines from each Avatar HAG, leaving the arm face and recessed socket intact',
  async () => {
    const {
      jobs: [{ body }],
      recipes,
      directory,
    } = readGalleryJobs(['avatar-av1-o']);
    const id = 'avatar-av1-oj';
    const asset = body.models.find((m) => m.id === id)!;
    const recipe = recipes.find((r) => r.models.some((m) => m.id === id))!;
    const model = recipe.models.find((m) => m.id === id)!;
    const { waist, cockpit } = { ...recipe.treatment, ...model.alignment };
    const { loadout } = await readGalleryRoster(id, C.BIPED);
    const geometry = {
      configuration: C.BIPED,
      sections: physicalSectionsForBody(id, C.BIPED),
      waist,
      cockpit,
      rigid: false,
    };
    for (const level of ['board', 'studio'] as const) {
      const source = readGalleryLevel(asset, level, directory);
      const hash = surfaceDigest(source);
      const { surfaces, removals, warnings } = stripGalleryWeapons(
        source,
        geometry,
        loadout,
      );
      expect(warnings).toEqual([]);
      expect(surfaceDigest(source)).toBe(hash);
      const remaining = stripMesh(surfaces, G.Upper);
      for (const side of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const shot = removals.find((m) => m.location === side)!;
        const [x, y, z] = shot.center;
        expect(shot.axis).toBeDefined();
        // The original four splines reach almost five units past this face.
        const pieces = remaining.shells.filter(
          (p) =>
            p.lo[0] < x + 2 &&
            p.hi[0] > x - 2 &&
            p.lo[2] < z + 2 &&
            p.hi[2] > z - 2,
        );
        expect(
          pieces.filter((p) => p.hi[1] > y + 0.001).map((p) => p.id),
        ).toEqual([]);
        expect(pieces).toHaveLength(2);
        expect(Math.max(...pieces.map((p) => p.hi[1]))).toBeCloseTo(y, 3);
        expect(shot.removedTriangles).toBe(
          side === L.LEFT_ARM
            ? level === 'board'
              ? 655
              : 2916
            : level === 'board'
              ? 647
              : 2950,
        );
      }
    }
  },
  30000,
);
