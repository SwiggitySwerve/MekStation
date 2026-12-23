/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { podCellGeometry } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { CELL_DEPTH } from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { validateSeatGeometry } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointAnchorKind,
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

// A diagonal outer edge and notches on both sides of a broad central panel.
const outline = [
  [-4, -2],
  [-1, -2],
  [0, -1.6],
  [1, -2],
  [4, -2],
  [4, 1],
  [3, 2],
  [1, 2],
  [0, 1.6],
  [-1, 2],
  [-4, 2],
] as const;
const wells = [
  { x: -2.4, z: 0.4, radius: 0.65 },
  { x: 0, z: -0.3, radius: 0.65 },
  { x: 2.4, z: 0.4, radius: 0.65 },
];
const profile = { outline, wells };
const podFace = { width: 8, height: 4, front: 1.5, profile };
const seat: ISeatHardpoint = {
  id: 'lt-front',
  location: L.LEFT_TORSO,
  section: SectionId.LEFT_TORSO,
  group: G.Upper,
  facing: HardpointFacing.FRONT,
  anchor: {
    kind: HardpointAnchorKind.SEAT,
    seatId: 'lt-front',
    rest: IDENTITY_FRAME,
  },
  podFace,
  emptyCover: { width: 8, height: 4, depth: 1.9 },
};
const style = (name: string) => weaponModuleStyle({ name, equipmentId: name })!;
const across = BodyRegion.Torso;

