/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileLayout } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import {
  applyFrame,
  invertFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  rimClearance,
  type IPodProfile,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { drumRecess } from '../gallery/drumRecess';
import { lipHeight } from '../gallery/launcherClearance';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const arion = galleryPrintFixture(
  'arion-unknown',
  C.QUADVEE,
  'arion-walker-configuration',
);
const hornet = galleryPrintFixture('hornet-hnt-151', C.BIPED, 'hornet-hnt-171');

it('declines unmatched, shaped, protected or unsupported sleeves and honors a bounded lift', () => {
  const face = {
    frame: IDENTITY_FRAME,
    width: 4,
    height: 4,
    outline: [
      [2, 0.3],
      [0.3, 2],
      [-0.3, 2],
      [-2, 0.3],
      [-2, -0.3],
      [-0.3, -2],
      [0.3, -2],
      [2, -0.3],
    ] as const,
    wells: [
      { x: -1, z: 0 },
      { x: 1, z: 0 },
      { x: 0, z: -1 },
      { x: 0, z: 1 },
    ].map((w) => ({ ...w, radius: 0.4 })),
  };
  const root: IRemoval = {
    face,
    location: L.LEFT_TORSO,
    openings: 4,
    reach: 0.8,
    center: [0, -0.8, 0],
    rear: false,
    kind: 'shell',
    removedTriangles: 40,
    capTriangles: 0,
    width: 4,
    height: 4,
    launcherLift: 0.05,
  };
  const pair = { studio: root, board: root };
  const fit = drumRecess(pair, () => -0.00002)!;
  expect(fit.studio.face).toBe(fit.board.face);
  expect(fit.board.face!.maxSleeveDepth).toBeCloseTo(0.1, 6);
  expect(fit.board.launcherLift).toBeCloseTo(0.15, 6);
  expect(drumRecess(pair, () => undefined)).toBeUndefined();
  expect(drumRecess(pair, () => -0.5)).toBeUndefined();
  expect(drumRecess(pair, () => 0.1)).toBeUndefined();
  expect(
    drumRecess(
      { studio: root, board: { ...root, face: { ...face } } },
      () => -0.00002,
    ),
  ).toBeUndefined();
  for (const change of [
    { launcherLift: 0.18 },
    { launcherLift: undefined },
    { face: { ...face, ramp: { grade: 0.12, bend: 0 } } },
    {
      face: { ...face, wells: face.wells.map((w) => ({ ...w, x: w.x + 0.3 })) },
    },
    { face: { ...face, shieldClearance: 0.05 } },
    { face: { ...face, maxSleeveDepth: 0.1 } },
  ]) {
    const changed = { ...root, ...change };
    expect(
      drumRecess({ studio: changed, board: changed }, () => -0.00002),
    ).toBeUndefined();
  }
});

it('reserves the outer shoulder on a circular five-well plate only for shielded replacements', () => {
  const outline = Array.from(
    { length: 16 },
    (_, i) =>
      [
        2 * Math.cos((i * Math.PI) / 8),
        2 * Math.sin((i * Math.PI) / 8),
      ] as const,
  );
  const wells = [
    { x: 0, z: 0 },
    ...[-0.7, 0.7].flatMap((x) => [-0.7, 0.7].map((z) => ({ x, z }))),
  ].map((w) => ({ ...w, radius: 0.3 }));
  const raw = { outline, wells };
  const root: IRemoval = {
    location: L.RIGHT_TORSO,
    reach: 0.2,
    openings: 5,
    kind: 'wells',
    rear: false,
    center: [0, -0.2, 0],
    width: 4,
    height: 4,
    removedTriangles: 20,
    capTriangles: 2,
    face: { ...raw, frame: IDENTITY_FRAME, width: 4, height: 4 },
  };
  const pair = { studio: root, board: root };
  const fitted = drumRecess(pair, (f) => (f.outline === outline ? 0 : -0.06))!;
  expect(fitted.studio.face!.shieldClearance).toBeCloseTo(0.05998, 6);
  expect(drumRecess(pair, () => 0)).toBeUndefined();
  expect(drumRecess(pair, () => -0.2)).toBeUndefined();
  const layout = (profile: IPodProfile) =>
    profileLayout(profile, 'missile.lrm.s3.r20', BodyRegion.Torso).cells;
  expect(
    layout(fitted.studio.face!)[0].radius / layout(raw)[0].radius,
  ).toBeCloseTo(0.6576, 3);
  const other = {
    ...raw,
    outline: [
      [-2, -2],
      [2, -2],
      [2, 2],
      [-2, 2],
    ] as const,
  };
  expect(layout({ ...other, shieldClearance: 0.06 })).toEqual(layout(other));
});

itWithModels(
  'keeps all four printed mouths in each Arion drum and leaves space for recessed sleeves ahead of both retaining flanges',
  async () => {
    const print = await arion();
    for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
      const raw = print.studio.strip.removals.find(
        (r) => r.location === side && r.face,
      )!.face!;
      for (const { strip, paired } of [print.studio, print.board]) {
        const root = paired.find((r) => r.location === side && r.face)!;
        const previous = strip.removals.find(
          (r) => r.location === side && r.face,
        )!;
        const face = root.face!;
        const [x, y, z] = applyFrame(invertFrame(raw.frame), face.frame.origin);
        expect(face.maxSleeveDepth).toBeCloseTo(0.163, 2);
        expect(Math.hypot(x, z)).toBeLessThan(1e-8);
        expect(y).toBeCloseTo(root.launcherLift!, 8);
        expect(y).toBeLessThan(
          Math.min(...raw.wells!.map((w) => w.radius)) / 2,
        );
        expect(root.center).toEqual(previous.center);
        expect(root.reach).toEqual(previous.reach);
        expect(face).toEqual({
          ...raw,
          frame: { ...raw.frame, origin: face.frame.origin },
          maxSleeveDepth: face.maxSleeveDepth,
        });
        // Check the entire backing polygon on both meshes, not just bore centers.
        const peak = lipHeight(face, strip.surfaces, -root.reach!)!.peak;
        expect(peak + face.maxSleeveDepth!).toBeLessThan(-1e-5);
      }
    }
  },
  60000,
);

itWithModels(
  'keeps the Hornet stock five and backing while bringing the LRM 20 corners inside the free part of the round socket',
  async () => {
    const print = await hornet();
    const raw = print.studio.strip.removals.find(
      (r) => r.location === L.RIGHT_TORSO && r.face,
    )!.face!;
    for (const { paired } of [print.studio, print.board]) {
      const root = paired.find((r) => r.location === L.RIGHT_TORSO && r.face)!;
      const face = root.face!;
      expect(face.shieldClearance).toBeCloseTo(0.06158, 4);
      expect(face).toEqual({ ...raw, shieldClearance: face.shieldClearance });
      expect(
        profileLayout(face, 'missile.lrm.s1.r5', BodyRegion.Torso).cells,
      ).toEqual(
        profileLayout(raw, 'missile.lrm.s1.r5', BodyRegion.Torso).cells,
      );
      const before = profileLayout(raw, 'missile.lrm.s3.r20', BodyRegion.Torso);
      const after = profileLayout(face, 'missile.lrm.s3.r20', BodyRegion.Torso);
      expect(after.plate).toBe(face);
      expect(after.cells).toHaveLength(20);
      expect(after.cells[0].radius / before.cells[0].radius).toBeCloseTo(
        0.76869,
        4,
      );
      for (const { x, z, radius } of after.cells) {
        expect(rimClearance(face.outline, x, z) - radius).toBeGreaterThan(0.4);
      }
    }
  },
  60000,
);
