/**
 * Brackets which fit a gun to a sloped plate, and the cradle two guns share.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { ModuleStyle } from '../weapons';

import {
  ChassisSource,
  GunSide,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  type ISeatHardpoint,
  type ISeatSaddle,
} from '../../miniatureHierarchy/hardpoints';
import {
  SectionId,
  sectionTreeForConfiguration,
} from '../../miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '../../tabletop/mechKitParts';
import { loadoutSizing } from '../loadoutSizing';
import { seatHardware } from '../seatHardware';
import { groupBounds } from '../surfaces';
import { LEVELS } from '../weaponGeometry';
import { gunBox, gunExtents } from '../weaponSize';

const sizing = { tonnage: 30, chassisId: 'probe' };

function seat(
  id: string,
  x: number,
  more: Partial<ISeatHardpoint> = {},
): ISeatHardpoint {
  return {
    id,
    section: SectionId.CENTER_TORSO,
    location: MechLocation.CENTER_TORSO,
    facing: HardpointFacing.FRONT,
    group: G.Upper,
    customOnly: true,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { origin: [x, 6, 29], forward: [0, 1, 0], up: [0, 0, 1], scale: 1 },
    },
    ...more,
  };
}

describe.each(LEVELS)('a raked saddle on %s', (level) => {
  const box = { center: [0, 0, 0], size: [3, 1.6, 2] } as const;
  /** The bracket's corners, seen from the seat. */
  const corners = (saddle: ISeatSaddle) => {
    const { supports } = seatHardware(
      seat('ct-front', 0, { saddle }),
      ['laser.s2'],
      level,
      sizing,
    );
    return supports.flatMap(({ positions }) =>
      Array.from({ length: positions.length / 3 }, (_, i) => [
        positions[3 * i],
        positions[3 * i + 1] - 6,
        positions[3 * i + 2] - 29,
      ]),
    );
  };

  it('lies on the slope with its back and stays square in front', () => {
    const rake = [0.3, -0.2] as const;
    const found = corners({ ...box, rake });
    const slope = (x: number, z: number) => -0.8 + x * rake[0] + z * rake[1];
    // The flat of the back, inside its rounded edge.
    const back = found.filter(([x, y, z]) => Math.abs(y - slope(x, z)) < 0.001);
    expect(back.length).toBeGreaterThanOrEqual(4);
    const span = (axis: number) =>
      Math.max(...back.map((p) => p[axis])) -
      Math.min(...back.map((p) => p[axis]));
    expect(span(0)).toBeGreaterThan(2.5);
    expect(span(2)).toBeGreaterThan(1.5);
    // Nothing stands behind that plane, where it would sink into the armor.
    for (const [x, y, z] of found)
      expect(y - slope(x, z)).toBeGreaterThan(-0.001);
    const front = found.filter(([, y]) => y > 0.8 - 0.001);
    expect(Math.max(...found.map(([, y]) => y))).toBeCloseTo(0.8, 4);
    expect(front.some(([x]) => x < -1.2)).toBe(true);
    expect(front.some(([x]) => x > 1.2)).toBe(true);
  });

  it('is the plain block without a rake or with none to speak of', () => {
    expect(corners({ ...box, rake: [0, 0] })).toEqual(corners(box));
  });
});

const half = { center: [-0.34, 1, 0], size: [2.4, 4, 1.5] } as const;
const middle = seat('ct-front', 0);
const beside = seat('ct-second', 1.5, {
  extraPoint: { width: 4.5, height: 4, length: 12, cradle: 'ct-front' },
  saddle: half,
});

