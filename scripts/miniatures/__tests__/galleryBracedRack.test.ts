/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  HEEL_INSET,
  SectionCutMode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { bracedRackPlate } from '../gallery/bracedRack';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { distance, seatContact } from '../gallery/seats';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const head: ISectionCut = {
  group: G.Upper,
  section: S.HEAD,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [0, 8, 40], normal: [0, 1, 0] },
  bounds: { lo: [-4, -10, 33], hi: [4, 16, 42] },
  clipBounds: true,
};
const shape = {
  outline: [
    [-3, -1],
    [3, -1],
    [3, 1],
    [-3, 1],
  ] as const,
  wells: [-2.25, -0.75, 0.75, 2.25].map((x) => ({ x, z: 0, radius: 0.5 })),
};
const pair: IRemoval[] = [];
const reference: ISeatHardpoint[] = [];
for (const sign of [-1, 1]) {
  const location = sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO;
  const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const frame = { ...IDENTITY_FRAME, origin: [sign * 10, 5, 39] as const };
  pair.push({
    location,
    kind: 'shell',
    rear: false,
    center: [sign * 10, 4, 39],
    width: 6,
    height: 2,
    openings: 4,
    removedTriangles: 100,
    capTriangles: 0,
    face: { frame, width: 6, height: 2, ...shape },
  });
  reference.push({
    location,
    section,
    id: section,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: section,
      rest: { ...frame, origin: [sign * 10, 4 - HEEL_INSET, 39] },
    },
    podFace: { front: 1 + HEEL_INSET, width: 6, height: 2, profile: shape },
  });
}

it.each([-1, 1])(
  'requires independent contact and all four forward wells on side %i',
  (sign) => {
    const side: ISectionCut = {
      ...head,
      section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
      plane: { point: [sign * 10, 0, 0], normal: [sign, 0, 0] },
      bounds: { lo: [-30, -10, 25], hi: [30, 15, 50] },
    };
    const plate = bracedRackPlate(head, side, pair, reference, 7)!;
    expect(plate.plane.point[0]).toBe(sign * 7);
    expect(plate.bounds!.lo[2]).toBe(33);
    expect(bracedRackPlate(head, side, pair, reference, 4)).toBeUndefined();
    expect(
      bracedRackPlate(head, side, pair, reference.slice(1), 7),
    ).toBeUndefined();
    const [left, right] = pair;
    const face = left.face!;
    const [first, ...others] = shape.wells;
    const tilted = {
      ...face.frame,
      forward: [0, 0.8, 0.6] as const,
      up: [0, -0.6, 0.8] as const,
    };
    for (const changed of [
      { ...face, frame: tilted },
      { ...face, wells: [{ ...first, radius: 0.1 }, ...others] },
      { ...face, wells: [{ ...first, x: first.x + 0.2 }, ...others] },
      { ...face, wells: [others[0], ...others] },
      { ...face, wells: others },
    ])
      expect(
        bracedRackPlate(
          head,
          side,
          [{ ...left, face: changed }, right],
          reference,
          7,
        ),
      ).toBeUndefined();
  },
);

itWithModels(
  'fits both Bruin launchers without opening the left torso on a full arm loss',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['bruin-unknown']);
    const { record } = await prepareBody(job, recipes, directory, false);
    const { studio, board } = record.levels;
    expect(record.modelId).toBe('bruin-standard');
    for (const level of [studio, board]) {
      expect(level.registrationIssues).toEqual([]);
      expect(level.sectionIssues).toEqual([]);
      expect(level.customIssues).toEqual([]);
      expect(level.probeIssues).toEqual([]);
      expect(level.damage.omittedSections).toEqual([
        S.LEFT_TORSO,
        S.LEFT_SHOULDER,
        S.LEFT_UPPER_ARM,
        S.LEFT_FOREARM,
        S.LEFT_HAND,
      ]);
      expect(level.damage.lost).toContain('probe-Left Torso-front');
      expect(level.damage.surviving).toContain('probe-Right Torso-front');
      for (const id of ['lt-front', 'rt-front']) {
        const seat = level.table.hardpoints.find((s) => s.id === id)!;
        const root = level.removals.find(
          (r) => r.location === seat.location && !r.rear,
        )!;
        expect(seat.podFace?.profile?.wells).toHaveLength(4);
        const detailed = studio.removals.find(
          (r) => r.location === seat.location && !r.rear,
        )!;
        expect(seat.anchor.rest.forward).toEqual(detailed.face!.frame.forward);
        expect(distance(seatContact(seat), root.center)).toBeLessThan(
          root.height / 4,
        );
      }
    }
    const left = (part: typeof studio) =>
      part.table.sectionCuts!.filter((c) => c.section === S.LEFT_TORSO);
    expect(left(studio)).toHaveLength(1);
    const wall = left(board);
    expect(wall).toHaveLength(2);
    const head = board.table.sectionCuts!.find((c) => c.section === S.HEAD)!;
    // The initial plate stops at the neck while the crossed arm is fitted.
    const print = await galleryPrintFixture('bruin-unknown')();
    const roots = print.board.paired.filter(
      (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
    );
    const plate = bracedRackPlate(
      head,
      wall[0],
      roots,
      studio.table.hardpoints,
      -wall[1].plane.point[0],
    )!;
    expect(plate.bounds!.lo[2]).toBe(head.bounds!.lo[2]);
    expect(plate.bounds!.hi[1]).toBe(head.plane.point[1]);
    // The finished cut must remove the projecting lip above the belt.
    // The left pelvic bracket still extends below it to the left hip.
    const damaged = segmentBodySurfaces(
      print.board.strip.surfaces,
      board.damage.omittedSections,
      board.table.sectionCuts!,
    );
    const { positions, indices } = stripMesh(damaged.surfaces, G.Upper);
    const outer = Array.from(indices).filter(
      (i) => positions[3 * i] < wall[1].plane.point[0] - 1e-4,
    );
    expect(outer.length).toBeGreaterThan(0);
    expect(Math.max(...outer.map((i) => positions[3 * i + 2]))).toBeLessThan(
      30,
    );
    expect(wall[1].plane.point[0]).toBeLessThan(head.bounds!.lo[0]);
    expect(wall[1].plane.point[0]).toBeGreaterThan(wall[0].plane.point[0]);
    expect(record.details.filter((d) => d.issue)).toEqual([]);
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      custom: true,
      registration: true,
    });
    expect(record.approved).toBe(false);
  },
  60_000,
);