describe('recessed launchers on measured rims', () => {
  it.each(LEVELS)(
    'keeps the full backing under a hanging tab and seats only replacement rows below it at %s',
    (level) => {
      const tab = {
        ...profile,
        shieldClearance: 0.25,
        replacementTopInset: 1.2,
      };
      const guarded = { ...seat, podFace: { ...podFace, profile: tab } };
      for (const styles of [[], [style('MML 3')], [style('Medium Laser')]])
        expect(seatHardware(guarded, styles, level, SIZING)).toEqual(
          seatHardware(seat, styles, level, SIZING),
        );
      for (const name of ['SRM 2', 'LRM 10', 'LRM 20']) {
        const [parts] = seatHardware(
          guarded,
          [style(name)],
          level,
          SIZING,
        ).weapons;
        const sleeves = parts.filter((s) => s.material === M.Weapon);
        expect(groupBounds(sleeves, G.Upper).hi[2]).toBeLessThan(0.8);
        expect(groupBounds(parts, G.Upper).hi[2]).toBeCloseTo(2);
      }
    },
  );
  it.each([-0.65, 0.65])(
    'aligns larger and smaller shielded racks with the measured rows at roll %s',
    (angle) => {
      const c = Math.cos(angle),
        s = Math.sin(angle);
      const turn = (x: number, z: number) =>
        [x * c - z * s, z * c + x * s] as const;
      const rim = [turn(-3, -2.5), turn(3, -2.5), turn(1, 2.5), turn(-1, 2.5)];
      const row = (height: number, count: number) =>
        Array.from({ length: count }, (_, i) => {
          const [x, z] = turn(i - (count - 1) / 2, height);
          return { x, z, radius: 0.3 };
        });
      const first = row(-1.6, 5);
      const larger = (wells: typeof first) =>
        profileCells(
          { outline: rim, wells, shieldClearance: 0.12 },
          style('LRM 20'),
          across,
        );
      const measured = [...first, ...row(0, 3), ...row(1.6, 1)];
      const fitted = larger(measured);
      expect(fitted).toHaveLength(20);
      const heights = fitted.map(({ x, z }) => z * c - x * s);
      expect(
        Math.max(
          ...heights.map(
            (h) => heights.filter((t) => Math.abs(t - h) < 1e-5).length,
          ),
        ),
      ).toBe(6);
      expect(fitted[0].radius).toBeGreaterThan(0.35);
      const masked = { outline: rim, wells: measured, shieldClearance: 0.12 };
      const horizontal = profileCells(masked, style('LRM 5'), across);
      expect(horizontal).toHaveLength(5);
      for (const { x, z } of first)
        expect(horizontal).toContainEqual(expect.objectContaining({ x, z }));
      // The same style on a leg is a column, not a torso row.
      const vertical = profileCells(masked, style('LRM 5'), BodyRegion.Leg);
      expect(vertical).toHaveLength(5);
      expect(new Set(vertical.map((p) => p.x)).size).toBe(1);
      // A smaller insert must not follow the sloping shield either.
      const pair = profileCells(masked, style('SRM 2'), across);
      expect(pair).toHaveLength(2);
      expect(pair[0].z * c - pair[0].x * s).toBeCloseTo(
        pair[1].z * c - pair[1].x * s,
        6,
      );
      const single = style('Thunderbolt 5');
      expect(profileCells(masked, single, across)).toEqual(
        profileCells({ outline: rim }, single, across),
      );
      // A single row cannot establish the pattern to use across the plate.
      expect(larger(first)).toEqual(
        profileCells({ outline: rim }, style('LRM 20'), across),
      );
      expect(
        profileCells(
          { outline: rim, wells: measured },
          style('LRM 20'),
          across,
        ),
      ).toEqual(larger(first));
    },
  );
  it.each(LEVELS)(
    'caps the full steel sleeve at a measured wall for both stock and swaps at %s',
    (level) => {
      const measured = {
        ...seat,
        podFace: { ...podFace, profile: { ...profile, maxSleeveDepth: 0.08 } },
      };
      for (const name of ['MML 3', 'LRM 20']) {
        const grid = seatHardware(measured, [style(name)], level, SIZING)
          .weapons[0];
        const bounds = groupBounds(
          grid.filter((p) => p.material === M.Weapon),
          G.Upper,
        );
        expect(bounds.hi[1]).toBeCloseTo(podFace.front, 5);
        expect(bounds.lo[1]).toBeCloseTo(podFace.front - 0.08, 5);
        // A very shallow graphite bore disappears on a graphite plate.
        // The exposed carrier keeps its armor color around the dark wells.
        expect(grid.some((p) => p.material === M.Armor)).toBe(true);
        expect(grid.some((p) => p.material === M.Frame)).toBe(true);
        const roomy = {
          ...seat,
          podFace: {
            ...podFace,
            profile: { ...profile, maxSleeveDepth: 1.85 },
          },
        };
        expect(seatHardware(roomy, [style(name)], level, SIZING)).toEqual(
          seatHardware(seat, [style(name)], level, SIZING),
        );
      }
      for (const styles of [[], [style('Medium Laser')]])
        expect(seatHardware(measured, styles, level, SIZING)).toEqual(
          seatHardware(seat, styles, level, SIZING),
        );
    },
  );
  it.each(LEVELS)(
    'limits only replacement sleeve depths over an observed shield at %s',
    (level) => {
      const protectedSeat = {
        ...seat,
        podFace: { ...podFace, profile: { ...profile, shieldClearance: 0.1 } },
      };
      for (const names of [[], ['MML 3'], ['Medium Laser']]) {
        const styles = names.map(style);
        expect(seatHardware(protectedSeat, styles, level, SIZING)).toEqual(
          seatHardware(seat, styles, level, SIZING),
        );
      }
      const replacement = [style('LRM 20')];
      const safe = seatHardware(protectedSeat, replacement, level, SIZING)
        .weapons[0];
      const plain = seatHardware(seat, replacement, level, SIZING).weapons[0];
      expect(groupBounds(safe, G.Upper)).toEqual(groupBounds(plain, G.Upper));
      const recess = (parts: typeof plain) =>
        podFace.front -
        groupBounds(
          parts.filter((p) => p.material === M.Frame),
          G.Upper,
        ).hi[1];
      expect(recess(plain)).toBeGreaterThan(0.1);
      expect(recess(safe)).toBeGreaterThan(0);
      expect(recess(safe)).toBeLessThan(0.1);
    },
  );
  // The plate takes the armor color when it sits back less than a third of
  // a tube's clear width, whatever limited the depth. The last case has wide
  // printed wells: 0.29 of their width, 0.35 of the default radius's width.
  const wide = wells.map((well) => ({ ...well, radius: 1.15 }));
  interface IPlateCase {
    readonly front?: number;
    readonly shieldClearance?: number;
    readonly maxSleeveDepth?: number;
    /** Sleeve limit as a share of the table tube's clear width. */
    readonly sleeveShare?: number;
    readonly wells?: typeof wide;
  }
  it.each<[string, IPlateCase, string, M]>([
    ['little room behind it', { front: 0.7 }, 'MML 3', M.Armor],
    ['little room behind it', { front: 0.52 }, 'LRM 20', M.Armor],
    ['a shield', { shieldClearance: 0.1 }, 'LRM 20', M.Armor],
    ['a shield it does not reach', { shieldClearance: 0.1 }, 'MML 3', M.Frame],
    ['a sleeve limit at 0.36', { sleeveShare: 0.36 }, 'MML 3', M.Frame],
    ['a sleeve limit at 0.36', { sleeveShare: 0.36 }, 'LRM 20', M.Frame],
    ['a sleeve limit at 0.30', { sleeveShare: 0.3 }, 'MML 3', M.Armor],
    ['a sleeve limit at 0.30', { sleeveShare: 0.3 }, 'LRM 20', M.Armor],
    ['nothing', {}, 'MML 3', M.Frame],
    ['nothing', {}, 'LRM 20', M.Frame],
    // The tubes are the table's, so wide printed wells change nothing.
    [
      'a sleeve limit on wide printed wells',
      { wells: wide, maxSleeveDepth: 0.881 },
      'MML 3',
      M.Frame,
    ],
  ])(
    'colors the plate by its recess against the tube width: %s %j %s',
    (_, row, name, expected) => {
      const { front = podFace.front, sleeveShare, ...printed } = row;
      let measured = printed;
      if (sleeveShare !== undefined) {
        const { mouth } = gunFactors(style(name), SIZING);
        // A sleeve of limit d is recessed d * 0.4 / CELL_DEPTH.
        const maxSleeveDepth = (sleeveShare * mouth! * CELL_DEPTH) / 0.4;
        measured = { ...printed, maxSleeveDepth };
      }
      const shaped = {
        ...seat,
        podFace: {
          ...podFace,
          front,
          profile: { ...profile, ...measured },
        },
      };
      for (const level of LEVELS) {
        const [rack] = seatHardware(
          shaped,
          [style(name)],
          level,
          SIZING,
        ).weapons;
        expect(
          rack.some((p) => p.material === M.Armor) ? M.Armor : M.Frame,
        ).toBe(expected);
      }
    },
  );
  it.each(LEVELS)(
    'uses more of a measured flat bay for a larger rack only at %s',
    (level) => {
      const wide = { ...profile, bayHeight: 6 };
      const roomy = { ...seat, podFace: { ...podFace, profile: wide } };
      const large = style('LRM 20');
      const normal = profileCells(profile, large, across);
      const replacement = profileCells(wide, large, across);
      expect(replacement).toHaveLength(20);
      expect(replacement[0].radius).toBeGreaterThan(normal[0].radius * 1.4);
      for (const p of replacement) {
        expect(Math.abs(p.x) + p.radius).toBeLessThanOrEqual(4);
        expect(Math.abs(p.z) + p.radius).toBeLessThanOrEqual(3);
      }
      const full = seatHardware(roomy, [large], level, SIZING).weapons[0];
      const bounds = groupBounds(full, G.Upper);
      expect(bounds.lo[2]).toBeCloseTo(-3);
      expect(bounds.hi[2]).toBeCloseTo(3);
      expect(bounds.hi[1]).toBeCloseTo(podFace.front);
      expect(bounds.lo[1]).toBeCloseTo(podFace.front - seat.emptyCover!.depth);
      for (const styles of [
        [],
        [style('MML 3')],
        [style('SRM 2')],
        [style('Medium Laser')],
      ])
        expect(seatHardware(roomy, styles, level, SIZING)).toEqual(
          seatHardware(seat, styles, level, SIZING),
        );
    },
  );
  it('preserves a deep central notch when there is no room for a centered rectangular grid', () => {
    const shape = {
      outline: [
        [-4, -4],
        [4, -4],
        [4, 4],
        [2, 4],
        [2, -2],
        [-2, -2],
        [-2, 4],
        [-4, 4],
      ] as const,
    };
    for (const n of [5, 20]) {
      const fitted = profileCells(shape, style('LRM ' + n), across);
      expect(fitted).toHaveLength(n);
      for (const [i, p] of fitted.entries()) {
        expect(p.radius).toBeGreaterThan(0.3);
        expect(Math.abs(p.x) + p.radius).toBeLessThanOrEqual(4);
        expect(Math.abs(p.z) + p.radius).toBeLessThanOrEqual(4);
        expect(
          Math.hypot(Math.max(0, Math.abs(p.x) - 2), Math.max(0, -2 - p.z)),
        ).toBeGreaterThanOrEqual(p.radius);
        for (const q of fitted.slice(i + 1))
          expect(
            Math.hypot(p.x - q.x, p.z - q.z) + 1e-7,
          ).toBeGreaterThanOrEqual(p.radius + q.radius);
      }
    }
  });
  it('keeps the measured ports when the rack matches and fits full circular rims inside the perimeter for other ratings', () => {
    const original = profileCells(profile, style('MML 3'), across);
    expect(original.map((p) => [p.x, p.z])).toEqual(
      wells.map((p) => [p.x, p.z]),
    );
    for (const n of [5, 10, 15, 20]) {
      const fitted = profileCells(profile, style('LRM ' + n), across);
      expect(fitted).toHaveLength(n);
      for (const [i, p] of fitted.entries()) {
        expect(p.radius).toBeGreaterThan(0.24);
        expect(Math.abs(p.x) + p.radius).toBeLessThanOrEqual(4.00001);
        expect(Math.abs(p.z) + p.radius).toBeLessThanOrEqual(2.00001);
        expect(p.x + p.z + Math.SQRT2 * p.radius).toBeLessThanOrEqual(5.00001);
        for (const q of fitted.slice(i + 1))
          expect(
            Math.hypot(p.x - q.x, p.z - q.z) + 1e-7,
          ).toBeGreaterThanOrEqual(p.radius + q.radius);
      }
      if (n === 5) expect(new Set(fitted.map((p) => p.z)).size).toBe(1);
    }
  });
  it('rejects a collapsed or crossed perimeter and ports outside the plate or on top of each other', () => {
    const validate = (test: unknown) => {
      const errors: string[] = [];
      validateSeatGeometry(
        { ...seat, podFace: { ...podFace, profile: test } },
        'seat',
        errors,
      );
      return errors;
    };
    expect(validate(profile)).toEqual([]);
    expect(validate({ ...profile, bayHeight: 6 })).toEqual([]);
    expect(validate({ ...profile, shieldClearance: 0.15 })).toEqual([]);
    const blank = { outline, shieldClearance: 0.1 };
    expect(validate(blank)).toEqual([]);
    expect(validate({ ...profile, maxSleeveDepth: 0.15 })).toEqual([]);
    const tab = { ...profile, shieldClearance: 0.15, replacementTopInset: 1.2 };
    expect(validate(tab)).toEqual([]);
    for (const invalid of [
      { ...profile, maxSleeveDepth: NaN },
      { ...profile, maxSleeveDepth: 0 },
      { ...profile, maxSleeveDepth: -1 },
      { ...profile, maxSleeveDepth: 2 },
      { ...profile, maxSleeveDepth: '0.1' },
      { ...profile, maxSleeveDepth: 0.1, shieldClearance: 0.1 },
      { ...profile, maxSleeveDepth: 0.1, bayHeight: 6 },
      { outline, maxSleeveDepth: 0.1 },
      { ...tab, replacementTopInset: NaN },
      { ...tab, replacementTopInset: 0 },
      { ...tab, replacementTopInset: -1 },
      { ...tab, replacementTopInset: 1.7 },
      { ...tab, replacementTopInset: 4 },
      { ...tab, shieldClearance: undefined },
      { ...profile, shieldClearance: Infinity },
      { ...profile, shieldClearance: '0.1' },
      { ...profile, shieldClearance: NaN },
      { ...profile, shieldClearance: 0 },
      { ...profile, shieldClearance: -0.1 },
      { ...profile, shieldClearance: 2 },
      { ...profile, shieldClearance: 0.1, centerSeam: true },
      { ...profile, shieldClearance: 0.1, bayHeight: 6 },
      ...[NaN, Infinity, 0, -0.1, 2, '0.1', null].map((shieldClearance) => ({
        ...blank,
        shieldClearance,
      })),
      { ...blank, outline: [] },
      { ...blank, wells: [] },
      { ...blank, wells: null },
      { ...blank, wells: {} },
      { ...blank, ramp: { bend: 0.4, grade: 0.3 } },
      { ...blank, raisedStyle: 'missile.mml.s1.r3' },
      { ...blank, replacementTopInset: 1.2 },
      { ...blank, bayHeight: 6 },
      { ...blank, centerSeam: true },
      { ...blank, boreSlope: [0.1, 0] },
      { ...blank, maxSleeveDepth: 0.5 },
      {
        ...blank,
        boreLimits: [{ styles: ['missile.srm.s1.r2'], depths: [null, 0.1] }],
      },
      { ...profile, bayHeight: Infinity },
      { ...profile, bayHeight: '6' },
      { ...profile, bayHeight: 4 },
      { ...profile, bayHeight: 8.1 },
      { outline, bayHeight: 6 },
      null,
      {},
      {
        outline: [
          [1, 1],
          [1, 1],
          [0, 0],
        ],
      },
      {
        outline: [
          [-4, 2],
          [4, -2],
          [-4, -2],
          [4, 2],
        ],
      },
      { outline, wells: [{ x: 3.8, z: 1.9, radius: 0.25 }] },
      { outline, wells: [wells[0], wells[0]] },
      { outline, wells: [{ x: 0, z: 0, radius: Infinity }] },
    ]) {
      expect(validate(invalid)).toEqual([expect.stringMatching(/profile/)]);
    }
  });
  it.each(LEVELS)(
    'fills the whole measured plate, preserves its notch and puts every custom well on the lip at %s',
    (level) => {
      for (const styles of [
        [],
        [style('MML 3')],
        [style('LRM 20')],
        [style('Medium Laser')],
      ]) {
        const { weapons, supports } = seatHardware(seat, styles, level, SIZING);
        expect(weapons).toHaveLength(styles.length);
        const panel = [...supports, ...weapons.flat()];
        const bounds = groupBounds(panel, G.Upper);
        expect(bounds.lo[0]).toBeCloseTo(-4);
        expect(bounds.hi[0]).toBeCloseTo(4);
        expect(bounds.hi[2]).toBeCloseTo(2);
        expect(bounds.lo[1]).toBeLessThan(0);
        expect(bounds.hi[1]).toBeGreaterThanOrEqual(1.49);
        const points = panel.flatMap((s) =>
          Array.from({ length: s.positions.length / 3 }, (_, i) =>
            Array.from(s.positions.slice(i * 3, i * 3 + 3)),
          ),
        );
        expect(
          points.some(
            ([x, , z]) => Math.abs(x) < 1e-5 && Math.abs(z - 1.6) < 1e-5,
          ),
        ).toBe(true);
        // The table's tubes never shrink: the 20 of them overflow this small
        // bay past the notch by the lip of the corner tube, and nothing else.
        const notch = Math.max(...points.map(([x, , z]) => x + z));
        if (styles[0] === style('LRM 20')) {
          const { grid, diameter } = podCellGeometry(
            podFace,
            seat.emptyCover!.depth,
            styles[0],
            across,
            gunFactors(styles[0], SIZING).mouth,
          )!;
          const corner = Math.max(...grid.map(({ x, z }) => x + z));
          expect(notch).toBeCloseTo(corner + (Math.SQRT2 * diameter) / 2, 4);
        } else expect(notch).toBeLessThanOrEqual(5.0001);
        if (styles[0] === style('LRM 20')) {
          const front = points.filter(([, y]) => Math.abs(y - 1.5) < 1e-5);
          expect(
            Math.max(...front.map((p) => p[0])) -
              Math.min(...front.map((p) => p[0])),
          ).toBeGreaterThan(5);
        }
      }
    },
  );
});
