/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import { validateSeatGeometry } from '../../miniatureHierarchy/hardpointGeometry';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const seat: ISeatHardpoint = {
  id: 'la-front',
  group: G.Upper,
  location: L.LEFT_ARM,
  section: SectionId.LEFT_FOREARM,
  facing: HardpointFacing.FRONT,
  customOnly: true,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'la-front',
    rest: IDENTITY_FRAME,
  },
  collarFront: 1,
};
const square = { width: 1.4, height: 1.4, front: 0.96 };
const measured = { ...square, socketRadius: square.width * Math.SQRT1_2 };
const arm = { ...seat, barrelFit: measured };
const ordinary = { ...seat, barrelFit: square };
const lrm = 'missile.lrm.s3.r20';
const srm = 'missile.srm.s1.r4';
const laser = 'laser.s2';
const pulse = 'pulse.s2';

describe.each(LEVELS)('measured round arm socket on %s', (level) => {
  function fit(at: ISeatHardpoint, styles: readonly ModuleStyle[]) {
    const { weapons, supports } = seatHardware(at, styles, level);
    return {
      plate: surfaceDigest(supports),
      hash: surfaceDigest(weapons.flat()),
      bounds: weapons.map((gun) => groupBounds(gun, G.Upper)),
    };
  }

  it.each([
    [lrm, laser],
    [lrm, pulse],
    [srm, laser],
  ] as const)(
    'fits %s beside %s while keeping the gap, plate and muzzle depths',
    (rack, gun) => {
      const before = fit(ordinary, [rack, gun]);
      const after = fit(arm, [rack, gun]);
      const [a, b] = before.bounds;
      const [launcher, optics] = after.bounds;
      const gap = b.lo[0] - a.hi[0];
      expect(launcher.hi[0] - launcher.lo[0]).toBeCloseTo(
        measured.socketRadius - gap,
        5,
      );
      expect(optics.lo[0] - launcher.hi[0]).toBeCloseTo(gap, 5);
      expect(launcher.hi[2] - launcher.lo[2]).toBeGreaterThan(
        a.hi[2] - a.lo[2],
      );
      expect(optics.hi[0] - optics.lo[0]).toBeCloseTo(b.hi[0] - b.lo[0], 5);
      expect(after.plate).toEqual(before.plate);
      const reversed = fit(arm, [gun, rack]);
      for (const [i, p] of after.bounds.entries()) {
        expect(p.lo[1]).toBeCloseTo(before.bounds[i].lo[1], 5);
        expect(p.hi[1]).toBeCloseTo(before.bounds[i].hi[1], 5);
        expect(p.lo[0]).toBeCloseTo(-reversed.bounds[1 - i].hi[0], 5);
        expect(
          Math.hypot(Math.max(-p.lo[0], p.hi[0]), Math.max(-p.lo[2], p.hi[2])),
        ).toBeLessThan(measured.socketRadius);
      }
    },
  );

  it('keeps other combinations and unconfirmed or restricted sockets unchanged', () => {
    for (const styles of [
      [laser],
      [lrm],
      [laser, pulse],
      [srm, pulse],
      [srm, lrm],
      [srm, laser, laser],
      [lrm, 'ppc.s2'],
      ['missile.lrm.s1.r5', laser],
    ] as const)
      expect(fit(arm, styles).hash).toEqual(fit(ordinary, styles).hash);
    for (const restricted of [
      { estimated: true },
      { sleeveWells: 2 },
      { housingScale: 0.85 },
      { rim: { front: 1.04, styles: [laser] } },
    ] as const) {
      expect(
        fit({ ...seat, barrelFit: { ...measured, ...restricted } }, [
          lrm,
          laser,
        ]).hash,
      ).toEqual(fit(ordinary, [lrm, laser]).hash);
    }
    const narrow = { ...arm, plugWidth: 1.1 };
    const plainNarrow = { ...ordinary, plugWidth: 1.1 };
    expect(fit(narrow, [lrm, laser]).hash).toEqual(
      fit(plainNarrow, [lrm, laser]).hash,
    );
    const torso = {
      ...seat,
      section: SectionId.LEFT_TORSO,
      location: L.LEFT_TORSO,
    };
    expect(fit({ ...torso, barrelFit: measured }, [lrm, laser]).hash).toEqual(
      fit({ ...torso, barrelFit: square }, [lrm, laser]).hash,
    );
  });
});

it('accepts only a measured circle enclosing its inscribed square', () => {
  const check = (fit: object) => {
    const errors: string[] = [];
    validateSeatGeometry({ ...seat, barrelFit: fit }, 'left', errors);
    return errors;
  };
  expect(check(measured)).toEqual([]);
  for (const change of [
    { socketRadius: 0 },
    { socketRadius: NaN },
    { socketRadius: 1.3 },
    { height: 1.5 },
    { estimated: true },
    { sleeveWells: 3 },
    { housingScale: 0.85 },
  ])
    expect(check({ ...measured, ...change })).not.toEqual([]);
});