describe('a cradle for two guns on one center socket', () => {
  const pairs: [ModuleStyle, ModuleStyle][] = [
    ['laser.s1', 'laser.s1'],
    ['laser.s3', 'laser.s1'],
    ['laser.s1', 'missile.srm.s1.r6'],
  ];
  it.each(pairs)('opens evenly for %s beside %s', (first, second) => {
    const at = loadoutSizing(
      [
        [middle, [first]],
        [beside, [second]],
      ],
      sizing,
    );
    const wide = Math.max(
      gunBox(first, sizing).width,
      gunBox(second, sizing).width,
    );
    const x = Math.max(1.5, wide / 2 + 0.03);
    expect(at(middle).cradle!.x).toBeCloseTo(-x);
    expect(at(beside).cradle!.x).toBeCloseTo(x);
    for (const level of LEVELS) {
      const [left, right] = [
        [middle, first] as const,
        [beside, second] as const,
      ].map(([place, style]) => {
        const { weapons, supports, slotFrames } = seatHardware(
          place,
          [style],
          level,
          at(place),
        );
        expect(supports).toHaveLength(1);
        const gun = groupBounds(weapons[0], G.Upper);
        const table = gunExtents(style, level, sizing);
        expect(gun.hi[0] - gun.lo[0]).toBeCloseTo(table.width, 3);
        expect(gun.hi[1] - gun.lo[1]).toBeCloseTo(table.length, 3);
        expect(slotFrames![0].origin[0]).toBeCloseTo(at(place).cradle!.x);
        return { gun, half: groupBounds(supports, G.Upper) };
      });
      expect(left.gun.hi[0]).toBeLessThan(right.gun.lo[0]);
      // The two halves meet in the middle with a fine seam between them.
      const seam = right.half.lo[0] - left.half.hi[0];
      expect(seam).toBeCloseTo(0.024, 4);
      expect(left.half.lo[0]).toBeCloseTo(-right.half.hi[0], 4);
    }
  });

  it('leaves a gun alone, or two on points without a cradle, in place', () => {
    const { cradle: _, ...room } = beside.extraPoint!;
    const plain = { ...beside, extraPoint: room };
    const alone = loadoutSizing([[middle, ['laser.s2']]], sizing);
    const empty = loadoutSizing(
      [
        [middle, ['laser.s2']],
        [beside, []],
      ],
      sizing,
    );
    const both = loadoutSizing(
      [
        [middle, ['laser.s2']],
        [plain, ['laser.s2']],
      ],
      sizing,
    );
    for (const at of [alone, empty, both]) expect(at(middle)).toEqual(sizing);
    expect(both(plain)).toEqual(sizing);
  });

  it('needs an ordinary seat on the center line beside it', () => {
    const errors = (...hardpoints: ISeatHardpoint[]) =>
      hardpointTableErrors({
        version: 1,
        chassisId: 'probe',
        source: ChassisSource.GALLERY_CANDIDATE,
        configuration: MechConfiguration.BIPED,
        sections: sectionTreeForConfiguration(MechConfiguration.BIPED).map(
          (node) => node.id,
        ),
        joints: [],
        hardpoints,
      }).join();
    expect(errors(middle, beside)).toBe('');
    const { saddle: _, ...bare } = beside;
    const room = beside.extraPoint!;
    for (const seats of [
      [beside],
      [middle, bare],
      [seat('ct-front', 0.4), beside],
      [{ ...middle, facing: HardpointFacing.REAR }, beside],
      [middle, seat('ct-second', 0, { extraPoint: room, saddle: half })],
      [middle, { ...beside, extraPoint: { ...room, side: GunSide.Bottom } }],
      // Two points beside one seat would each move its gun.
      [
        middle,
        beside,
        seat('ct-third', -1.5, { extraPoint: room, saddle: half }),
      ],
      [middle, { ...beside, saddle: { ...half, rake: [0.1, 0] as const } }],
      // A cradle moves its guns off a printed bay or barrel.
      [{ ...middle, podFace: { width: 2, height: 2, front: 0.5 } }, beside],
      [{ ...middle, muzzle: 8 }, beside],
    ])
      expect(errors(...seats)).toMatch(/ct-second: a shared cradle needs/);
  });
});
