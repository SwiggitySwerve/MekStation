/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Ray, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  type FrameVec3,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { measureLevel } from '../gallery/measure';
import { detailComparison } from '../gallery/registration';
import { seatContact } from '../gallery/seats';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 20;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const shoulder: ISeatHardpoint = {
  id: 'lt-front',
  location: L.LEFT_TORSO,
  section: S.LEFT_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  customOnly: true,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'lt-front',
    rest: {
      origin: [-4, 6, 32],
      scale: 0.8,
      forward: [0, 1, 0],
      up: [0, 0, 1],
    },
  },
};

function dip(degrees: number) {
  const rise = -Math.sin((degrees * Math.PI) / 180);
  const run = Math.cos((degrees * Math.PI) / 180);
  return {
    origin: [0, HEEL_INSET * (1 - run), -HEEL_INSET * rise],
    forward: [0, run, rise],
    up: [0, -rise, run],
    scale: 1,
  } as const;
}

it('restricts a raised-arm correction to a single full-size launcher pivoting at the shoulder', () => {
  const frame = dip(3);
  const slot = { style: 'missile.lrm.s3.r20', frame };
  const errors = (
    slots: unknown[],
    extra = {},
    hp = {},
    source = ChassisSource.GALLERY_CANDIDATE,
  ) =>
    hardpointTableErrors({
      version: 1,
      source,
      chassisId: 'arm-clearance',
      configuration: C.BIPED,
      sections: [S.CENTER_TORSO, S.LEFT_TORSO],
      joints: [],
      hardpoints: [
        { ...shoulder, ...hp, weaponLayouts: [{ slots, ...extra }] },
      ],
    });
  expect(errors([slot])).toEqual([]);
  for (const change of [
    { style: 'laser.s1' },
    { style: 'missile.invalid' },
    { frame: dip(-1) },
    { frame: dip(0) },
    { frame: dip(3.01) },
    { frame: { ...frame, scale: 0.9 } },
    { frame: { ...frame, origin: [0, 0, 0] } },
    { frame: { ...frame, up: [1, 0, 0] } },
    { plate: { width: 1, height: 1, columns: 1, front: 1 } },
  ])
    expect(errors([{ ...slot, ...change }])).not.toEqual([]);
  expect(errors([slot, slot])).not.toEqual([]);
  expect(errors([slot], { support: {} })).not.toEqual([]);
  for (const hp of [
    { launcherGrade: 0.4 },
    { facing: HardpointFacing.REAR },
    { section: S.CENTER_TORSO, location: L.CENTER_TORSO },
    { customOnly: false },
    { allowed: ['missile.lrm.s3.r20'] },
    { podFace: { width: 2, height: 2, front: 1 } },
  ])
    expect(errors([slot], {}, hp)).not.toEqual([]);
  expect(
    errors([slot], {}, { customOnly: false }, ChassisSource.PREPARED_BODY),
  ).not.toEqual([]);
});

it('requires the same launcher correction on both meshes, including matching style membership', () => {
  const placed = (
    frame: IFrame,
    style: 'missile.lrm.s3.r20' | 'missile.mrm.s3.r30',
  ) => ({
    ...shoulder,
    weaponLayouts: [{ slots: [{ frame, style }] }],
  });
  const studio = placed(dip(1), 'missile.lrm.s3.r20');
  expect(
    detailComparison([studio], [placed(dip(1), 'missile.lrm.s3.r20')])[0].issue,
  ).toBeUndefined();
  for (const other of [
    shoulder,
    placed(dip(2), 'missile.lrm.s3.r20'),
    placed(dip(1), 'missile.mrm.s3.r30'),
  ])
    expect(detailComparison([studio], [other])[0].directionChanged).toBe(true);
});

