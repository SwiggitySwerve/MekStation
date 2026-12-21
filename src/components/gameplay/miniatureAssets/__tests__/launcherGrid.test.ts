/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatHardpoint } from '../../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from '../weapons';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { groupBounds, surfaceDigest } from '../surfaces';
import { LEVELS } from '../weaponGeometry';

const shoulder: ISeatHardpoint = {
  id: 'shoulder',
  customOnly: true,
  section: SectionId.RIGHT_TORSO,
  location: MechLocation.RIGHT_TORSO,
  group: MechPartGroup.Upper,
  facing: HardpointFacing.FRONT,
  collarFront: 1,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'shoulder',
    rest: IDENTITY_FRAME,
  },
};
const bay: ISeatHardpoint = {
  ...shoulder,
  emptyCover: { width: 2.8, height: 4.9, depth: 1.44 },
  podFace: {
    width: 2.8,
    height: 4.9,
    front: 1,
    profile: {
      outline: [
        [-1.5, -2.3],
        [1.3, -2.3],
        [1.3, 2.6],
        [-1.5, 2.6],
      ],
    },
  },
};
const rockets = (n: number, style: ModuleStyle = 'rocket.s2.r10') =>
  Array<ModuleStyle>(n).fill(style);

describe.each(LEVELS)('repeated launchers on %s', (level) => {
  function boxes(seat: ISeatHardpoint, styles: ModuleStyle[]) {
    return seatHardware(seat, styles, level).weapons.map((mesh) =>
      groupBounds(mesh, seat.group),
    );
  }

  it('uses the offset bay height for eight racks while keeping each rack on the backing and clear of its neighbours', () => {
    const slots = boxes(bay, rockets(8));
    expect(slots).toHaveLength(8);
    const rowDepth = boxes({ ...bay, customOnly: false }, rockets(8))[0];
    for (const [i, { lo, hi }] of slots.entries()) {
      expect(lo[0]).toBeGreaterThan(-1.5);
      expect(hi[0]).toBeLessThan(1.3);
      expect(lo[2]).toBeGreaterThan(-2.3);
      expect(hi[2]).toBeLessThan(2.6);
      expect(lo[1]).toBeCloseTo(rowDepth.lo[1], 5);
      expect(hi[1]).toBeCloseTo(rowDepth.hi[1], 5);
      expect(lo[1]).toBeLessThan(1);
      expect(hi[1]).toBeGreaterThan(1);
      for (const other of slots.slice(0, i))
        expect(
          [0, 2].some((k) => lo[k] > other.hi[k] || hi[k] < other.lo[k]),
        ).toBe(true);
    }
    const top = Math.max(...slots.map((box) => box.hi[2]));
    const bottom = Math.min(...slots.map((box) => box.lo[2]));
    expect((top + bottom) / 2).toBeCloseTo(0.15);
    expect(top - bottom).toBeGreaterThan(4);
    expect(slots.every(({ lo, hi }) => hi[2] - lo[2] > 1)).toBe(true);
  });

  it('stands three identical racks upright on the short shoulder plate without extending their muzzles', () => {
    const styles = rockets(3, 'rocket.s2.r15');
    const slots = boxes(shoulder, styles);
    const previous = boxes({ ...shoulder, customOnly: false }, styles);
    expect(slots).toHaveLength(3);
    for (const [i, { lo, hi }] of slots.entries()) {
      expect(hi[2] - lo[2]).toBeGreaterThan(1.6);
      expect(hi[2]).toBeLessThan(1);
      expect(lo[2]).toBeGreaterThan(-1);
      expect(lo[1]).toBeCloseTo(previous[i].lo[1], 5);
      expect(hi[1]).toBeCloseTo(previous[i].hi[1], 5);
      if (i > 0) expect(lo[0]).toBeGreaterThan(slots[i - 1].hi[0]);
    }
  });

  it('leaves single, paired, mixed and prescribed racks and authored seats unchanged', () => {
    const digest = (seat: ISeatHardpoint, styles: ModuleStyle[]) => {
      const h = seatHardware(seat, styles, level);
      return surfaceDigest([...h.supports, ...h.weapons.flat()]);
    };
    for (const seat of [shoulder, bay]) {
      const reviewed = { ...seat, customOnly: false };
      for (const styles of [
        rockets(1),
        rockets(2),
        [...rockets(3), ...rockets(1, 'missile.srm.s1.r6')],
        rockets(4, 'missile.lrm.s1.r5'),
      ])
        expect(digest(seat, styles)).toBe(digest(reviewed, styles));
      expect(digest({ ...seat, allowed: ['rocket.s2.r10'] }, rockets(8))).toBe(
        digest(reviewed, rockets(8)),
      );
    }
  });

  it('leaves shaped and notched plates on their original layout', () => {
    const pod = bay.podFace!;
    const styles = rockets(8);
    for (const profile of [
      { ...pod.profile!, shieldClearance: 0.2 },
      {
        outline: [
          [-1.5, -2.3],
          [1.3, -2.3],
          [1.3, 2.6],
          [0.2, 2.6],
          [0.2, 2.4],
          [0, 2.4],
          [0, 2.6],
          [-1.5, 2.6],
        ] as const,
      },
    ]) {
      const seat = { ...bay, podFace: { ...pod, profile } };
      expect(boxes(seat, styles)).toEqual(
        boxes({ ...seat, customOnly: false }, styles),
      );
    }
  });
});
