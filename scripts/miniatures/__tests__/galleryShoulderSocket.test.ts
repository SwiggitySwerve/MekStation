/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { ExtrudeGeometry, Path, Shape } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { twinSleeves } from '../gallery/twinSleeves';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'thunderbolt-tdr-5s';
itWithModels(
  'recognizes the welded shoulder disk independently of the smaller torso launcher',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const roster = await readGalleryRoster(id, C.BIPED);
    const pick = selectGalleryPrint(
      job,
      recipes,
      new Map([[id, roster]]),
      directory,
    );
    expect(pick.score.identified).toBe(false);
    for (const { original, strip, paired } of [pick.studio, pick.board]) {
      const bank = paired.find(
        (r) => r.location === L.RIGHT_TORSO && r.openings === 15,
      );
      expect(bank?.face?.wells).toHaveLength(15);
      expect(bank!.reach).toBeCloseTo(0.705, 2);
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      // Paired layouts can reuse the studio rim. Each repaired floor
      // still sits on its own mesh's measured contact plane.
      const face = strip.removals.find((r) => r.openings === 15)!.face!;
      for (const w of face.wells!) {
        const [x, y, z] = applyFrame(face.frame, [w.x, 0, w.z]);
        expect(frontFace(before, undefined, x, z, 1).depth).toBeCloseTo(
          y - bank!.reach!,
          2,
        );
        expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(
          y - bank!.reach!,
          2,
        );
      }
      const [x, , z] = face.frame.origin;
      expect(frontFace(before, undefined, x, z, 1).depth).toBeCloseTo(
        face.frame.origin[1],
        3,
      );
      expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(
        bank!.center[1],
        3,
      );
      // The two smaller tubes belong to a common recessed housing.
      const small = paired.find(
        (r) => r.location === L.RIGHT_TORSO && r.openings === 2,
      );
      expect(small?.face?.wells).toHaveLength(2);
      expect(small!.reach).toBeCloseTo(0.887, 2);
      expect(small!.face!.width).toBeCloseTo(4.9, 1);
      expect(small!.face!.height).toBeCloseTo(1.86, 1);
      expect(
        strip.warnings.filter((w) =>
          w.startsWith('strip-launcher:Right Torso:'),
        ),
      ).toHaveLength(0);
      expect(strip.warnings).toContain(
        'strip-review-twin-sleeves:Right Torso:front',
      );
      const [midX, , midZ] = small!.center;
      const plate = frontFace(before, undefined, midX, midZ, 1).triangle!;
      const bore = frontFace(before, undefined, 5.08, 34.4, 1).triangle!;
      const right = ({ lo }: { lo: readonly number[] }) => lo[0] > 0;
      expect(twinSleeves(before, 50.5, right)?.face.wells).toHaveLength(2);
      for (const blocked of [plate, bore])
        expect(
          twinSleeves(
            {
              ...before,
              protectedFaces: new Set([...before.protectedFaces, blocked]),
            },
            50.5,
            right,
          ),
        ).toBeUndefined();
      for (const x of [5.08, 7.37]) {
        const floor = frontFace(before, undefined, x, 34.4, 1).depth;
        expect(
          frontFace(before, undefined, x + 0.44, 34.4, 1).depth - floor,
        ).toBeGreaterThan(0.3);
        expect(frontFace(after, undefined, x, 34.4, 1).depth).toBeCloseTo(
          floor,
          2,
        );
        expect(
          frontFace(after, undefined, x + 0.44, 34.4, 1).depth,
        ).toBeCloseTo(floor, 2);
      }
      // Unedited housing, common backing between the pair and cockpit.
      for (const [x, z] of [
        [6.25, 33.4],
        [6.25, 34.4],
        [-2, 39.2],
      ])
        expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(
          frontFace(before, undefined, x, z, 1).depth,
          6,
        );
    }
    const large = roster.loadout.find(
      (m) => m.instanceId === 'mount:Right Torso:lrm-15:0',
    )!;
    const small = roster.loadout.find(
      (m) => m.instanceId === 'mount:Right Torso:srm-2:0',
    )!;
    // Two additional two-hole plates create competing claims on the
    // smaller launcher. A sleeve pair must not override that ambiguity.
    const body = stripMesh(pick.board.original, G.Upper);
    const rivals = [7, 10.5].map((x) => {
      const plate = new Shape();
      plate.moveTo(-1.3, -0.7);
      plate.lineTo(1.3, -0.7);
      plate.lineTo(1.3, 0.7);
      plate.lineTo(-1.3, 0.7);
      plate.closePath();
      for (const dx of [-0.6, 0.6]) {
        const hole = new Path();
        hole.absarc(dx, 0, 0.4, 0, 2 * Math.PI, true);
        plate.holes.push(hole);
      }
      const y = frontFace(body, undefined, x, 37.5, 1).depth;
      const g = new ExtrudeGeometry(plate, { depth: 0.75, bevelEnabled: false })
        .rotateX(-Math.PI / 2)
        .translate(x, y - 0.1, 37.5);
      return {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.from(g.getAttribute('position').array),
        normals: Float32Array.from(g.getAttribute('normal').array),
        indices: Uint32Array.from(
          { length: g.getAttribute('position').count },
          (_, i) => i,
        ),
      };
    });
    const competing = stripGalleryWeapons(
      [...pick.board.original, ...rivals],
      pick.geometry,
      [large, small],
    );
    expect(competing.warnings).toContain(
      'strip-ambiguous:Right Torso:front:2/1',
    );
    expect(competing.removals.some((r) => r.openings === 2)).toBe(false);
    for (const rival of [
      { ...small, name: 'Medium Laser', equipmentId: 'medium-laser' },
      { ...small, name: 'LRM 15', equipmentId: 'lrm-15' },
      { ...small, name: 'SRM 4', equipmentId: 'srm-4' },
    ]) {
      const invalid = stripGalleryWeapons(pick.board.original, pick.geometry, [
        large,
        rival,
      ]);
      expect(invalid.removals.filter((r) => r.openings)).toEqual([]);
    }
  },
  60000,
);

itWithModels(
  'keeps the smaller launcher off the measured right torso shoulder face',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    // This checks the stock pair. The gallery scan separately exercises every variant.
    const { record } = await prepareBody(
      { ...job, body: { ...job.body, variantIds: [id] } },
      recipes,
      directory,
      false,
    );
    expect(record.approved).toBe(false);
    for (const level of [record.levels.studio, record.levels.board]) {
      const placed = level.stockPlacements.filter((p) =>
        p.instanceId.startsWith('mount:Right Torso:'),
      );
      for (const [count, name] of [
        [15, 'lrm-15'],
        [2, 'srm-2'],
      ] as const) {
        const pod = level.table.hardpoints.find(
          (s) =>
            s.location === L.RIGHT_TORSO &&
            s.podFace?.profile?.wells?.length === count,
        );
        expect(pod).toBeDefined();
        expect(
          placed
            .filter((p) => p.hardpointId === pod!.id)
            .map((p) => p.instanceId),
        ).toEqual(['mount:Right Torso:' + name + ':0']);
      }
      expect(new Set(placed.map((p) => p.hardpointId)).size).toBe(2);
      expect(
        level.registrationIssues.some((issue) => issue.includes(L.RIGHT_TORSO)),
      ).toBe(false);
    }
  },
  90000,
);
