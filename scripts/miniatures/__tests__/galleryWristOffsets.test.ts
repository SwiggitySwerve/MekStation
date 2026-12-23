/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  type ISeatHardpoint,
  SeatRole,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

const rest = {
  origin: [14.25, -6, 11],
  forward: [0.6, 0.8, 0],
  up: [-0.8, 0.6, 0],
  scale: 1.6,
} as const;
const fit = { width: 2, height: 2.5, front: 7.75 };
const seat: ISeatHardpoint = {
  id: 'wrist',
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'wrist', rest },
  location: L.RIGHT_ARM,
  section: S.RIGHT_FOREARM,
  facing: HardpointFacing.FRONT,
  group: G.Upper,
  customOnly: true,
  role: SeatRole.PRIMARY,
  barrelFit: fit,
};
const frame = { ...IDENTITY_FRAME, origin: [0, 0, -1] } as const;
const laser = { style: 'laser.s2', frame } as const;
const rack = { style: 'missile.lrm.s3.r20', frame } as const;
const weaponLayouts = [{ slots: [laser] }, { slots: [rack] }];
const adjusted = { ...seat, weaponLayouts };

it('limits a gallery wrist offset to one module inside its measured radius', () => {
  const errors = (hp: object, source = ChassisSource.GALLERY_CANDIDATE) =>
    hardpointTableErrors({
      version: 1,
      source,
      chassisId: 'wrist',
      configuration: C.BIPED,
      sections: [S.RIGHT_FOREARM, S.RIGHT_HAND, S.RIGHT_UPPER_ARM],
      joints: [],
      hardpoints: [hp],
    }).join(' ');
  expect(errors(adjusted)).toBe('');
  expect(errors(adjusted, ChassisSource.PREPARED_BODY)).toContain(
    'weaponLayouts',
  );
  for (const override of [
    { barrelFit: undefined },
    { barrelFit: { ...fit, estimated: true } },
    { customOnly: false },
    { role: SeatRole.ALTERNATE },
    { facing: HardpointFacing.REAR },
    { section: S.RIGHT_UPPER_ARM },
    { section: S.RIGHT_HAND },
    { allowed: ['laser.s2'] },
    { weaponLayouts: [{ slots: [laser, rack] }] },
    {
      weaponLayouts: [
        {
          slots: [laser],
          support: {
            center: [0, 0, 0],
            size: [1, 1, 1],
            material: 'frame',
            edge: 0.1,
            round: 0.1,
          },
        },
      ],
    },
    {
      weaponLayouts: [
        {
          slots: [
            { ...rack, plate: { width: 3, height: 3, front: 2, columns: 4 } },
          ],
        },
      ],
    },
    { weaponLayouts: [{ slots: [laser] }, { slots: [laser] }] },
    ...[
      { origin: [0, 0, 0] },
      { origin: [0, 0, -1.01] },
      { origin: [1, 0, 0] },
      { origin: [0, 0.1, -0.5] },
      { origin: [0, 0, 1] },
      { origin: [0, 0, NaN] },
      { up: [1, 0, 0] },
      { scale: 0.8 },
    ].map((change) => ({
      weaponLayouts: [
        { slots: [{ ...laser, frame: { ...frame, ...change } }] },
      ],
    })),
  ])
    expect(errors({ ...adjusted, ...override })).toContain('weaponLayouts');
});
it.each(LEVELS)(
  'keeps the measured barrel size, native launcher size and local axis for wrist shifts at %s detail',
  (level) => {
    const moved = composeFrames(rest, frame);
    const expected = { ...seat, anchor: { ...seat.anchor, rest: moved } };
    for (const { style } of [laser, rack]) {
      const hardware = seatHardware(adjusted, [style], level, SIZING);
      expect(hardware.slotFrames).toEqual([moved]);
      expect(surfaceDigest(hardware.weapons[0])).toBe(
        surfaceDigest(
          seatHardware(expected, [style], level, SIZING).weapons[0],
        ),
      );
      expect(surfaceDigest(hardware.weapons[0])).not.toBe(
        surfaceDigest(seatHardware(seat, [style], level, SIZING).weapons[0]),
      );
    }
    for (const styles of [[], ['flamer.s1']] as const) {
      const digest = (s: ISeatHardpoint) => {
        const g = seatHardware(s, styles, level, SIZING);
        return surfaceDigest([...g.supports, ...g.weapons.flat()]);
      };
      expect(digest(adjusted)).toBe(digest(seat));
    }
    // A laser and a large rack have no two-slot bracket, shifted or not.
    for (const s of [seat, adjusted])
      expect(() =>
        seatHardware(s, [laser.style, rack.style], level, SIZING),
      ).toThrow('One gun per connection point: wrist');
  },
);
