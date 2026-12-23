/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  HEEL_INSET,
  type ISeatHardpoint,
  SeatRole,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { detailComparison } from '../gallery/registration';
import { seatContact } from '../gallery/seats';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const rest = {
  origin: [11, -6, 23],
  forward: [0.6, 0.8, 0],
  up: [0, 0, 1],
  scale: 1.5,
} as const;
const seat: ISeatHardpoint = {
  id: 'shoulder',
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'shoulder', rest },
  location: L.LEFT_TORSO,
  section: S.LEFT_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  customOnly: true,
  role: SeatRole.PRIMARY,
  collarFront: 1,
};
const sloped = { ...seat, launcherGrade: 0.75 };

it('limits the launcher slope to bare, custom gallery plugs facing forward on a side torso', () => {
  const errors = (hp: object, source = ChassisSource.GALLERY_CANDIDATE) =>
    hardpointTableErrors({
      version: 1,
      source,
      chassisId: 'bare-shoulder',
      configuration: C.BIPED,
      sections: [S.LEFT_TORSO, S.RIGHT_TORSO, S.CENTER_TORSO],
      joints: [],
      hardpoints: [hp],
    }).join(' ');
  expect(errors(sloped)).toBe('');
  expect(
    errors({
      ...sloped,
      launcherGrade: 1,
      location: L.RIGHT_TORSO,
      section: S.RIGHT_TORSO,
    }),
  ).toBe('');
  expect(errors(sloped, ChassisSource.PREPARED_BODY)).toContain(
    'launcherGrade',
  );
  for (const change of [
    ...[null, 0, -1, '0.5', NaN, Infinity, 1.01].map((launcherGrade) => ({
      launcherGrade,
    })),
    { role: SeatRole.ALTERNATE },
    { customOnly: false },
    { facing: HardpointFacing.REAR },
    { section: S.CENTER_TORSO, location: L.CENTER_TORSO },
    { allowed: ['machine-gun.s1'] },
    { weaponLayouts: [] },
    { barrelFit: { width: 1, height: 1, front: 2 } },
    { saddle: { center: [1, 0, 0], size: [1, 1, 1] } },
    { emptyCover: { width: 2, height: 2, depth: 1 } },
    { podFace: { width: 2, height: 2, front: 1 } },
  ])
    expect(errors({ ...sloped, ...change })).toContain('launcherGrade');
});

it('flags a changed launcher direction even when the base gun axes match', () => {
  for (const other of [seat, { ...seat, launcherGrade: 0.5 }]) {
    expect(detailComparison([sloped], [other])).toMatchObject([
      { id: seat.id, directionChanged: true, issue: 'seat-detail:shoulder' },
    ]);
  }
});

it.each(LEVELS)(
  'rotates only a single launcher around the contact in the scaled local frame at %s detail',
  (level) => {
    // A three-in-four setback gives a 3:4:5 normal. Compute the posed basis
    // and contact independently of the runtime's local-frame composition.
    const origin = seatContact(seat);
    const expected = {
      origin: [
        origin[0] - rest.scale * HEEL_INSET * 0.48,
        origin[1] - rest.scale * HEEL_INSET * 0.64,
        origin[2] - rest.scale * HEEL_INSET * 0.6,
      ],
      forward: [0.48, 0.64, 0.6],
      up: [-0.36, -0.48, 0.8],
      scale: rest.scale,
    } as const;
    for (const style of ['missile.lrm.s2.r10', 'missile.srm.s1.r2'] as const) {
      const launcher = seatHardware(sloped, [style], level, SIZING);
      const frame = launcher.slotFrames![0];
      expect(frame).toBeDefined();
      expect(frameErrors(frame)).toEqual([]);
      const contact = applyFrame(frame, [0, HEEL_INSET, 0]);
      for (const i of [0, 1, 2]) {
        expect(contact[i]).toBeCloseTo(origin[i], 10);
        expect(frame.origin[i]).toBeCloseTo(expected.origin[i], 10);
        expect(frame.forward[i]).toBeCloseTo(expected.forward[i], 10);
        expect(frame.up[i]).toBeCloseTo(expected.up[i], 10);
      }
      expect(frame.scale).toBe(expected.scale);
      // The frame used for the clearance rays must describe the exact mesh.
      const posed = { ...seat, anchor: { ...seat.anchor, rest: frame } };
      expect(surfaceDigest(launcher.weapons[0])).toBe(
        surfaceDigest(seatHardware(posed, [style], level, SIZING).weapons[0]),
      );
    }
    for (const styles of [[], ['machine-gun.s1'], ['laser.s2']] as const) {
      const digest = (s: ISeatHardpoint) => {
        const { supports, weapons } = seatHardware(s, styles, level, SIZING);
        return surfaceDigest([...supports, ...weapons.flat()]);
      };
      expect(digest(sloped)).toBe(digest(seat));
    }
    // Two full-size guns never share a point, sloped or not.
    for (const styles of [
      ['missile.lrm.s2.r10', 'machine-gun.s1'],
      ['missile.lrm.s2.r10', 'missile.lrm.s2.r10'],
    ] as const)
      for (const at of [sloped, seat])
        expect(() => seatHardware(at, styles, level, SIZING)).toThrow(
          'One gun per connection point: shoulder',
        );
  },
);
