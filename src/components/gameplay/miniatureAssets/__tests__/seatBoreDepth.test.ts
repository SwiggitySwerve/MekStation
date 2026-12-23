/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { IDENTITY_FRAME } from '../../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '../../miniatureHierarchy/hardpoints';
import { SectionId as S } from '../../miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../tabletop/mechKitParts';
import { seatHardware } from '../seatHardware';
import { LEVELS } from '../weaponGeometry';

const SIZING = { tonnage: 65 };

const style = 'missile.srm.s1.r2';
const outline = [
  [-2, -1],
  [2, -1],
  [2, 1],
  [-2, 1],
] as const;

function seat(
  front: number,
  raised: boolean,
  maxBoreDepth?: number,
): ISeatHardpoint {
  const wells = [
    { x: -1, z: 0, radius: 0.69 },
    { x: 1, z: 0, radius: 0.69, extension: raised ? 0.6 : undefined },
  ];
  return {
    id: 'hd-front',
    location: L.HEAD,
    section: S.HEAD,
    group: G.Upper,
    facing: HardpointFacing.FRONT,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: 'hd-front',
      rest: IDENTITY_FRAME,
    },
    podFace: {
      width: 4,
      height: 2,
      front,
      profile: {
        outline,
        wells,
        raisedStyle: raised ? style : undefined,
        boreLimits:
          maxBoreDepth === undefined
            ? undefined
            : [{ styles: [style], depths: [maxBoreDepth, null] }],
      },
    },
    emptyCover: { width: 4, height: 2, depth: front + 0.44 },
  };
}

it.each(LEVELS)(
  'limits the inner wall and dark floor without moving the lip, heel or neighboring tube at %s',
  (level) => {
    for (const [front, raised] of [
      [1.8, true],
      [1.8, false],
      [0.55, false],
    ] as const) {
      const render = (limit?: number) =>
        seatHardware(seat(front, raised, limit), [style], level, SIZING)
          .weapons[0];
      const plain = render();
      const limit = 0.02;
      const fitted = render(limit);
      expect(render(0.8)).toEqual(plain);
      const moved = new Map<M, number[]>();
      for (const [i, part] of fitted.entries()) {
        // A shallower return changes which normals share a vertex at
        // the crease. Compare the actual corners of every triangle.
        const before = plain[i].positions;
        expect(part.indices.length).toBe(plain[i].indices.length);
        for (const [j, index] of part.indices.entries()) {
          const old = plain[i].indices[j] * 3;
          const [x, y, z] = part.positions.subarray(index * 3, index * 3 + 3);
          expect([x, z]).toEqual([before[old], before[old + 2]]);
          if (before[old + 1] === y) continue;
          expect(Math.hypot(x + 1, z)).toBeLessThan(0.69);
          expect(y).toBeGreaterThan(before[old + 1]);
          expect(y).toBeLessThan(front);
          const depths = moved.get(part.material) ?? [];
          depths.push(front - y);
          moved.set(part.material, depths);
        }
      }
      expect(Math.max(...(moved.get(M.Weapon) ?? []))).toBeCloseTo(limit, 5);
      const floor = moved.get(M.Frame) ?? [];
      expect(Math.max(...floor)).toBeCloseTo((limit * 0.35516) / 0.448, 5);
      expect(Math.min(...floor)).toBeCloseTo(Math.max(...floor), 5);
      expect(
        seatHardware(seat(front, raised, limit), [], level, SIZING),
      ).toEqual(seatHardware(seat(front, raised), [], level, SIZING));
    }
  },
);
