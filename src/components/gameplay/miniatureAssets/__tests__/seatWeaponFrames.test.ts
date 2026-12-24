/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { IDENTITY_FRAME, composeFrames } from '../../miniatureHierarchy/frames';
import { validateSeatGeometry } from '../../miniatureHierarchy/hardpointGeometry';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS, transformByFrame } from '../weaponGeometry';

const SIZING = { tonnage: 65 };

const rest = {
  origin: [16, 2, 30],
  forward: [0.6, 0.8, 0],
  up: [0, 0, 1],
  scale: 1.6,
} as const;
const turned = {
  ...IDENTITY_FRAME,
  up: [1, 0, 0],
  origin: [0.46, 0.25, 0],
} as const;
const base: ISeatHardpoint = {
  id: 'forearm',
  group: G.Upper,
  location: L.RIGHT_ARM,
  section: SectionId.RIGHT_FOREARM,
  facing: HardpointFacing.FRONT,
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'forearm', rest },
  saddle: { center: [-1.8, 0.5, 0], size: [2, 2, 1] },
};
const laser = { style: 'laser.s3', frame: turned } as const;
const calibrated = { ...base, weaponLayouts: [{ slots: [laser] }] } as const;

describe.each(LEVELS)('weapon-specific carrier frames on %s', (level) => {
  it.each([
    [-3, -5, 0],
    [3, 0, 5],
    [-1, -3, 1],
    [1, -1, 3],
    [0, -2, 2],
  ])(
    'backs the full saddle at x=%i and reaches the bore axis',
    (x, left, right) => {
      const { supports } = seatHardware(
        {
          ...base,
          anchor: { ...base.anchor, rest: IDENTITY_FRAME },
          saddle: { center: [x, -0.25, 0], size: [4, 1, 2] },
        },
        ['laser.s3'],
        level,
        SIZING,
      );
      const { lo, hi } = groupBounds(supports, G.Upper);
      expect(lo[0]).toBeCloseTo(left, 5);
      expect(hi[0]).toBeCloseTo(right, 5);
    },
  );

  /** @spec docs/miniature-weapon-mounts.md */
  it('backs both sides of an offset bore and preserves the size of its gun', () => {
    const seat = {
      ...base,
      anchor: { ...base.anchor, rest: { ...IDENTITY_FRAME, scale: 2 } },
      saddle: { centerBore: true, center: [-0.5, 0, 0.25], size: [2, 1, 2] },
    } as const;
    const plate = seatHardware(seat, ['laser.s3'], level, SIZING);
    const plain = seatHardware(
      { ...seat, saddle: undefined },
      ['laser.s3'],
      level,
      SIZING,
    );
    const support = groupBounds(plate.supports, G.Upper);
    expect(support.lo).toEqual([-3, -1, -1.5]);
    expect(support.hi).toEqual([1, 1, 2.5]);
    const shifted = groupBounds(plate.weapons[0], G.Upper);
    const before = groupBounds(plain.weapons[0], G.Upper);
    for (const edge of ['lo', 'hi'] as const) {
      expect(shifted[edge][0]).toBeCloseTo(before[edge][0] - 1, 5);
      expect(shifted[edge][1]).toBeCloseTo(before[edge][1], 5);
      expect(shifted[edge][2]).toBeCloseTo(before[edge][2] + 0.5, 5);
    }
    for (const center of [
      [2, 0, 0],
      [0, 1, 0],
      [0, 0, -2],
    ]) {
      const errors: string[] = [];
      validateSeatGeometry(
        { ...seat, saddle: { ...seat.saddle, center } },
        'offset',
        errors,
      );
      expect(errors.join()).toContain('saddle');
    }
  });
  it('composes the chosen local rotation and offset with the primary pose without turning the support', () => {
    const canonical = seatHardware(
      { ...base, anchor: { ...base.anchor, rest: IDENTITY_FRAME } },
      ['laser.s3'],
      level,
      SIZING,
    );
    const assembled = seatHardware(calibrated, ['laser.s3'], level, SIZING);
    const ordinary = seatHardware(base, ['laser.s3'], level, SIZING);
    expect(surfaceDigest(assembled.supports)).toEqual(
      surfaceDigest(ordinary.supports),
    );
    // The pose places the gun; a table-size gun takes no seat scale.
    expect(surfaceDigest(assembled.weapons[0])).toBe(
      surfaceDigest(
        transformByFrame(canonical.weapons[0], {
          ...composeFrames(rest, turned),
          scale: 1,
        }),
      ),
    );
    expect(surfaceDigest(assembled.weapons[0])).not.toEqual(
      surfaceDigest(ordinary.weapons[0]),
    );
  });
  it('does not rotate a different style or an empty saddle, and shares no bracket', () => {
    expect(() =>
      seatHardware(calibrated, ['laser.s3', 'laser.s3'], level, SIZING),
    ).toThrow(/One gun per connection point/);
    for (const styles of [['ppc.s2'], []] as const) {
      const digest = (s: ISeatHardpoint) => {
        const hw = seatHardware(s, styles, level, SIZING);
        return surfaceDigest([...hw.supports, ...hw.weapons.flat()]);
      };
      expect(digest(calibrated)).toEqual(digest(base));
    }
  });
  it('rejects unknown modules, invalid frames, and poses that turn the bore away from its seat', () => {
    const errors = (weaponLayouts: unknown) => {
      const out: string[] = [];
      validateSeatGeometry({ ...base, weaponLayouts }, 'turned', out);
      return out.join(' ');
    };
    expect(errors(calibrated.weaponLayouts)).toBe('');
    const single = (frame: unknown) => [{ slots: [{ ...laser, frame }] }];
    for (const bad of [
      null,
      [],
      {},
      [null],
      [{ slots: [] }],
      [{ slots: [{ style: 'unknown', frame: turned }] }],
      single({ ...turned, scale: -1 }),
      single({ ...turned, forward: [0, -1, 0] }),
      single({ ...turned, up: [1, 1, 0] }),
    ]) {
      expect(errors(bad)).toContain('weaponLayouts');
    }
    const other = { style: 'laser.s1', frame: IDENTITY_FRAME };
    expect(
      errors([{ slots: [laser, other] }, { slots: [other, laser] }]),
    ).toContain('duplicate weapon combination');
    expect(errors([{ slots: [laser], support: {} }])).toContain(
      'invalid carrier support',
    );
    const plate = { width: 1.55, height: 1.9, front: 0.42, columns: 2 };
    const rack = { ...other, style: 'streak.srm.s1.r4', plate };
    expect(errors([{ slots: [laser, rack] }])).toBe('');
    expect(errors([{ slots: [{ ...laser, plate }] }])).toContain(
      'invalid launcher plate',
    );
    for (const change of [
      { width: 0.1 },
      { height: NaN },
      { columns: 1.5 },
      { columns: 5 },
      { front: Infinity },
    ]) {
      expect(
        errors([{ slots: [{ ...rack, plate: { ...plate, ...change } }] }]),
      ).toContain('invalid launcher plate');
    }
  });
});

// The bearing block draws its corners as arcs of this radius. Without one
// the outline repeats points and building the seat throws.
it.each([0, -0.1, NaN])(
  'rejects a carrier support with a corner rounding of %s',
  (round) => {
    const errors = (rounding: number) => {
      const support = {
        center: [0, 0, 0],
        size: [1, 1, 1],
        material: M.Frame,
        edge: 0.05,
        round: rounding,
      };
      const out: string[] = [];
      validateSeatGeometry(
        { ...base, weaponLayouts: [{ slots: [laser], support }] },
        'turned',
        out,
      );
      return out;
    };
    expect(errors(0.08)).toEqual([]);
    expect(errors(round)).toEqual([
      'turned weaponLayouts: invalid carrier support',
    ]);
  },
);
