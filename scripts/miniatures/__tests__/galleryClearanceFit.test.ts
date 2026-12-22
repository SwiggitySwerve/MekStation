/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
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
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import {
  clusterScale,
  housingLip,
  refineGunClearance,
} from '../gallery/clearanceFit';
import { HEEL_INSET } from '../gallery/seats';
import { createClearanceCheck } from '../gallery/verifyClearance';

const frame = {
  origin: [-13, 8, 32],
  scale: 1.6,
  forward: [0, 0.8, 0.6],
  up: [0, -0.6, 0.8],
} as const;
const seat: ISeatHardpoint = {
  id: 'arm',
  group: G.Upper,
  location: L.LEFT_ARM,
  section: SectionId.LEFT_FOREARM,
  facing: HardpointFacing.FRONT,
  anchor: { kind: HardpointAnchorKind.SEAT, seatId: 'arm', rest: frame },
  barrelFit: { width: 2, height: 2, front: 1 },
};

function neighbor(
  x: number,
  y: number,
  z: number,
  scale = frame.scale as number,
): ISeatHardpoint {
  const origin = applyFrame(frame, [
    x,
    HEEL_INSET + y - (HEEL_INSET * scale) / frame.scale,
    z,
  ]);
  return {
    ...seat,
    id: 'other',
    anchor: {
      ...seat.anchor,
      seatId: 'other',
      rest: { ...frame, origin, scale },
    },
    barrelFit: {
      width: (2 * frame.scale) / scale,
      height: (2 * frame.scale) / scale,
      front: 1,
    },
  };
}

