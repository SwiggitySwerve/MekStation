/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, ExtrudeGeometry, Path, Shape } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { launcherOutline } from '../gallery/launcherOutline';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { launcherPlate } from '../gallery/stripLaunchers';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

/** The central two tubes stand ahead of the other four. Each blind
 * recess ends before the lip of the next tier starts. */
function steppedPlate(
  sign: number,
  radius = 0.46,
  depth = 0.3,
  reach = 1,
  brace = false,
) {
  const points: number[] = [];
  for (const x of [-1.5, 0, 1.5]) {
    const plate = new Shape();
    plate.moveTo(-0.75, -1.5);
    plate.lineTo(0.75, -1.5);
    plate.lineTo(0.75, 1.5);
    plate.lineTo(-0.75, 1.5);
    plate.closePath();
    const back = plate.clone();
    for (const z of [-0.75, 0.75]) {
      const opening = new Path();
      opening.absellipse(
        0,
        z,
        0.46,
        x || z < 0 ? 0.46 : radius,
        0,
        Math.PI * 2,
        true,
        0,
      );
      plate.holes.push(opening);
    }
    const front = reach - (x ? 0.5 : 0);
    const part = (shape: Shape, y: number, length: number) => {
      const b = new ExtrudeGeometry(shape, {
        depth: length,
        bevelEnabled: false,
        curveSegments: 8,
      })
        .rotateX(-Math.PI / 2)
        .translate(x, y, 0)
        .rotateZ(sign > 0 ? 0 : Math.PI);
      points.push(...b.getAttribute('position').array);
    };
    part(plate, front - depth, depth);
    part(back, 0, front - depth);
  }
  const casing = new BoxGeometry(5, 1, 4)
    .translate(0, -sign * 0.4, 0)
    .toNonIndexed();
  points.push(...casing.getAttribute('position').array);
  if (brace) {
    const neighbor = new BoxGeometry(0.6, 0.16, 0.5)
      .translate(2.25, sign * 0.3, 0)
      .toNonIndexed();
    points.push(...neighbor.getAttribute('position').array);
  }
  const mesh = stripMesh(
    [
      {
        positions: Float32Array.from(points),
        normals: new Float32Array(points.length),
        indices: Uint32Array.from({ length: points.length / 3 }, (_, i) => i),
        material: M.Armor,
        group: G.Upper,
      },
    ],
    G.Upper,
  );
  expect(mesh.shells).toHaveLength(brace ? 3 : 2);
  const { lo, hi } = mesh.shells[0];
  return (expected: number) =>
    launcherPlate(
      mesh,
      { lo, hi, shell: 0, kind: 'shell' },
      sign,
      50,
      expected,
    );
}

