/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { fitPodFaces } from '../gallery/pods';
import { prepareBody } from '../gallery/prepare';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: SECTION_TREE.map((n) => n.id),
  waist: 50,
  cockpit: [0, 4, 80, 4, 2],
  rigid: false,
};
const cut: ISectionCut = {
  section: S.LEFT_TORSO,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [-4, 0, 0], normal: [-1, 0, 0] },
};
const seat: ISeatHardpoint = {
  id: 'lt-front',
  location: L.LEFT_TORSO,
  section: S.LEFT_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'lt-front',
    rest: { ...IDENTITY_FRAME, origin: [-10, 5 - HEEL_INSET, 40] },
  },
};
const rack: IRemoval = {
  kind: 'shell',
  rear: false,
  location: seat.location,
  center: [-10, 5, 40],
  width: 4,
  height: 10,
  reach: 1,
  openings: 10,
  removedTriangles: 200,
  capTriangles: 0,
  face: {
    frame: { ...IDENTITY_FRAME, origin: [-10, 6, 40] },
    width: 4,
    height: 10,
    outline: [
      [-2, -5],
      [2, -5],
      [2, 5],
      [-2, 5],
    ],
    wells: [-1, 1].flatMap((x) =>
      [-4, -2, 0, 2, 4].map((z) => ({ x, z, radius: 0.6 })),
    ),
  },
};

// A flat lower socket and a shoulder receding above the center of the lip.
function panel(
  z0: number,
  z1: number,
  grade = 0,
  offset = 0,
  width = 8,
  group = G.Upper,
) {
  const mesh = new BoxGeometry(width, 6, z1 - z0).translate(
    -10,
    2 - offset,
    (z0 + z1) / 2,
  );
  const pos = mesh.getAttribute('position');
  for (let i = 0; i < pos.count; i++)
    pos.setY(i, pos.getY(i) - grade * (pos.getZ(i) - 41));
  mesh.computeVertexNormals();
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(pos.array),
    normals: Float32Array.from(mesh.getAttribute('normal').array),
    indices: Uint32Array.from(mesh.getIndex()!.array),
  };
}
const flat = panel(28, 41),
  lower = panel(0, 25, 0, 0, 8, G.Lower);
const slope = panel(41, 48, 0.8);
function fit(upper: (typeof slope)[], root = rack, cuts = [cut]) {
  return fitPodFaces(
    [flat, lower, ...upper],
    geometry,
    cuts,
    [root],
    [seat],
  )[0];
}

it('follows the continuous setback to the upper edge without moving the firing plane', () => {
  const fitted = fit([slope]);
  expect(fitted.podFace?.profile?.wells).toHaveLength(10);
  expect(fitted.podFace?.front).toBeCloseTo(1 + HEEL_INSET);
  expect(fitted.emptyCover?.depth).toBeCloseTo(1 + 4 * 0.8 + HEEL_INSET, 2);
  expect(fitted.anchor.rest).toEqual(seat.anchor.rest);
});

it('rejects missing armor, a central stalk, a detached step or an adjacent arm behind the same lip', () => {
  const arm: ISectionCut = {
    ...cut,
    section: S.LEFT_UPPER_ARM,
    plane: { point: [0, 0, 43], normal: [0, 0, 1] },
  };
  for (const upper of [
    [],
    [panel(41, 48, 0.8, 0, 1)],
    [panel(41, 48, 0.8, 0.5)],
    [panel(41, 43, 0.8), panel(43.5, 48, 0.8)],
    [panel(41, 48, 0, 3)],
  ])
    expect(fit(upper)).toBe(seat);
  expect(fit([slope], rack, [cut, arm])).toBe(seat);
  expect(fit([slope], { ...rack, kind: 'trim' })).toBe(seat);
});

itWithModels(
  'keeps the ten original bore centers and shallow vertical lip on both Reconquista meshes',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['reconquista-unknown']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    const original = record.levels.studio.removals.find(
      (r) => r.location === seat.location,
    )!.face!;
    expect(original.wells).toHaveLength(10);
    const reports = record.alignment.filter((x) => x.seat === seat.id);
    expect(reports).toHaveLength(2);
    for (const detail of ['studio', 'board'] as const) {
      const report = reports.find((r) => r.level === detail)!;
      expect(report.source).toBe('Measured launcher');
      expect(report.issue).toBeUndefined();
      expect(report.width).toBeCloseTo(original.width, 3);
      expect(report.height).toBeCloseTo(original.height, 3);
      expect(report.depth).toBeCloseTo(0.7531, 3);
      expect(report.yaw).toBeCloseTo(0, 4);
      expect(report.pitch).toBeCloseTo(0, 4);
      expect(report.roll).toBeCloseTo(0, 3);
      const level = record.levels[detail];
      expect(level.registrationIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      expect(level.probeIssues).toEqual([]);
      expect(level.damage.lost).toContain('probe-Left Torso-front');
      expect(level.damage.surviving).toContain('probe-Right Arm-front');
      const fitted = level.table.hardpoints.find((s) => s.id === seat.id)!;
      const pod = fitted.podFace!;
      expect(pod.profile?.wells).toHaveLength(10);
      for (const [i, well] of pod.profile!.wells!.entries()) {
        const expected = original.wells![i];
        const world = applyFrame(fitted.anchor.rest, [
          well.x,
          pod.front,
          well.z,
        ]);
        const target = applyFrame(original.frame, [expected.x, 0, expected.z]);
        world.forEach((v, j) => expect(v).toBeCloseTo(target[j], 6));
      }
    }
  },
  90000,
);