function surface(geo: BufferGeometry, material = M.Weapon): IMiniatureSurface {
  const mesh = {
    group: G.Upper,
    material,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
  return transformByFrame([mesh], frame)[0];
}

function housing(depth = 1.24, material = M.Weapon, fraction = 1, bore = 0.54) {
  const shape = [
    [0, 0],
    [1.25, 0],
    [1.25, depth],
    [bore, depth],
    [bore, HEEL_INSET],
    [0, HEEL_INSET],
  ];
  return surface(
    new LatheGeometry(
      shape.map(([r, y]) => new Vector2(r, y)),
      32,
      0,
      2 * Math.PI * fraction,
    ),
    material,
  );
}

describe('calibrating clearance on real support planes', () => {
  it('keeps a recessed muzzle at the measured depth by fitting its obstructed style inside the collar', () => {
    const table: GalleryTable = {
      version: 1,
      chassisId: 'recessed',
      configuration: MechConfiguration.BIPED,
      source: ChassisSource.GALLERY_CANDIDATE,
      joints: [],
      sections: [seat.section],
      hardpoints: [seat],
    };
    const loadouts = [
      [
        {
          instanceId: 'pulse',
          name: 'Large Pulse Laser',
          equipmentId: 'large-pulse-laser',
          location: seat.location,
        },
      ],
      [],
    ];
    const trial = (
      bore: number,
      depth: number,
      reject?: 'stock' | 'section',
    ) => {
      const body = [housing(depth, M.Weapon, 1, bore)];
      const { inspect } = createClearanceCheck(body, MountLevel.Board);
      const check = (t: GalleryTable) => [
        ...inspect({ seat: t.hardpoints[0], styles: ['pulse.s3'] }).issues,
      ];
      const issues = [check(table), []];
      expect(issues).toEqual([['blocked:arm[0]'], []]);
      return refineGunClearance(
        { table, issues, moved: [], sectionIssues: [] },
        loadouts,
        {
          checkLoadout: (rows, t) =>
            rows.length
              ? check(t)
              : reject === 'stock' && t.hardpoints[0].barrelFit?.housingScale
                ? ['floating:other[0]']
                : [],
          checkSections: (t) =>
            reject === 'section' && t.hardpoints[0].barrelFit?.housingScale
              ? ['unsupported:arm']
              : [],
        },
        body,
        MountLevel.Board,
      );
    };
    const fitted = trial(0.29, 1.24);
    const gun = fitted.table.hardpoints[0];
    expect(fitted.issues).toEqual([[], []]);
    expect(gun.anchor).toBe(seat.anchor);
    expect(gun.barrelFit).toMatchObject({
      ...seat.barrelFit,
      housingStyles: ['pulse.s3'],
    });
    expect(gun.barrelFit?.housingScale).toBeGreaterThan(0.8);
    expect(gun.barrelFit?.housingScale).toBeLessThan(1);
    expect(gun.barrelFit?.rim).toBeUndefined();
    // A change of one hundredth of a percent should take the outermost
    // sample back into the shell. Avoid undersizing the fitted weapon.
    const wider = {
      ...gun,
      barrelFit: {
        ...gun.barrelFit!,
        housingScale: gun.barrelFit!.housingScale! + 0.0001,
      },
    };
    const { inspect } = createClearanceCheck(
      [housing(1.24, M.Weapon, 1, 0.29)],
      MountLevel.Board,
    );
    expect(inspect({ seat: wider, styles: ['pulse.s3'] }).issues).toContain(
      'blocked:arm[0]',
    );
    for (const fit of [
      trial(0.2, 1.24),
      trial(0.29, 1.02),
      trial(0.29, 1.24, 'stock'),
      trial(0.29, 1.24, 'section'),
    ]) {
      expect(fit.issues).toEqual([[], []]);
      const barrel = fit.table.hardpoints[0].barrelFit;
      expect(barrel?.housingScale).toBeUndefined();
      expect(barrel?.rim?.styles).toEqual(['pulse.s3']);
    }
  });
  it('fits a measured housing above the waist on a twist without moving its muzzle or adding a new failure', () => {
    const cannon = {
      ...seat,
      location: L.RIGHT_TORSO,
      section: SectionId.RIGHT_TORSO,
      anchor: {
        ...seat.anchor,
        rest: {
          ...frame,
          origin: [10, 5, 8] as const,
          forward: [-0.6, 0.8, 0] as const,
          up: [0, 0, 1] as const,
          scale: 2,
        },
      },
    };
    const table: GalleryTable = {
      version: 1,
      chassisId: 'turret',
      configuration: MechConfiguration.QUAD,
      source: ChassisSource.GALLERY_CANDIDATE,
      joints: [],
      sections: [SectionId.RIGHT_TORSO],
      hardpoints: [cannon],
    };
    const twist = ['twist:arm@-2'];
    const fit = { table, issues: [twist, []], moved: [], sectionIssues: [] };
    const tryFit = (
      waist: number,
      other = false,
      damage = false,
      initial = fit,
    ) => {
      const box = new BoxGeometry(10, 10, waist).translate(0, 0, waist / 2);
      const lower = {
        ...surface(box),
        group: G.Lower,
        positions: Float32Array.from(box.getAttribute('position').array),
      };
      const rows = [[], []];
      return refineGunClearance(
        initial,
        rows,
        {
          checkLoadout: (row, t) =>
            row === rows[1]
              ? other
                ? ['blocked:arm[0]']
                : []
              : 8 - 2 * (t.hardpoints[0].barrelFit?.housingScale ?? 1) > waist
                ? []
                : twist,
          checkSections: () => (damage ? ['unsupported:arm'] : []),
        },
        [lower],
        MountLevel.Board,
      );
    };
    const clear = tryFit(6.4);
    expect(clear.issues).toEqual([[], []]);
    expect(clear.table.hardpoints[0].anchor).toBe(cannon.anchor);
    expect(clear.table.hardpoints[0].barrelFit).toMatchObject({
      ...seat.barrelFit,
    });
    expect(clear.table.hardpoints[0].barrelFit?.housingScale).toBeCloseTo(
      0.8,
      4,
    );
    expect(tryFit(6.4, true)).toBe(fit);
    expect(tryFit(6.4, false, true)).toBe(fit);
    expect(tryFit(6.7)).toBe(fit);
    expect(tryFit(5.6)).toBe(fit);
    const inferred = {
      ...fit,
      table: {
        ...table,
        hardpoints: [
          {
            ...cannon,
            barrelFit: { ...cannon.barrelFit!, estimated: true as const },
          },
        ],
      },
    };
    expect(tryFit(6.4, false, false, inferred)).toBe(inferred);
  });
  it('recognizes a complete lip outside an open bore on its own tilted shell', () => {
    const lip = housingLip([housing()], seat)?.front;
    expect(lip).toBeGreaterThan(1.24);
    expect(lip).toBeLessThan(1.28);
  });
  it('follows a bevel to the exact barrel radius without searching beyond it', () => {
    const rim = (radius: number) =>
      housingLip([housing(1.24, M.Weapon, 1, radius)], seat);
    expect(rim(0.98)?.front).toBeCloseTo(1.252, 3);
    expect(rim(1.02)).toBeUndefined();
  });
  it('follows the crest of a thin bevel near the outer edge of the measured tube', () => {
    const ring = [
      [0, 0],
      [1.05, 0],
      [1.05, 1.05],
      [0.95, 1.3],
      [0.92, 1.3],
      [0.92, HEEL_INSET],
      [0, HEEL_INSET],
    ];
    const rim = surface(
      new LatheGeometry(
        ring.map(([r, y]) => new Vector2(r, y)),
        32,
      ),
    );
    expect(housingLip([rim], seat)?.front).toBeCloseTo(1.312, 3);
  });
  it('keeps obstructions, other motion groups, unsupported rings and deep walls unresolved', () => {
    const block = surface(
      new BoxGeometry(0.35, 0.15, 0.35).translate(0, 1.2, 0),
    );
    const separate = surface(new BoxGeometry(1, 0.1, 1).translate(0, 0.6, 0));
    for (const body of [
      [block],
      [housing(), block],
      [housing(), separate],
      [housing(2)],
      [housing(1.24, M.Helmet)],
      [housing(1.24, M.Weapon, 0.7)],
      [{ ...housing(), group: G.Lower }],
    ])
      expect(housingLip(body, seat)).toBeUndefined();
    const guess = {
      ...seat,
      barrelFit: { ...seat.barrelFit!, estimated: true as const },
    };
    expect(housingLip([housing()], guess)).toBeUndefined();
  });
  it('rejects a single crest sample on unrelated armor while the bore stays open', () => {
    const rail = surface(
      new BoxGeometry(0.31, 0.06, 0.17).translate(0.86, 1.35, 0),
      M.Armor,
    );
    expect(housingLip([housing(), rail], seat)).toBeUndefined();
  });
  it('uses the limiting transverse spacing of neighboring parallel gun plugs, independent of scale', () => {
    const a = neighbor(1.6, 0, 0.3, 0.7);
    const b = neighbor(0.1, 0, -1.7, 2.9);
    expect(clusterScale(seat, [a, b])).toBeCloseTo(0.8, 6);
    expect(clusterScale(seat, [b, a])).toBeCloseTo(0.8, 6);
    expect(clusterScale(seat, [b])).toBeCloseTo(0.85, 6);
  });
  it('keeps adjacent measured housings disjoint after Float32 rounding without changing their bores', () => {
    const pair = [seat, neighbor(1.875, 0, 0)];
    const table: GalleryTable = {
      version: 1,
      chassisId: 'artist',
      configuration: MechConfiguration.BIPED,
      source: ChassisSource.GALLERY_CANDIDATE,
      joints: [],
      sections: [SectionId.LEFT_FOREARM],
      hardpoints: pair,
    };
    const collision = ['collision:arm[0]/other[0]'];
    const contact = (s: ISeatHardpoint, sign: number) =>
      Math.fround(
        s.anchor.rest.origin[0] +
          sign * frame.scale * (s.barrelFit!.housingScale ?? 1),
      );
    const verifier = {
      checkLoadout: (_: unknown, t: GalleryTable) =>
        contact(t.hardpoints[0], 1) < contact(t.hardpoints[1], -1)
          ? []
          : collision,
      checkSections: () => [],
    };
    const fit = refineGunClearance(
      { table, issues: [collision], moved: [], sectionIssues: [] },
      [[]],
      verifier,
      [],
      MountLevel.Board,
    );
    expect(fit.issues).toEqual([[]]);
    for (const [i, s] of fit.table.hardpoints.entries()) {
      expect(s.anchor).toBe(pair[i].anchor);
      expect(s.barrelFit!.housingScale).toBeLessThan(0.9375);
      expect(s.barrelFit!.housingScale).toBeGreaterThan(0.93748);
    }
  });
  it('fits a raised gun housing on tilted, separated bores for the stock guns of that tied pair', () => {
    const small = {
      ...neighbor(0, 0, 1.48),
      barrelFit: { width: 0.9, height: 0.9, front: 1 },
    };
    const table: GalleryTable = {
      version: 1,
      chassisId: 'tilted',
      configuration: MechConfiguration.BIPED,
      source: ChassisSource.GALLERY_CANDIDATE,
      joints: [],
      sections: [seat.section],
      hardpoints: [seat, small],
    };
    expect(clusterScale(seat, [small])).toBe(1);
    const collision = ['collision:other[0]/arm[0]'];
    const fit = {
      table,
      issues: [collision, []],
      moved: [],
      sectionIssues: [],
    };
    const rows = ['AC/5', 'AC/2'].map((name) => ({
      instanceId: name,
      name,
      equipmentId: name,
      location: seat.location,
    }));
    const trial = (mounts = rows, unsupported = false) =>
      refineGunClearance(
        fit,
        [mounts, []],
        {
          checkLoadout: (row, t) =>
            row.length && (t.hardpoints[0].barrelFit!.housingScale ?? 1) > 0.99
              ? collision
              : [],
          checkSections: () => (unsupported ? ['unsupported:arm'] : []),
        },
        [],
        MountLevel.Board,
      );
    const clear = trial();
    expect(clear.issues).toEqual([[], []]);
    const [lower, upper] = clear.table.hardpoints;
    expect(upper).toBe(small);
    expect(lower.anchor).toBe(seat.anchor);
    expect(lower.barrelFit).toMatchObject({
      ...seat.barrelFit,
      // The AC/2 sits in the small bore; the bore rule could move it here.
      housingStyles: ['autocannon.s1.r2', 'autocannon.s1.r5'],
    });
    expect(lower.barrelFit!.housingScale).toBeGreaterThan(0.98);
    expect(lower.barrelFit!.housingScale).toBeLessThan(0.99);
    expect(trial(rows, true)).toBe(fit);
    expect(trial([...rows, { ...rows[0], instanceId: 'extra' }])).toBe(fit);
    expect(trial(rows.slice(0, 1))).toBe(fit);
  });
  it('does not resize guns on unrelated, staggered, oblique or ambiguous sockets', () => {
    const other = neighbor(1.55, 0, 0);
    const oblique = {
      ...other,
      anchor: {
        ...other.anchor,
        rest: {
          ...other.anchor.rest,
          forward: [0, 1, 0] as const,
          up: [0, 0, 1] as const,
        },
      },
    };
    for (const invalid of [
      seat,
      neighbor(0.1, 0, 0.1),
      neighbor(3, 0, 0),
      neighbor(1.6, 0.5, 0),
      { ...other, group: G.Lower },
      { ...other, section: SectionId.LEFT_HAND },
      { ...other, location: L.RIGHT_ARM },
      { ...other, facing: HardpointFacing.REAR },
      oblique,
      {
        ...other,
        barrelFit: { ...other.barrelFit!, estimated: true as const },
      },
    ]) {
      expect(clusterScale(seat, [invalid])).toBe(1);
    }
  });
});