describe('launcher recesses at different depths', () => {
  it.each([1, -1])(
    'counts all six distinct wells on both tiers facing %i',
    (sign) => {
      const match = steppedPlate(sign);
      expect(match(6)).toBe(true);
      expect(match(4)).toBe(false);
      expect(match(5)).toBe(false);
      expect(match(7)).toBe(false);
    },
  );
  it('never fills in a missing bore from a groove, a dimple or a long, unsupported housing', () => {
    expect(steppedPlate(1, 0.08)(6)).toBe(false);
    expect(steppedPlate(1, 0.46, 0.011)(6)).toBe(false);
    expect(steppedPlate(1, 0.46, 0.3, 10)(6)).toBe(false);
  });
  it('keeps a plate that also supports a neighboring shell', () => {
    expect(steppedPlate(1, 0.46, 0.3, 1, true)(6)).toBe(false);
  });
  itWithModels(
    'keeps the Cossack torso carrying the arms even when its armor has six recesses',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['cossack-c-sk1']);
      const asset = job.body.models.find((m) => m.id === 'cossack-standing')!;
      for (const level of ['studio', 'board'] as const) {
        const mesh = stripMesh(
          readGalleryLevel(asset, level, directory),
          G.Upper,
        );
        const { id, lo, hi } = mesh.shells[58];
        expect(hi[0] - lo[0]).toBeGreaterThan(13);
        expect(hi[2] - lo[2]).toBeGreaterThan(11);
        expect(
          launcherPlate(mesh, { shell: id, lo, hi, kind: 'shell' }, 1, 50, 6),
        ).toBe(false);
      }
    },
  );
  itWithModels(
    'recognizes the overhanging Night Wolf insert when supported only by its larger arm',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['night-wolf-unknown']);
      const asset = job.body.models.find(
        (m) => m.id === 'night-wolf-standard',
      )!;
      for (const level of ['studio', 'board'] as const) {
        const mesh = stripMesh(
          readGalleryLevel(asset, level, directory),
          G.Upper,
        );
        const { id, lo, hi } = mesh.shells[level === 'board' ? 22 : 24];
        expect(launcherOutline(mesh, id, 1, 9)?.wells).toHaveLength(9);
        expect(
          launcherPlate(mesh, { shell: id, lo, hi, kind: 'shell' }, 1, 50, 9),
        ).toBe(true);
      }
    },
  );
  itWithModels(
    'distinguishes the Tundra Wolf insert from its deep arm with duplicate wells',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['tundra-wolf-2']);
      const asset = job.body.models.find((m) => m.id === 'tundra-wolf-4')!;
      for (const level of ['studio', 'board'] as const) {
        const mesh = stripMesh(
          readGalleryLevel(asset, level, directory),
          G.Upper,
        );
        const inserts = mesh.shells.filter(
          ({ id, lo, hi }) =>
            hi[0] < 0 &&
            launcherPlate(mesh, { shell: id, lo, hi, kind: 'shell' }, 1, 50, 9),
        );
        expect(inserts.map((s) => s.id)).toEqual([level === 'studio' ? 9 : 15]);
      }
    },
  );
  itWithModels(
    'measures the entire stepped Shogun lip and the three raised wells independently',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['shogun-shg-2h']);
      const asset = job.body.models.find((m) => m.id === 'shogun-shg-2f')!;
      for (const level of ['studio', 'board'] as const) {
        const mesh = stripMesh(
          readGalleryLevel(asset, level, directory),
          G.Upper,
        );
        for (const id of level === 'studio' ? [26, 27] : [24, 25]) {
          const face = launcherOutline(mesh, id, 1, 15)!;
          expect(face.width).toBeGreaterThan(6.8);
          expect(face.height).toBeGreaterThan(7);
          expect(face.frame.forward[1]).toBeGreaterThan(0.999);
          expect(face.wells).toHaveLength(15);
          expect(
            face.wells!.filter((w) => Math.hypot(w.x, w.z) < 2),
          ).toHaveLength(3);
          const raised = face.wells!.filter((w) => w.extension);
          expect(raised).toHaveLength(3);
          for (const w of raised) {
            const center = Math.hypot(w.x, w.z);
            expect(center).toBeLessThan(2);
            expect(w.extension).toBeGreaterThan(center < 0.4 ? 0.73 : 0.5);
            expect(w.extension).toBeLessThan(center < 0.4 ? 1.05 : 0.73);
          }
          expect(face.projected).toBeUndefined();
          expect(launcherOutline(mesh, id, 1, 14)?.wells).toBeUndefined();
        }
      }
    },
  );
  itWithModels(
    'recovers six visible holes on each thin Shogun torso strip despite the simplified rim',
    () => {
      const {
        jobs: [job],
        directory,
      } = readGalleryJobs(['shogun-shg-2h']);
      const asset = job.body.models.find((m) => m.id === 'shogun-shg-2f')!;
      const mesh = stripMesh(
        readGalleryLevel(asset, 'board', directory),
        G.Upper,
      );
      for (const shell of [15, 16]) {
        const lip = launcherOutline(mesh, shell, 1, 6)!;
        expect(lip?.wells).toHaveLength(6);
        expect(lip.height).toBeGreaterThan(9.3);
        expect(lip.width).toBeLessThan(1.3);
        expect(lip.frame.origin[1]).toBeCloseTo(7.48, 1);
        expect(lip.frame.forward[1]).toBeGreaterThan(0.999);
        expect(lip.wells!.every((w) => Math.abs(w.x) < 0.12)).toBe(true);
        expect(launcherOutline(mesh, shell, 1, 5)?.wells).toBeUndefined();
        expect(launcherOutline(mesh, shell, 1, 7)?.wells).toBeUndefined();
      }
    },
  );
  itWithModels.each([
    ['shogun-shg-2h', 'shogun-shg-2f', 15, 6],
    ['perseus-p1', 'perseus-p1a', 20, 6],
  ] as const)(
    'pairs both arm packs and the torso launcher on %s',
    async (ref, id, arm, torso) => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const rosters = new Map();
      for (const stockId of job.body.variantIds)
        rosters.set(stockId, await readGalleryRoster(stockId, C.BIPED));
      const pick = selectGalleryPrint(job, recipes, rosters, directory);
      expect(pick.asset.id).toBe(id);
      expect(pick.score).toMatchObject({ requested: 5, paired: 5, issues: 0 });
      if (id === 'shogun-shg-2f') {
        const sockets = pick.board.paired.filter((p) => p.openings);
        expect(sockets).toHaveLength(4);
        for (const coarse of sockets) {
          const fine = pick.studio.paired.find(
            (p) =>
              p.location === coarse.location && p.openings === coarse.openings,
          )!;
          expect(coarse.face).toBe(fine.face);
        }
      }
      for (const { strip, paired } of [pick.board, pick.studio]) {
        expect(strip.warnings).toEqual([]);
        for (const location of [L.LEFT_ARM, L.RIGHT_ARM, L.RIGHT_TORSO])
          expect(paired).toContainEqual(
            expect.objectContaining({
              location,
              rear: false,
              kind: 'shell',
              openings: location === L.RIGHT_TORSO ? torso : arm,
            }),
          );
        for (const root of paired.filter((p) => p.openings === arm)) {
          expect(root.face?.wells).toHaveLength(arm);
          expect(root.face?.projected).toBeUndefined();
          expect(root.face?.wells?.filter((w) => w.extension)).toHaveLength(
            arm === 15 ? 3 : 0,
          );
        }
      }
    },
    60000,
  );
});
