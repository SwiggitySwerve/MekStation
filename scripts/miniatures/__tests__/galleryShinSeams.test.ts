/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { retryStride } from '../gallery/cutsStride';
import {
  createSectionGeometryCheck,
  closedCascade,
} from '../gallery/verifySections';

function box(
  at: FrameVec3,
  size: FrameVec3,
  open = false,
  rings = 1,
): IMiniatureSurface {
  const shape = new BoxGeometry(...size, 1, 1, rings)
    .translate(...at)
    .toNonIndexed();
  const start = open ? 6 : 0;
  const count = shape.getAttribute('position').count - start;
  return {
    group: G.Lower,
    material: M.Armor,
    positions: new Float32Array(shape.getAttribute('position').array).slice(
      3 * start,
    ),
    normals: new Float32Array(shape.getAttribute('normal').array).slice(
      3 * start,
    ),
    indices: Uint32Array.from({ length: count }, (_, i) => i),
  };
}

function fixture(type: C, side: number, fork = false) {
  const chains = legChainsForConfiguration(type);
  const quad = chains.length === 4;
  const target = chains[quad ? (side < 0 ? 2 : 3) : side < 0 ? 0 : 1];
  const body: IMiniatureSurface[] = [
    { ...box([0, 0, 30], [12, 12, 15]), group: G.Upper },
    box([0, 0, 21.5], [12, 16, 5]),
  ];
  const cuts: ISectionCut[] = [];
  const distal: IMiniatureSurface[] = [];
  const struts: IMiniatureSurface[] = [];
  for (const [i, l] of chains.entries()) {
    const sg = i % 2 ? 1 : -1,
      front = i < 2 ? 1 : -1;
    const x = sg * 6,
      y = quad ? front * 8 : sg * 4;
    const bounds = {
      lo: [sg < 0 ? -12 : 0, quad && front > 0 ? 0 : -15, 0] as const,
      hi: [sg < 0 ? 0 : 12, quad && front < 0 ? 0 : 15, 24] as const,
    };
    const cut = (section: typeof l.shin, z: number): ISectionCut => ({
      section,
      group: G.Lower,
      bounds,
      ...(section === l.thigh || (!quad && l !== target && section === l.shin)
        ? { mode: Mode.REMOVE_SHELLS }
        : { mode: Mode.CLIP_AND_CAP, clipBounds: true }),
      plane: { point: [0, 0, z], normal: [0, 0, -1] },
    });
    cuts.push(
      cut(l.thigh, fork ? 16.5 : quad ? 15 : 18),
      cut(l.shin, quad ? 10 : 14),
      cut(l.foot, 3),
    );
    if (fork && l === target) {
      // A pair of brackets connects the same calf to a common hip housing.
      body.push(box([x, y, 21.5], [7, 5, 5]));
      // A central belly plate has its center just inside this quadrant.
      body.push(box([0.75 * sg, -1.5, 19], [2, 3, 2]));
      for (const d of [-1, 1])
        struts.push(box([x + 2.5 * d, y, 17], [1.5, 4, 15]));
      body.push(...struts);
    } else body.push(box([x, y, 17], [4, 5, 10]));
    const shoe = box([x, y, 2.5], [7, 8, 5]);
    if (l !== target) {
      body.push(box([x, y, 10], [6, 6, 12]), shoe);
      continue;
    }
    if (!quad) {
      // A knee guard rests on the thigh. The calf reaches past the center
      // plane and has an open side, so no horizontal cut can close it.
      body.push(box([sg * 7.75, y + 1, 14.25], [2, 4, 8]));
      if (side > 0) body.push(box([x, y + 2.5, 12.75], [3, 2, 6.5]));
      distal.push(box([sg * 4, y, 10], [9, 6, 12], true), shoe);
    } else {
      // Two open flanges on the same shank. A level cut will hit one or
      // the other throughout the joint's range of motion.
      const shank = box([x, y, 10], [6, 6, 12], false, 2);
      const flange = (d: number): IMiniatureSurface => ({
        ...shank,
        material: M.Trim,
        positions: new Float32Array([
          x + d * 3,
          y + 3,
          10,
          x + d * 3,
          y + 3.5,
          10 + d * 1.5,
          x + d * 2.8,
          y + 3.5,
          10 - d * 0.1,
        ]),
        normals: new Float32Array([1, 0, 0, 1, 0, 0, 1, 0, 0]),
        indices: new Uint32Array([0, 1, 2]),
      });
      distal.push(shank, flange(-1), flange(1), shoe);
    }
    body.push(...distal);
  }
  const by = (id: typeof target.shin) => cuts.find((c) => c.section === id)!;
  const thigh = by(target.thigh),
    shin = by(target.shin),
    foot = by(target.foot);
  const solve = (source = body, check = createSectionGeometryCheck(source)) =>
    retryStride(source, chains, cuts, 0.4, check, (c) => c);
  return { body, cuts, thigh, shin, foot, distal, solve, struts };
}
it.each([-1, 1])(
  'distinguishes a calf on paired struts from the complete leg on side %s',
  (side) => {
    const { body, cuts, thigh, shin, distal, solve, struts } = fixture(
      C.QUADVEE,
      side,
      true,
    );
    const check = createSectionGeometryCheck(body);
    expect(cuts.flatMap(check)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const result = solve();
    expect(result.flatMap(check)).toEqual([]);
    for (const root of [thigh, shin]) {
      const fixed = result.find((c) => c.section === root.section)!;
      expect(fixed.mode).toBe(Mode.REMOVE_SHELLS);
      expect(closedCascade(body, result, fixed, C.QUADVEE)).toBe(true);
      const lost = segmentBodySurfaces(
        body,
        sectionSubtree(root.section, C.QUADVEE),
        result,
      );
      const kept = body.filter(
        (s) => !distal.includes(s) && (root === shin || !struts.includes(s)),
      );
      expect(surfaceDigest(lost.surfaces)).toBe(surfaceDigest(kept));
    }
    const one = body.filter((s) => s !== struts[1]);
    expect(solve(one)).toEqual(cuts);
    const dangling = box([6 * side + 2.5, -9.8, 17], [1.6, 1, 2]);
    expect(solve([...body, dangling])).toEqual(cuts);
  },
);
it.each([-1, 1])(
  'follows the whole independent calf across the center on side %s without taking the knee guard',
  (side) => {
    const { body, cuts, thigh, shin, foot, distal, solve } = fixture(
      C.BIPED,
      side,
    );
    const check = createSectionGeometryCheck(body);
    expect(cuts.flatMap(check)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const before = surfaceDigest(body);
    const result = solve();
    const fixed = result.find((c) => c.section === shin.section)!;
    expect(fixed.mode).toBe(Mode.REMOVE_SHELLS);
    expect(fixed.clipBounds).toBeUndefined();
    expect(result.filter((c) => c !== fixed)).toEqual(
      cuts.filter((c) => c !== shin),
    );
    expect(result.flatMap(check)).toEqual([]);
    for (const c of [thigh, fixed, foot])
      expect(closedCascade(body, result, c)).toBe(true);
    const damage = segmentBodySurfaces(
      body,
      sectionSubtree(shin.section),
      result,
    );
    expect(surfaceDigest(damage.surfaces)).toEqual(
      surfaceDigest(body.filter((s) => !distal.includes(s))),
    );
    expect(surfaceDigest(body)).toBe(before);
  },
);
it.each([C.QUAD, C.QUADVEE])(
  'tilts only a crossing knee inside one %s lane and preserves each grounded foot',
  (type) => {
    const { body, cuts, thigh, shin, foot, solve } = fixture(type, -1);
    const check = createSectionGeometryCheck(body);
    expect(cuts.flatMap(check)).toEqual([expect.stringMatching(/^cut-open:/)]);
    const result = solve();
    const fixed = result.find((c) => c.section === shin.section)!;
    expect(fixed.plane.normal[0]).not.toBe(0);
    expect(fixed.bounds).toBe(shin.bounds);
    expect(fixed.mode).toBe(Mode.CLIP_AND_CAP);
    expect(result.filter((c) => c !== fixed)).toEqual(
      cuts.filter((c) => c !== shin),
    );
    expect(result.flatMap(check)).toEqual([]);
    const loss = segmentBodySurfaces(body, [fixed.section], [fixed]);
    expect(loss.capTriangles).toBeGreaterThan(0);
    for (const c of [thigh, fixed]) {
      expect(closedCascade(body, result, c, type)).toBe(true);
      const parent = segmentBodySurfaces(body, [c.section], [c]);
      const all = segmentBodySurfaces(
        body,
        sectionSubtree(c.section, type),
        result,
      );
      expect(surfaceDigest(all.surfaces)).toEqual(
        surfaceDigest(parent.surfaces),
      );
    }
    expect(result).toContain(foot);
  },
);
it('keeps a failed knee if its ankle selector would also remove another foot', () => {
  const { body, cuts, foot, shin } = fixture(C.QUAD, -1);
  const both = cuts.map((c) =>
    c === foot
      ? { ...foot, bounds: { ...foot.bounds!, hi: [0, 15, 24] as const } }
      : c,
  );
  const check = createSectionGeometryCheck(body);
  expect(both.flatMap(check)).toEqual([
    expect.stringMatching(/^cut-open:rear-left-shin/),
  ]);
  const result = retryStride(
    body,
    legChainsForConfiguration(C.QUAD),
    both,
    0.4,
    check,
    (c) => c,
  );
  expect(result.find((c) => c.section === shin.section)).toBe(shin);
});
it('rejects unverified replacement cuts, an independent bridge and a loose shoe', () => {
  for (const type of [C.BIPED, C.QUAD]) {
    const { body, cuts, shin, solve } = fixture(type, 1);
    const check = createSectionGeometryCheck(body);
    expect(
      solve(body, (c) =>
        c !== shin && c.section === shin.section
          ? ['cut-visor:' + c.section]
          : check(c),
      ),
    ).toEqual(cuts);
  }
  const { body, cuts, solve, distal } = fixture(C.BIPED, 1);
  const bridge = box([-2, 4, 8], [5, 3, 2]);
  expect(solve([...body, bridge])).toEqual(cuts);
  const loose = body.map((s) =>
    s === distal[1] ? box([6, 10, 2.5], [4, 4, 5]) : s,
  );
  expect(solve(loose)).toEqual(cuts);
});

it.each<[number, boolean]>([
  [-1, true],
  [1, true],
  [-1, false],
  [1, false],
])(
  'keeps both foot cuts when a raised calf crosses behind the opposite knee in stride %s (open %s)',
  (direction, open) => {
    const chains = legChainsForConfiguration(C.BIPED);
    const trunk = { ...box([0, 0, 30], [15, 10, 16]), group: G.Upper };
    const pelvis = box([0, 0, 20], [8, 8, 4]);
    const legs = [-1, 1].map((s) => {
      const front = s * direction;
      return [
        box([s * 5, front * 2, 16.5], [4, 5, 9]),
        box(
          [s * 5.25, front * 3.5, s < 0 ? 8.75 : 10.75],
          [3, s < 0 ? 8 : 6, s < 0 ? 9.5 : 13.5],
          open && s > 0,
        ),
        box([s * 5, front * 6, 2.5], [4, 4, 5]),
      ];
    });
    const body = [trunk, pelvis, ...legs.flat()];
    const cuts = chains.flatMap((l, i) =>
      [l.thigh, l.shin, l.foot].map((section, j): ISectionCut => {
        const front = (i ? 1 : -1) * direction;
        return {
          section,
          group: G.Lower,
          ...(j === 0
            ? { mode: Mode.REMOVE_SHELLS }
            : { mode: Mode.CLIP_AND_CAP, clipBounds: true }),
          plane: { point: [0, 0, [16, 10, 3][j]], normal: [0, 0, -1] },
          bounds: {
            lo: [-7, front > 0 ? 0 : -8, 0],
            hi: [7, front > 0 ? 8 : 0, 22],
          },
        };
      }),
    );
    const check = createSectionGeometryCheck(body);
    const solve = (b: IMiniatureSurface[]) =>
      retryStride(
        b,
        chains,
        cuts,
        0.4,
        createSectionGeometryCheck(b),
        (c) => c,
      );
    expect(cuts.flatMap(check)).toEqual(
      open ? [expect.stringMatching(/^cut-open:right-shin/)] : [],
    );
    const fixed = solve(body);
    expect(fixed.flatMap(check)).toEqual([]);
    for (const [i, l] of chains.entries()) {
      const foot = cuts.find((c) => c.section === l.foot);
      expect(fixed).toContain(foot);
      for (const [j, id] of [l.thigh, l.shin].entries()) {
        const retained = segmentBodySurfaces(body, sectionSubtree(id), fixed);
        const expected = body.filter((s) => !legs[i].slice(j).includes(s));
        expect(surfaceDigest(retained.surfaces)).toBe(surfaceDigest(expected));
      }
    }
    const brace = box([0, 0, 11], [11, 4, 2]);
    expect(solve([...body, brace])).toEqual(cuts);
    if (!open) {
      // A clean fore/aft partition that already keeps each shin on its
      // own side of the wall must keep the calibrated cuts.
      const clear = body.map((s) =>
        s === legs[0][1]
          ? box([-5.25, -direction * 3.5, 8.75], [3, 6, 9.5])
          : s,
      );
      expect(cuts.flatMap(createSectionGeometryCheck(clear))).toEqual([]);
      expect(solve(clear)).toEqual(cuts);
    }
  },
);
