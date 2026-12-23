/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { applyFrame, invertFrame } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { isPodProfile } from '../../miniatureHierarchy/podProfile';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { LEVELS } from '../weaponGeometry';
import { gunFactors } from '../weaponSize';

const SIZING = { tonnage: 65 };

const outline = [
  [-2, -1],
  [2, -1],
  [2, 1],
  [-2, 1],
] as const;
const wells = [
  { x: -1, z: 0, radius: 0.8 },
  { x: 1, z: 0, radius: 0.8 },
] as const;
function plate(sign: number, seam: boolean): ISeatHardpoint {
  const id = sign < 0 ? 'left' : 'right';
  const profile = {
    outline,
    wells,
    ...(seam ? { centerSeam: true as const } : {}),
  };
  return {
    id,
    group: G.Upper,
    section: sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO,
    location: sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: {
        forward: [sign * 0.28, 0.96, 0],
        up: [0, 0, 1],
        origin: [sign * 1.675, 2, 5],
        scale: 1.25,
      },
    },
    podFace: { width: 4, height: 2, front: 2.2, profile },
    emptyCover: { width: 4, height: 2, depth: 3 },
  };
}

it('mitres the buried side of a joined torso pair without translating or shrinking the mouths', () => {
  for (const level of LEVELS)
    for (const sign of [-1, 1])
      for (const styles of [[], ['missile.srm.s1.r2'], ['laser.s2']] as const) {
        const geometry = (joined: boolean) => {
          const seat = plate(sign, joined);
          const local = invertFrame(seat.anchor.rest);
          const { supports, weapons } = seatHardware(
            seat,
            styles,
            level,
            SIZING,
          );
          const mesh =
            styles.length === 1 && styles[0] === 'missile.srm.s1.r2'
              ? weapons[0]
              : supports;
          const xs: number[] = [],
            mouth: number[] = [];
          for (const { positions: p } of mesh)
            for (let i = 0; i < p.length; i += 3) {
              xs.push(p[i] * sign);
              if (applyFrame(local, [p[i], p[i + 1], p[i + 2]])[1] > 2.2 - 1e-5)
                mouth.push(p[i], p[i + 1], p[i + 2]);
            }
          expect(mouth.length).toBeGreaterThan(0);
          return { edge: Math.min(...xs), mouth };
        };
        const plain = geometry(false),
          joined = geometry(true);
        expect(plain.edge).toBeLessThan(0);
        expect(joined.edge).toBeGreaterThan(0);
        expect(joined.mouth).toEqual(plain.mouth);
      }
});

it('requires an explicit seam on a measured flat plate with ordinary wells', () => {
  expect(isPodProfile({ outline, wells, centerSeam: true })).toBe(true);
  expect(isPodProfile({ outline, wells, centerSeam: 'on' })).toBe(false);
  expect(isPodProfile({ outline, centerSeam: true })).toBe(false);
  expect(isPodProfile({ outline, wells, centerSeam: true, bayHeight: 3 })).toBe(
    false,
  );
});

it.each(LEVELS)(
  'gives every printed bore the table tube size at %s',
  (level) => {
    const base = plate(1, false);
    const insert = {
      ...base.podFace!,
      profile: {
        outline,
        wells: [
          { x: -1, z: 0, radius: 0.85 },
          { x: 1, z: 0, radius: 0.97 },
        ],
      },
    };
    const seat = { ...base, podFace: insert };
    const local = invertFrame(seat.anchor.rest);
    const mesh = seatHardware(seat, ['missile.srm.s1.r2'], level, SIZING)
      .weapons[0];
    const edges = [Infinity, Infinity];
    for (const { positions: p } of mesh)
      for (let i = 0; i < p.length; i += 3) {
        const [x, y, z] = applyFrame(local, [p[i], p[i + 1], p[i + 2]]);
        if (Math.abs(y - insert.front) > 1e-5) continue;
        for (const [k, well] of insert.profile.wells.entries())
          edges[k] = Math.min(edges[k], Math.hypot(x - well.x, z - well.z));
      }
    // The seat draws its face at 1.25, and the tube is a body size.
    const tube = gunFactors('missile.srm.s1.r2', SIZING).mouth! / 1.25;
    expect(edges[0]).toBeCloseTo(tube / 2, 5);
    expect(edges[1]).toBeCloseTo(tube / 2, 5);
    // A different tube count has no measured counterparts.
    const replacement = ['missile.lrm.s1.r5'] as const;
    expect(seatHardware(seat, replacement, level, SIZING)).toEqual(
      seatHardware(base, replacement, level, SIZING),
    );
  },
);

it.each(LEVELS)(
  'keeps a shallow flat rack as wide as its twin at %s',
  (level) => {
    const seat = plate(1, false);
    const local = invertFrame(seat.anchor.rest);
    const dimensions = (front: number, depth: number) => {
      const [mesh] = seatHardware(
        {
          ...seat,
          podFace: { ...seat.podFace!, front },
          emptyCover: { ...seat.emptyCover!, depth },
        },
        ['missile.srm.s1.r2'],
        level,
        SIZING,
      ).weapons;
      let outer = 0,
        behind = Infinity,
        ahead = -Infinity;
      for (const { positions: p } of mesh) {
        for (let i = 0; i < p.length; i += 3) {
          const [x, y] = applyFrame(local, [p[i], p[i + 1], p[i + 2]]);
          behind = Math.min(behind, y);
          ahead = Math.max(ahead, y);
          if (Math.abs(y - front) < 1e-5) outer = Math.max(outer, x);
        }
      }
      expect(ahead).toBeCloseTo(front, 5);
      expect(behind).toBeCloseTo(front - depth, 5);
      return outer;
    };
    const full = dimensions(2.2, 3);
    // Outer edge of two table tubes, in the seat's own units.
    expect(full).toBeGreaterThan(1.5);
    expect(dimensions(0.55, 0.85)).toBeCloseTo(full, 5);
  },
);
