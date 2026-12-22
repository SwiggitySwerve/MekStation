/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedBarrel } from '../gallery/barrels';
import { registerHandCollars } from '../gallery/cutsHandCollars';
import { flankPatch } from '../gallery/flankPatch';
import { pairedForearmLaser } from '../gallery/forearmLaser';
import { readGalleryJobs } from '../gallery/inputs';
import { moveShells } from '../gallery/moveShells';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint, type IGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('requires exactly one complete matching rim among the waist details', () => {
  function face(group: G, xyz: number[], indices: number[]): IMiniatureSurface {
    return {
      group,
      material: M.Armor,
      positions: Float32Array.from(xyz),
      normals: new Float32Array(xyz.length),
      indices: Uint32Array.from(indices),
    };
  }
  const pelvis = face(
    G.Lower,
    [-5, -3, 0, 5, -3, 0, 0, 3, 0, 0, -3, 4],
    [0, 1, 2, 0, 3, 1],
  );
  const fold = (x: number, upper: boolean) =>
    face(
      upper ? G.Upper : G.Lower,
      [
        x - 0.25,
        -1,
        4,
        x + 0.25,
        -1,
        4,
        x,
        0,
        4,
        upper ? -x : x,
        0,
        upper ? 5 : 3,
      ],
      upper ? [1, 0, 3, 2, 1, 3, 0, 2, 3] : [0, 1, 3, 1, 2, 3, 2, 0, 3],
    );
  const lower = [pelvis, fold(-3, false), fold(3, false)];
  const left = fold(-3, true),
    right = fold(3, true);
  expect(flankPatch([...lower, left])?.shells).toEqual([1]);
  expect(flankPatch([...lower, right])?.shells).toEqual([2]);
  expect(flankPatch([...lower, left, right])).toBeUndefined();
  expect(
    flankPatch([...lower, { ...left, indices: left.indices.slice(3) }]),
  ).toBeUndefined();
});

describeWithModels('inward forearm sleeve on the ASN-21 carrier', () => {
  const ids = ['assassin-asn-21', 'assassin-asn-23'];
  let print: IGalleryPrint;
  let result: Awaited<ReturnType<typeof prepareBody>>['record'];

  beforeAll(async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], ids);
    expect(job.body.models.map((m) => m.id)).toEqual([ids[0]]);
    const rosters = new Map(
      await Promise.all(
        ids.map(
          async (id) => [id, await readGalleryRoster(id, C.BIPED)] as const,
        ),
      ),
    );
    print = selectGalleryPrint(job, recipes, rosters, directory);
    result = (await prepareBody(job, recipes, directory, false)).record;
  }, 90000);

  it('removes just the measured arm sleeve and reports both unmatched torso racks', () => {
    expect(print.score.paired).toBe(1);
    const [high, low] = [print.studio.strip, print.board.strip];
    const bore = pairedBarrel(low.removals[0], high.removals[0]);
    expect(bore?.frame.forward[0]).toBeCloseTo(-0.293, 2);
    expect(bore?.frame.forward[2]).toBeCloseTo(-0.013, 2);
    expect(bore?.reach).toBeCloseTo(10.11, 1);
    for (const strip of [high, low]) {
      expect(strip.removals).toHaveLength(1);
      const root = strip.removals[0];
      expect(root.location).toBe(L.RIGHT_ARM);
      expect(root.capTriangles).toBeGreaterThan(0);
      expect(strip.warnings).toEqual(
        expect.arrayContaining([
          'strip-launcher:Left Torso:front:0/1',
          'strip-launcher:Right Torso:front:0/1',
        ]),
      );
      const [x, y, z] = root.center;
      const bare = stripMesh(strip.surfaces, G.Upper);
      expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
      expect(applyFrame(root.axis!.frame, [0, -root.axis!.reach, 0])).toEqual(
        root.center,
      );
    }
    expect(result.checks.removals).toBe(false);
    expect(result.review).toEqual(['strip-paired:1/3']);
  });

  it('keeps the hanging left plug on the same forearm and in contact on both meshes', () => {
    expect(result.checks.registration).toBe(true);
    expect(result.checks.sections).toBe(true);
    expect(result.checks.custom).toBe(true);
    expect(result.variants.map((v) => [v.stockId, v.clear])).toEqual(
      ids.map((id) => [id, true]),
    );
    for (const level of ['studio', 'board'] as const) {
      const seat = result.levels[level].table.hardpoints.find(
        (s) => s.location === L.LEFT_ARM,
      )!;
      expect(seat.section).toBe(S.LEFT_FOREARM);
      const [x, y, z] = seatContact(seat);
      const mesh = stripMesh(print[level].strip.surfaces, G.Upper);
      expect(frontFace(mesh, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
    }
  });

  it('removes the loose waist fold with the left torso alone', () => {
    const { table, repairs } = result.levels.board;
    expect(repairs).toEqual([
      { section: S.LEFT_TORSO, shells: [2], triangles: 28 },
    ]);
    const transfer = moveShells(
      print.board.strip.surfaces,
      G.Lower,
      [2],
      'flank-patch',
    )!;
    const remaining = (section: S) =>
      segmentBodySurfaces(
        transfer.moved,
        sectionSubtree(section, C.BIPED),
        table.sectionCuts!,
      ).surfaces;
    expect(remaining(S.LEFT_TORSO)).toHaveLength(0);
    expect(remaining(S.LEFT_UPPER_ARM)).toEqual(transfer.moved);
    expect(remaining(S.RIGHT_TORSO)).toEqual(transfer.moved);
  });

  it('keeps the old elbow if the studio contact has no backing on the board', () => {
    const { table } = result.levels.board;
    const cuts = table.sectionCuts!.map((c) =>
      c.section === S.LEFT_FOREARM
        ? {
            ...c,
            plane: { ...c.plane, point: [c.plane.point[0], 0, 29.19] as const },
          }
        : c,
    );
    const seats = result.levels.studio.table.hardpoints;
    const place = (offset: number) =>
      registerHandCollars(
        print.board.strip.surfaces,
        cuts,
        print.board.paired,
        C.BIPED,
        seats.map((s) =>
          s.location === L.LEFT_ARM
            ? {
                ...s,
                anchor: {
                  ...s.anchor,
                  rest: {
                    ...s.anchor.rest,
                    origin: s.anchor.rest.origin.map((n, i) =>
                      i === 1 ? n + offset : n,
                    ) as [number, number, number],
                  },
                },
              }
            : s,
        ),
      );
    expect(place(0)).not.toBe(cuts);
    expect(place(2)).toBe(cuts);
  });

  it('rejects a mismatched carrier pair and an incompatible stock arm', () => {
    const raw = (level: 'studio' | 'board') => ({
      surfaces: print[level].original,
      removals: [],
      warnings: ['strip-unresolved:Right Arm:front:0/1'],
    });
    const low = raw('board');
    const { status } = print.stock[0];
    const shifted = low.surfaces.map((s) => ({
      ...s,
      positions: s.positions.map((n, i) => (i % 3 === 0 ? n + 1 : n)),
    }));
    expect(
      pairedForearmLaser(
        raw('studio'),
        { ...low, surfaces: shifted },
        print.geometry,
        status,
      ),
    ).toBeUndefined();
    expect(
      pairedForearmLaser(
        raw('studio'),
        low,
        print.geometry,
        print.stock[1].status,
      ),
    ).toBeUndefined();
  });
});
