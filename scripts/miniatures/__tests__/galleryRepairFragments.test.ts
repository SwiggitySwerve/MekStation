/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import { moveShells } from '../gallery/moveShells';
import { repairFragments } from '../gallery/repairFragments';

function box(
  group: G,
  center: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const mesh = new BoxGeometry(...size).translate(...center);
  return {
    group,
    material,
    indices: new Uint32Array(mesh.getIndex()!.array),
    positions: new Float32Array(mesh.getAttribute('position').array),
    normals: new Float32Array(mesh.getAttribute('normal').array),
  };
}

const base = box(G.Lower, [0, 0, 2], [6, 4, 4]);
const chest = box(G.Upper, [0, 0, 8], [10, 5, 8]);

function fixture(left: boolean) {
  const sign = left ? -1 : 1;
  const side = left ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const arm = left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM;
  const forearm = left ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
  const hand = left ? S.LEFT_HAND : S.RIGHT_HAND;
  const limb = box(G.Upper, [7 * sign, 3.5, 6], [4, 8, 2]);
  const palm = box(G.Lower, [5.8 * sign, 7.25, 5.75], [2, 1.5, 1], M.Trim);
  const finger = box(G.Lower, [5 * sign, 8.05, 5.5], [0.8, 0.5, 0.5], M.Trim);
  // Simulate a converted print containing both a foot and a finger
  // in a single, indexed surface. Their colors and corners must survive.
  const mixed: IMiniatureSurface = {
    ...base,
    material: M.Weapon,
    positions: new Float32Array([...base.positions, ...finger.positions]),
    normals: new Float32Array([...base.normals, ...finger.normals]),
    indices: new Uint32Array([
      ...base.indices,
      ...finger.indices.map((i) => i + base.positions.length / 3),
    ]),
  };
  const body = [mixed, chest, limb, palm];
  const cuts: ISectionCut[] = [
    {
      section: side,
      group: G.Upper,
      mode: Mode.CLIP_AND_CAP,
      plane: { point: [3 * sign, 0, 0], normal: [sign, 0, 0] },
    },
    {
      section: arm,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [6 * sign, 0, 0], normal: [sign, 0, 0] },
    },
    ...[forearm, hand].map(
      (section, i): ISectionCut => ({
        section,
        group: G.Upper,
        mode: Mode.CLIP_AND_CAP,
        clipBounds: true,
        plane: { point: [0, i ? 6 : 3, 0], normal: [0, 1, 0] },
        bounds: { lo: [left ? -10 : 6, -1, 4], hi: [left ? -6 : 10, 10, 10] },
      }),
    ),
  ];
  return { body, cuts, arm, side, hand, forearm, palm, finger, limb };
}

/** Match each original face including paint, winding and corner normals. */
function faces(body: readonly IMiniatureSurface[]) {
  return body
    .flatMap((s) =>
      Array.from({ length: s.indices.length / 3 }, (_, t) => {
        const face = [];
        for (const v of s.indices.subarray(3 * t, 3 * t + 3)) {
          face.push(...s.positions.slice(3 * v, 3 * v + 3));
          face.push(...s.normals.slice(3 * v, 3 * v + 3));
        }
        return JSON.stringify([s.material, ...face]);
      }),
    )
    .sort();
}

describe('moving whole artist shells between motion groups', () => {
  it('leaves an unselected visor intact and compacts a mixed upper surface', () => {
    const knee = box(G.Upper, [3, 0, 3], [1, 1, 1]);
    const eye = box(G.Upper, [0, 2.5, 11], [1, 1, 1], M.Eye);
    const body = [base, ...merge([chest, knee]), eye];
    const before = surfaceDigest(body);
    const result = moveShells(body, G.Upper, [1])!;
    expect(result.triangles).toBe(12);
    expect(result.surfaces).toContain(eye);
    expect(result.surfaces).toContain(base);
    expect(result.moved).toHaveLength(1);
    expect(result.moved[0].group).toBe(G.Lower);
    expect(result.moved[0].positions.length).toBe(knee.positions.length);
    expect(result.original[0].group).toBe(G.Upper);
    expect(faces(result.original)).toEqual(faces([knee]));
    expect(faces(result.moved)).toEqual(faces([knee]));
    expect(faces(result.surfaces)).toEqual(faces(body));
    expect(surfaceDigest(body)).toBe(before);
    for (const ids of [[], [0, 1, 2], [1, 1], [2], [1, 9], [1, 2]])
      expect(moveShells(body, G.Upper, ids)).toBeUndefined();
  });

  it('keeps both motion groups populated and rejects a newly welded vertex', () => {
    const identical = { ...base, group: G.Upper };
    expect(moveShells([base, chest, identical], G.Upper, [1])).toBeUndefined();
    expect(moveShells([base, chest], G.Upper, [0])).toBeUndefined();
    expect(moveShells([chest, identical], G.Upper, [0])).toBeUndefined();
  });
});