itWithModels(
  'clears both raised-arm obstructions on the real Cossack while retaining both stock fits',
  async () => {
    const id = 'cossack-c-sk1',
      model = 'cossack-standing';
    const { job } = exactGalleryPrint(id, model);
    const print = await galleryPrintFixture(id, C.BIPED, model)();
    const input = {
      body: job.body,
      asset: print.asset,
      geometry: print.geometry,
      stockId: print.stockId,
      loadouts: print.stock.map(({ roster }) => roster.loadout),
      views: false,
    };
    let prior: readonly ISeatHardpoint[] | undefined;
    const blocked: string[] = [];
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, surfaces, stockIssues } = await measureLevel(
        input,
        level,
        print[level],
        prior,
      );
      expect(stockIssues.flat()).toEqual([]);
      expect(record).toMatchObject({
        issues: [],
        registrationIssues: [],
        sectionIssues: [],
        customIssues: [],
        probeIssues: [],
      });
      const seats = record.table.hardpoints;
      if (prior)
        expect(detailComparison(prior, seats).filter((r) => r.issue)).toEqual(
          [],
        );
      prior = seats;
      const seat = seats.find((s) => s.id === 'lt-front')!;
      const anchor = seat.anchor.rest;
      expect(anchor.scale).toBeCloseTo(0.79488, 6);
      expect(anchor.forward).toEqual([0, 1, 0]);
      const pitches = Object.fromEntries(
        (seat.weaponLayouts ?? []).map(({ slots: [slot] }) => [
          slot.style,
          Math.round((Math.asin(slot.frame.forward[2]) * 180) / Math.PI),
        ]),
      );
      expect(pitches).toEqual({
        'missile.lrm.s3.r20': -1,
        'missile.mml.s2.r9': -1,
        'missile.mrm.s3.r20': -2,
        'missile.mrm.s3.r30': -2,
        'missile.atm.s2.r9': -1,
        'missile.atm.s2.r12': -2,
        'missile.extended.s3.r20': -1,
        'streak.lrm.s3.r20': -1,
      });
      const flat = { ...seat, weaponLayouts: undefined };
      for (const style of [
        'laser.s1',
        'rocket.s2.r10',
        'missile.lrm.s2.r10',
        'ppc.s2',
      ] as const) {
        const mesh = seatHardware(seat, [style], level, SIZING);
        expect(mesh.slotFrames).toBeUndefined();
        expect(surfaceDigest(mesh.weapons[0])).toBe(
          surfaceDigest(seatHardware(flat, [style], level, SIZING).weapons[0]),
        );
      }
      // Interior points on the top-center LRM-20 rim and the upper-left
      // MRM-30 mouth. Both are missed by the generic five-ray muzzle check.
      const reachesArm = (frame: IFrame, local: FrameVec3) => {
        const ray = new Ray(
          new Vector3(...applyFrame(frame, local)),
          new Vector3(...frame.forward),
        );
        const [a, b, c, hit] = [
          new Vector3(),
          new Vector3(),
          new Vector3(),
          new Vector3(),
        ];
        for (const { positions, indices } of surfaces)
          for (let i = 0; i < indices.length; i += 3)
            if (
              ray.intersectTriangle(
                a.fromArray(positions, 3 * indices[i]),
                b.fromArray(positions, 3 * indices[i + 1]),
                c.fromArray(positions, 3 * indices[i + 2]),
                false,
                hit,
              )
            )
              return true;
        return false;
      };
      for (const [style, witness] of [
        ['missile.lrm.s3.r20', [-0.101, 7.81, 1.335]],
        ['missile.mrm.s3.r30', [-1.796, 5.1, 1.588]],
      ] as const) {
        expect(reachesArm(anchor, witness)).toBe(true);
        const hardware = seatHardware(seat, [style], level, SIZING);
        const frame = hardware.slotFrames?.[0] ?? anchor;
        if (reachesArm(frame, witness)) blocked.push(level + '/' + style);
        expect(frame.scale).toBe(anchor.scale);
        const at = applyFrame(frame, [0, HEEL_INSET, 0]);
        seatContact(seat).forEach((v, i) => expect(at[i]).toBeCloseTo(v, 10));
        expect(crosses(meshTree(hardware.weapons[0]), meshTree(surfaces))).toBe(
          true,
        );
      }
    }
    expect(blocked).toEqual([]);
  },
  120000,
);