describe('safe pose ownership for unsupported fingers', () => {
  it.each([true, false])(
    'extends a hanging hand down to the last finger, left=%s',
    (left) => {
      const { cuts, hand, forearm, arm, side } = fixture(left);
      const sign = left ? -1 : 1;
      const limb = box(G.Upper, [7 * sign, 0, 6], [2, 2, 6]);
      const finger = box(G.Lower, [7 * sign, 0, 2.9], [1, 1.6, 1.2], M.Trim);
      const body = [base, chest, limb, finger];
      const down = cuts.map(
        (c, i): ISectionCut =>
          i < 2
            ? c
            : {
                ...c,
                plane: { point: [0, 0, i === 2 ? 6 : 4], normal: [0, 0, -1] },
                bounds: {
                  lo: [left ? -10 : 6, -4, 3],
                  hi: [left ? -6 : 10, 4, 10],
                },
              },
      );
      const result = repairFragments(body, down, Config.BIPED);
      expect(result?.repairs).toEqual([
        { section: hand, shells: [1], triangles: 12 },
      ]);
      const bounded = { ...down[0], clipBounds: true, bounds: down[2].bounds };
      expect(
        repairFragments(body, [bounded, ...down.slice(1)], Config.BIPED)
          ?.repairs,
      ).toEqual(result?.repairs);
      expect(faces(result!.surfaces)).toEqual(faces(body));
      for (const c of result!.cuts.slice(2)) {
        expect(c.bounds!.lo[2]).toBeCloseTo(2.3);
        expect(c.bounds!.hi).toEqual(down[2].bounds!.hi);
      }
      for (const root of [side, arm, forearm, hand]) {
        const after = segmentBodySurfaces(
          result!.surfaces,
          sectionSubtree(root, Config.BIPED),
          result!.cuts,
        );
        expect(after.surfaces.some((s) => s.material === M.Trim)).toBe(false);
      }
      const nearby = box(G.Upper, [5.9 * sign, 3, 2.6], [0.6, 0.5, 0.5]);
      expect(
        repairFragments([...body, nearby], down, Config.BIPED),
      ).toBeUndefined();
      const unattached = box(G.Lower, [7 * sign, 0, 2.6], [0.1, 0.1, 0.1]);
      expect(
        repairFragments([...body, unattached], down, Config.BIPED),
      ).toBeUndefined();
      expect(
        repairFragments(body, [...down.slice(0, 3), cuts[3]], Config.BIPED),
      ).toBeUndefined();
    },
  );

  it.each([true, false])(
    'transfers one entire connected hand across paint boundaries, left=%s',
    (left) => {
      const { body, cuts, arm, side, hand, forearm } = fixture(left);
      const digest = surfaceDigest(body),
        before = JSON.stringify(cuts);
      const result = repairFragments(body, cuts, Config.BIPED);
      expect(result?.repairs).toEqual([
        { section: hand, shells: [1, 2], triangles: 24 },
      ]);
      const { surfaces, cuts: changed } = result!;
      expect(faces(surfaces)).toEqual(faces(body));
      expect(
        surfaces
          .filter((s) => s.group === G.Lower)
          .reduce((n, s) => n + s.indices.length, 0),
      ).toBe(36);
      expect(surfaceDigest(body)).toBe(digest);
      expect(JSON.stringify(cuts)).toBe(before);
      expect(changed[0]).toBe(cuts[0]);
      expect(changed[1]).toBe(cuts[1]);
      for (const c of changed.slice(2)) {
        const inward = left ? c.bounds!.hi[0] : c.bounds!.lo[0];
        expect(inward).toBeCloseTo(left ? -4.6 : 4.6, 5);
      }
      for (const root of [side, arm, forearm, hand]) {
        const after = segmentBodySurfaces(
          surfaces,
          sectionSubtree(root, Config.BIPED),
          changed,
        ).surfaces;
        expect(
          after.some(
            (s) =>
              s.group === G.Upper &&
              (s.material === M.Weapon || s.material === M.Trim) &&
              s.indices.length,
          ),
        ).toBe(false);
        expect(
          after.some((s) => s.group === G.Lower && s.indices.length === 36),
        ).toBe(true);
      }
    },
  );

  it('rejects unrelated armor or a previously untouched arm shell in the wider region', () => {
    const { body, cuts } = fixture(true);
    const unrelated = box(G.Upper, [-5.4, 5.3, 8], [0.3, 0.7, 1]);
    expect(
      repairFragments([...body, unrelated], cuts, Config.BIPED),
    ).toBeUndefined();
    // This part of the torso already reaches the old clip. Its centroid
    // leaves it behind after the whole arm is removed.
    const crossing = box(G.Upper, [-5.4, 5.3, 8], [2, 0.7, 1]);
    expect(
      repairFragments([...body, crossing], cuts, Config.BIPED),
    ).toBeUndefined();
    // This shell belongs to the arm by centroid. Its high tip lies in the
    // proposed extension but no triangle meets the original forearm box.
    const untouched = box(G.Upper, [-6.5, 0, 8], [3, 0.3, 0.5]);
    for (let i = 0; i < untouched.positions.length; i += 3) {
      untouched.positions[i + 1] += untouched.positions[i] + 8.6;
    }
    expect(
      repairFragments([...body, untouched], cuts, Config.BIPED),
    ).toBeUndefined();
  });

  it('refuses an inverted shoulder, a torso on the opposite side or an accidental weld', () => {
    const { body, cuts } = fixture(true);
    const displaced = (i: number, x: number) =>
      cuts.map(
        (cut, j): ISectionCut =>
          i === j ? { ...cut, plane: { ...cut.plane, point: [x, 0, 0] } } : cut,
      );
    expect(
      repairFragments(body, displaced(0, 1), Config.BIPED),
    ).toBeUndefined();
    expect(
      repairFragments(body, displaced(1, -2), Config.BIPED),
    ).toBeUndefined();
    // Its farthest corner is exactly the outer corner of the limb.
    const palm = box(G.Lower, [-7, 7, 5.5], [4, 1, 1], M.Trim);
    expect(
      repairFragments([...body.slice(0, -1), palm], cuts, Config.BIPED),
    ).toBeUndefined();
  });

  it('declines an ambiguous side, a missing hand cut, a leg or an intact source support', () => {
    const { body, cuts, palm } = fixture(true);
    expect(
      repairFragments(body, cuts.slice(0, -1), Config.BIPED),
    ).toBeUndefined();
    expect(repairFragments(body, cuts, Config.QUAD)).toBeUndefined();
    expect(
      repairFragments(body, [...cuts, cuts[3]], Config.BIPED),
    ).toBeUndefined();
    const overCenter = box(G.Lower, [-3, 7.25, 5.75], [8, 1.5, 1]);
    expect(
      repairFragments([...body.slice(0, -1), overCenter], cuts, Config.BIPED),
    ).toBeUndefined();
    const support = box(G.Upper, [-4.75, 7.7, 5.75], [0.6, 1, 1]);
    expect(
      repairFragments([...body, support], cuts, Config.BIPED),
    ).toBeUndefined();
    const foot: ISectionCut = {
      ...cuts[3],
      group: G.Lower,
      section: S.LEFT_FOOT,
      plane: { point: [0, 0, 6.4], normal: [0, 0, -1] },
      bounds: { lo: [-9, 5, 0], hi: [-3, 10, 10] },
    };
    expect(
      repairFragments(body, [...cuts, foot], Config.BIPED),
    ).toBeUndefined();
    expect(
      repairFragments(
        [...body.slice(0, -1), { ...palm, material: M.Eye }],
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });

  it('does not claim loose detail, a non-distal part or an intact rigid body', () => {
    const { body, cuts } = fixture(true);
    const loose = box(G.Lower, [-6, 9.5, 6], [1, 1, 1]);
    expect(
      repairFragments([base, chest, body[2], loose], cuts, Config.BIPED),
    ).toBeUndefined();
    const elbow = box(G.Lower, [-6, 4, 5], [1, 1, 1]);
    expect(
      repairFragments([base, chest, body[2], elbow], cuts, Config.BIPED),
    ).toBeUndefined();
    expect(
      repairFragments(
        body.map((s) => ({ ...s, group: G.Lower })),
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });
});

describe('fingers folded back inside the shoulder line', () => {
  function folded(sign: number, down: boolean) {
    const { cuts: standard, side, arm, forearm, hand } = fixture(sign < 0);
    const shoulder = box(G.Upper, [7 * sign, 0, 7], [5, 3, 4]);
    const link = box(G.Upper, [7.5 * sign, 3.5, 5.5], [2, 7.5, 3]);
    const palm = box(
      G.Upper,
      [6.3 * sign, 7.5, 3.9],
      [3.6, 2.4, 1.6],
      M.Weapon,
    );
    const knuckle = box(G.Lower, [4.9 * sign, 7.7, 3.25], [1, 1, 1], M.Trim);
    const finger = box(
      G.Lower,
      [4.2 * sign, 7.7, down ? 3.2 : 3.5],
      [1, 1, 1],
      M.Trim,
    );
    const cap = box(G.Upper, [4.2 * sign, 7.7, 4.5], [1, 1, 1], M.Trim);
    const body = [
      base,
      chest,
      shoulder,
      link,
      palm,
      knuckle,
      finger,
      ...(down ? [] : [cap]),
    ];
    const cuts: ISectionCut[] = standard.map((cut) => {
      if (!down || cut.section === side) return cut;
      if (cut.section === arm) return { ...cut, mode: Mode.CLIP_AND_CAP };
      return {
        ...cut,
        plane: {
          point: [0, 0, cut.section === hand ? 4.5 : 6.5],
          normal: [0, 0, -1],
        },
      };
    });
    return {
      body,
      cuts,
      side,
      arm,
      forearm,
      hand,
      shoulder,
      link,
      palm,
      knuckle,
      finger,
      cap,
    };
  }

  it.each([
    [-1, false],
    [1, true],
  ] as const)(
    'keeps the complete inward-reaching hand with its forearm, side=%i down=%s',
    (sign, down) => {
      const { body, cuts, hand, arm, side, forearm, shoulder, link } = folded(
        sign,
        down,
      );
      const before = surfaceDigest(body);
      const result = repairFragments(body, cuts, Config.BIPED);
      expect(result?.repairs).toEqual([
        { section: hand, shells: [1, 2], triangles: 24 },
      ]);
      expect(surfaceDigest(body)).toBe(before);
      expect(faces(result!.surfaces)).toEqual(faces(body));
      expect(result!.surfaces.filter((s) => s.group === G.Lower)).toEqual([
        base,
      ]);
      expect(result!.cuts[0]).toBe(cuts[0]);
      expect(result!.cuts[1]).toBe(cuts[1]);
      const lost = (root: S) =>
        segmentBodySurfaces(
          result!.surfaces,
          sectionSubtree(root, Config.BIPED),
          result!.cuts,
        ).surfaces;
      expect(faces(lost(hand))).toEqual(faces([base, chest, shoulder, link]));
      expect(faces(lost(forearm))).toEqual(faces([base, chest, shoulder]));
      for (const parent of [arm, side]) {
        const kept = lost(parent);
        expect(
          kept.some((s) => s.material === M.Trim || s.material === M.Weapon),
        ).toBe(false);
        expect(kept).toContain(base);
      }
      expect(
        repairFragments(result!.surfaces, result!.cuts, Config.BIPED),
      ).toBeUndefined();
    },
  );

  it.each([Mode.CLIP_AND_CAP, Mode.REMOVE_SHELLS])(
    'only releases an airborne finger above the knee from its old %s thigh selection',
    (mode) => {
      const { body, cuts, hand } = folded(1, true);
      const thigh: ISectionCut = {
        section: S.RIGHT_THIGH,
        group: G.Lower,
        mode,
        plane: { point: [0, 0, 3.4], normal: [0, 0, -1] },
        bounds: { lo: [0, -5, 0], hi: [8, 10, 4] },
        ...(mode === Mode.CLIP_AND_CAP ? { clipBounds: true } : {}),
      };
      const knee: ISectionCut = {
        ...thigh,
        section: S.RIGHT_SHIN,
        mode: Mode.CLIP_AND_CAP,
        clipBounds: true,
        plane: { point: [0, 0, 2], normal: [0, 0, -1] },
      };
      const result = repairFragments(
        body,
        [...cuts, thigh, knee],
        Config.BIPED,
      );
      expect(result?.repairs[0].section).toBe(hand);
      expect(faces(result!.surfaces)).toEqual(faces(body));
      const lost = segmentBodySurfaces(
        result!.surfaces,
        [thigh.section],
        result!.cuts,
      );
      expect(faces(lost.surfaces.filter((s) => s.group === G.Upper))).toEqual(
        faces(result!.surfaces.filter((s) => s.group === G.Upper)),
      );
      const raised = {
        ...knee,
        plane: { ...knee.plane, point: [0, 0, 3] as const },
      };
      expect(
        repairFragments(body, [...cuts, thigh, raised], Config.BIPED),
      ).toBeUndefined();
      expect(
        repairFragments(body, [...cuts, thigh], Config.BIPED),
      ).toBeUndefined();
    },
  );

  it('requires an exact opposing rim even when other fingers are free of the waist', () => {
    const { body, cap, cuts } = folded(-1, false);
    expect(moveShells(body, G.Lower, [1, 2])).toBeUndefined();
    expect(moveShells(body, G.Lower, [1, 2], 'arm-rim')).toBeUndefined();
    const shifted = {
      ...cap,
      positions: cap.positions.map((x, i) => (i % 3 ? x : x + 0.01)),
    };
    const reverse = { ...cap, indices: cap.indices.slice().reverse() };
    for (const replacement of [shifted, reverse]) {
      expect(
        repairFragments(
          [...body.slice(0, -1), replacement],
          cuts,
          Config.BIPED,
        ),
      ).toBeUndefined();
    }
  });

  it('rejects a loose internal detail, torso support, lower contact or a missing wrist', () => {
    const { body, cuts, knuckle } = folded(1, true);
    // The small box is inside the knuckle without touching its triangles.
    const island = box(G.Lower, [4.9, 7.7, 3.25], [0.05, 0.05, 0.05]);
    const bridge = box(G.Upper, [4.4, 4.1, 4.5], [1, 5.5, 1.5]);
    const brace = box(G.Lower, [6.9, 6, 2], [0.3, 1, 4]);
    for (const extra of [island, bridge, brace]) {
      expect(
        repairFragments([...body, extra], cuts, Config.BIPED),
      ).toBeUndefined();
    }
    expect(
      repairFragments(
        body,
        cuts.filter((_, i) => i !== 2),
        Config.BIPED,
      ),
    ).toBeUndefined();
    expect(
      repairFragments(
        body.map((s) => (s === knuckle ? { ...s, material: M.Eye } : s)),
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });
});

describe('fingertips on a hand reaching forward', () => {
  function forward(sign: number, split: boolean, reaching = false) {
    const { cuts: normal, side, arm, forearm, hand } = fixture(sign < 0);
    const shoulder = box(G.Upper, [7 * sign, 0, 8], [5, 3, 4]);
    const link = box(G.Upper, [7.5 * sign, 3, 5.3], [2, 8, 3.4]);
    const palm = box(G.Upper, [7 * sign, 7.5, 4], [2.8, 2, 1.3], M.Weapon);
    // On an extended arm the separate fingertips curl inside the shoulder.
    const x = (reaching ? 5.4 : 7.5) * sign;
    const digits = split
      ? [reaching ? 7.55 : 8, 8.75].flatMap((y) => [
          box(G.Lower, [x, y, 3.5], [1, 1, 1], M.Trim),
          box(G.Upper, [x, y, 4.5], [1, 1, 1], M.Trim),
        ])
      : [
          box(G.Lower, [5.8 * sign, 8, 3.25], [1, 1, 1], M.Trim),
          box(G.Lower, [5.15 * sign, 8.1, 3.35], [1, 1, 1], M.Trim),
        ];
    const body = [base, chest, shoulder, link, palm, ...digits];
    const cuts = normal.map((c): ISectionCut => {
      if (c.section === side) return c;
      if (c.section === arm)
        return split && !reaching ? { ...c, mode: Mode.CLIP_AND_CAP } : c;
      return {
        ...c,
        plane: reaching
          ? c.plane
          : {
              point: [0, 0, c.section === hand ? (split ? 3.9 : 4.8) : 6.5],
              normal: [0, 0, -1],
            },
        bounds: {
          lo: [sign < 0 ? -10 : 6, -4, 0],
          hi: [sign < 0 ? -6 : 10, 11, 12],
        },
      };
    });
    return { body, cuts, side, arm, forearm, hand, shoulder, link, palm };
  }

  it.each([
    [-1, false, false],
    [1, true, false],
    [-1, true, true],
    [1, true, true],
  ] as const)(
    'takes all fingertips and only the palm on hand loss, side=%i split=%s reaching=%s',
    (sign, split, reaching) => {
      const { body, cuts, side, arm, forearm, hand, shoulder, link } = forward(
        sign,
        split,
        reaching,
      );
      const before = surfaceDigest(body);
      const result = repairFragments(body, cuts, Config.BIPED);
      expect(result?.repairs).toEqual([
        { section: hand, shells: [1, 2], triangles: 24 },
      ]);
      expect(surfaceDigest(body)).toBe(before);
      expect(faces(result!.surfaces)).toEqual(faces(body));
      for (let i = 0; i < 3; i++) expect(result!.cuts[i]).toBe(cuts[i]);
      const lost = (root: S) =>
        segmentBodySurfaces(
          result!.surfaces,
          sectionSubtree(root, Config.BIPED),
          result!.cuts,
        );
      expect(lost(hand).capTriangles).toBe(0);
      expect(faces(lost(hand).surfaces)).toEqual(
        faces([base, chest, shoulder, link]),
      );
      for (const root of [forearm, arm, side]) {
        const kept = lost(root).surfaces;
        expect(
          kept.some((s) => s.material === M.Trim || s.material === M.Weapon),
        ).toBe(false);
        expect(kept).toContain(base);
      }
      expect(
        repairFragments(result!.surfaces, result!.cuts, Config.BIPED),
      ).toBeUndefined();
    },
  );

  it('requires every separated tip to meet one palm past the wrist at an exact paired seam', () => {
    const { body, cuts, hand } = forward(1, true, true);
    // This tip still has an exact matching cap but no contact with the palm.
    const away = body.slice(-2).map((s) => ({
      ...s,
      positions: s.positions.map((x, i) => (i % 3 === 1 ? x + 1.5 : x)),
    }));
    const cap = body.at(-1)!;
    const shifted = {
      ...cap,
      positions: cap.positions.map((x, i) => (i % 3 === 0 ? x + 0.01 : x)),
    };
    for (const invalid of [
      [...body.slice(0, -2), ...away],
      [...body.slice(0, -1), shifted],
    ]) {
      expect(repairFragments(invalid, cuts, Config.BIPED)).toBeUndefined();
    }
    const across = cuts.map(
      (c): ISectionCut =>
        c.section === hand
          ? { ...c, plane: { ...c.plane, point: [0, 7.5, 0] } }
          : c,
    );
    expect(repairFragments(body, across, Config.BIPED)).toBeUndefined();
  });

  it('preserves an angled whole-arm selection only if every parent still takes both tips', () => {
    const { body, cuts, arm, hand, forearm, side, shoulder, link } = forward(
      1,
      true,
      true,
    );
    const whole = cuts.map((c): ISectionCut => {
      if (c.section === side) return c;
      if (c.section === arm)
        return { ...c, plane: { ...c.plane, normal: [0.96, 0.28, 0] } };
      return {
        section: c.section,
        group: G.Upper,
        mode: Mode.REMOVE_SHELLS,
        plane: { point: [6, c.section === hand ? 6 : 2, 0], normal: [0, 1, 0] },
        bounds: { lo: [4, -4, 0], hi: [10, 11, 12] },
      };
    });
    const result = repairFragments(body, whole, Config.BIPED);
    expect(result?.repairs).toEqual([
      { section: hand, shells: [1, 2], triangles: 24 },
    ]);
    expect(result!.cuts).toEqual(whole);
    expect(faces(result!.surfaces)).toEqual(faces(body));
    for (const root of [hand, forearm, arm]) {
      const lost = segmentBodySurfaces(result!.surfaces, [root], whole);
      const kept =
        root === hand ? [shoulder, link] : root === forearm ? [shoulder] : [];
      expect(faces(lost.surfaces)).toEqual(faces([base, chest, ...kept]));
    }
    // Descendant removals could conceal that the arm by itself missed a tip.
    const missesTip = whole.map(
      (c): ISectionCut =>
        c.section === arm
          ? { ...c, plane: { ...c.plane, normal: [1, 0, 0] } }
          : c,
    );
    expect(repairFragments(body, missesTip, Config.BIPED)).toBeUndefined();
  });

  it('rejects a separate shell within the hand, an isolated fingertip, a torso brace or a partial seam', () => {
    const { body, cuts } = forward(-1, false);
    // The new whole-shell bounds would also take this floating detail.
    const panel = box(G.Upper, [-7, 7.7, 4], [0.1, 0.1, 0.1]);
    const island = box(G.Lower, [-5.15, 8.1, 3.35], [0.1, 0.1, 0.1]);
    const brace = box(G.Upper, [-5, 4, 4], [3, 8, 1]);
    for (const extra of [panel, island, brace]) {
      expect(
        repairFragments([...body, extra], cuts, Config.BIPED),
      ).toBeUndefined();
    }
    const split = forward(1, true);
    const cap = split.body.at(-1)!;
    const reversed = { ...cap, indices: cap.indices.slice().reverse() };
    expect(
      repairFragments(
        [...split.body.slice(0, -1), reversed],
        split.cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });
  it('requires a bounded arm clip to enclose the entire rejoined palm', () => {
    const { body, cuts, hand, arm } = forward(1, true);
    const bounded = (end: number, clipBounds = true) =>
      cuts.map(
        (c): ISectionCut =>
          c.section === arm
            ? {
                ...c,
                clipBounds,
                bounds: { lo: [-10, -4, 0], hi: [10, end, 12] },
              }
            : c,
      );
    expect(
      repairFragments(body, bounded(11), Config.BIPED)?.repairs[0].section,
    ).toBe(hand);
    expect(repairFragments(body, bounded(8), Config.BIPED)).toBeUndefined();
    expect(
      repairFragments(body, bounded(11, false), Config.BIPED),
    ).toBeUndefined();
  });
});

describe('whole lateral details split at the waist', () => {
  function lateral(left: boolean) {
    const sign = left ? -1 : 1;
    const { cuts, side, arm, limb } = fixture(left);
    const plate = box(G.Lower, [4 * sign, 4, 3.5], [1, 1, 1], M.Trim);
    const support = box(G.Upper, [4 * sign, 4, 5], [1, 1, 2]);
    const shoulder: ISectionCut = { ...cuts[1], mode: Mode.CLIP_AND_CAP };
    const opposite: ISectionCut = {
      ...cuts[1],
      section: left ? S.RIGHT_UPPER_ARM : S.LEFT_UPPER_ARM,
      plane: { point: [-6 * sign, 0, 0], normal: [-sign, 0, 0] },
    };
    const other = box(G.Upper, [-7 * sign, 3.5, 6], [4, 8, 2]);
    return {
      body: [base, chest, limb, other, support, plate],
      plate,
      support,
      side,
      arm,
      cuts: [cuts[0], shoulder, ...cuts.slice(2), opposite],
    };
  }

  it.each([true, false])(
    'follows only its torso when the original rim matches, left=%s',
    (left) => {
      const { body, cuts, side, arm } = lateral(left);
      expect(moveShells(body, G.Lower, [1])).toBeUndefined();
      const result = repairFragments(body, cuts, Config.BIPED);
      expect(result?.repairs).toEqual([
        { section: side, shells: [1], triangles: 12 },
      ]);
      expect(result!.cuts).toBe(cuts);
      expect(faces(result!.surfaces)).toEqual(faces(body));
      for (const root of [side, arm, cuts[4].section]) {
        const after = segmentBodySurfaces(
          result!.surfaces,
          sectionSubtree(root, Config.BIPED),
          cuts,
        ).surfaces;
        expect(after.some((s) => s.material === M.Trim)).toBe(root !== side);
      }
    },
  );

  it('takes two supported details together and refuses a partial rim, an arm crossing or protected paint', () => {
    const { body, cuts, plate } = lateral(false);
    const other = box(G.Lower, [4, -4, 3.5], [1, 1, 1], M.Trim);
    const support = box(G.Upper, [4, -4, 5], [1, 1, 2]);
    const result = repairFragments(
      [...body, other, support],
      cuts,
      Config.BIPED,
    );
    expect(result?.repairs.flatMap((r) => r.shells)).toEqual([1, 2]);
    const incomplete = box(G.Upper, [4.25, 4, 5], [1.5, 1, 2]);
    expect(
      repairFragments(
        [...body.slice(0, -2), incomplete, plate],
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
    const crossing = {
      ...cuts[1],
      plane: { ...cuts[1].plane, point: [4, 0, 0] as const },
    };
    expect(
      repairFragments(
        body,
        [cuts[0], crossing, ...cuts.slice(2)],
        Config.BIPED,
      ),
    ).toBeUndefined();
    expect(
      repairFragments(
        [...body.slice(0, -1), { ...plate, material: M.Helmet }],
        cuts,
        Config.BIPED,
      ),
    ).toBeUndefined();
  });

  it('repairs mirrored flank details only when each follows its own original torso', () => {
    const left = lateral(true),
      right = lateral(false);
    const body = [...left.body, right.support, right.plate];
    const cuts = [...left.cuts.slice(0, 2), ...right.cuts.slice(0, 2)];
    const result = repairFragments(body, cuts, Config.BIPED);
    expect(result?.repairs).toEqual([
      { section: S.LEFT_TORSO, shells: [1], triangles: 12 },
      { section: S.RIGHT_TORSO, shells: [2], triangles: 12 },
    ]);
    expect(faces(result!.surfaces)).toEqual(faces(body));
    for (const side of [left, right]) {
      const after = segmentBodySurfaces(
        result!.surfaces,
        sectionSubtree(side.side, Config.BIPED),
        cuts,
      );
      const remaining = after.surfaces.filter((s) => s.material === M.Trim);
      expect(faces(remaining)).toEqual(
        faces([side === left ? right.plate : left.plate]),
      );
    }
    expect(
      repairFragments(body, cuts.slice(0, -1), Config.BIPED),
    ).toBeUndefined();
  });

  it('matches a single outboard shoulder only if the original selector consumes the entire attachment', () => {
    const { body, cuts, arm } = lateral(false);
    const panel = box(G.Lower, [7, -4, 3.5], [1, 1, 1], M.Trim);
    const support = box(G.Upper, [7, -4, 5], [1, 1, 2]);
    const whole = { ...cuts[1], mode: Mode.REMOVE_SHELLS };
    const model = [...body.slice(0, -2), support, panel];
    const shoulderCuts = [cuts[0], whole, cuts[4]];
    const result = repairFragments(model, shoulderCuts, Config.BIPED);
    expect(result?.repairs).toEqual([
      { section: arm, shells: [1], triangles: 12 },
    ]);
    expect(faces(result!.surfaces)).toEqual(faces(model));
    expect(
      segmentBodySurfaces(result!.surfaces, [arm], [whole]).surfaces.some(
        (s) => s.material === M.Trim,
      ),
    ).toBe(false);
    expect(
      repairFragments(model, [...shoulderCuts, cuts[2]], Config.BIPED),
    ).toBeUndefined();
  });
});
