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
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesWaistRims, moveShells } from '../gallery/moveShells';
import { repairLegs } from '../gallery/repairLegs';
import { stripMesh } from '../gallery/stripMesh';

function box(
  group: G,
  center: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
): IMiniatureSurface {
  const geom = new BoxGeometry(...size).translate(...center);
  return {
    group,
    material,
    indices: new Uint32Array(geom.getIndex()!.array),
    positions: new Float32Array(geom.getAttribute('position').array),
    normals: new Float32Array(geom.getAttribute('normal').array),
  };
}

const upper = box(G.Upper, [0, 0, 13], [14, 5, 6], M.Eye);
const pelvis = box(G.Lower, [0, 0, 9], [10, 4, 2]);
const legs = [-4, 4].map((x) => box(G.Lower, [x, 0, 4.5], [2, 4, 9]));
const guard = (x: number, z = 5, material = M.Trim) =>
  box(G.Upper, [x, 0, z], [1, 2, 2], material);
const core = [upper, pelvis, ...legs];
const print = [...core, guard(-5), guard(5)];
const chains = legChainsForConfiguration(C.BIPED);
const cuts = chains.flatMap(({ thigh, shin, foot }, i) =>
  [thigh, shin, foot].map(
    (section, k): ISectionCut => ({
      section,
      group: G.Lower,
      mode: k === 0 ? Mode.REMOVE_SHELLS : Mode.CLIP_AND_CAP,
      plane: { point: [0, 0, [7, 5, 2][k]], normal: [0, 0, -1] },
      bounds: { lo: [i ? 0 : -6, -2, 0], hi: [i ? 6 : 0, 2, 10] },
      ...(k ? { clipBounds: true } : {}),
    }),
  ),
);
const fit = (body = print, plan = cuts) => repairLegs(body, plan, C.BIPED);

describe('waist seam joining a hip rim to its leg', () => {
  const cap = box(G.Upper, [4, 0, 9.125], [2, 4, 0.25], M.Frame);
  const body = [upper, ...legs, cap];
  it('allows distinct upper caps to close separate loops on one lower shell, including a third unused loop', () => {
    const blocks = [3, 4, 5].map((x) => box(G.Lower, [x, 0, 8.5], [0.5, 4, 1]));
    const leg = box(G.Lower, [4, 0, 4], [2.5, 4, 8]);
    const caps = [3, 5].map((x) =>
      box(G.Upper, [x, 0, 9.125], [0.5, 4, 0.25], M.Frame),
    );
    // The center column shares a vertex with the left column below the rim.
    const connector = box(G.Lower, [3.5, 0, 7.75], [0.5, 4, 0.5]);
    const fixture = [upper, legs[0], leg, ...blocks, connector, ...caps];
    expect(stripMesh(fixture, G.Lower).shells).toHaveLength(2);
    expect(
      segmentBodySurfaces(fixture, [S.RIGHT_THIGH], cuts).removedTriangles,
    ).toBe(0);
    expect(fit(fixture)).toBeUndefined();
    const plan = cuts.map(
      (c): ISectionCut =>
        c.section === S.RIGHT_THIGH
          ? { ...c, plane: { point: [0, 0, 8.5], normal: [0, 0, -1] } }
          : c,
    );
    expect(
      segmentBodySurfaces(fixture, [S.RIGHT_THIGH], plan).removedTriangles,
    ).toBe(60);
    const result = fit(fixture, plan);
    expect(result?.repairs).toEqual([
      { section: S.RIGHT_THIGH, shells: [1, 2], triangles: 24 },
    ]);
    expect(
      segmentBodySurfaces(
        result!.surfaces,
        [S.RIGHT_THIGH],
        plan,
      ).surfaces.some((s) => s.material === M.Frame),
    ).toBe(false);
  });
  it('proves both sides independently and keeps each cap on its own leg', () => {
    const other = box(G.Upper, [-4, 0, 9.125], [2, 4, 0.25], M.Frame);
    const result = fit([...body, other]);
    expect(result?.repairs).toEqual([
      { section: S.LEFT_THIGH, shells: [2], triangles: 12 },
      { section: S.RIGHT_THIGH, shells: [1], triangles: 12 },
    ]);
    for (const [i, { thigh }] of chains.entries()) {
      const retained = segmentBodySurfaces(
        result!.surfaces,
        [thigh],
        cuts,
      ).surfaces.filter((s) => s.material === M.Frame);
      expect(retained).toHaveLength(1);
      expect(Math.sign(retained[0].positions[0])).toBe(i ? -1 : 1);
    }
  });
  it('requires one lower partner for each upper shell even on a matching pair of rim loops', () => {
    // Join the caps at a single corner above the waist using a bridge.
    // Both loops still match the legs exactly, but one cap now joins both legs.
    const other = box(G.Upper, [-4, 0, 9.125], [2, 4, 0.25], M.Frame);
    const bridge = box(G.Upper, [0, 0, 9.5], [6, 4, 0.5], M.Frame);
    const hull = [...body, other, bridge];
    const source = stripMesh(hull, G.Upper);
    expect(source.shells).toHaveLength(2);
    expect(
      matchesWaistRims(source, new Set([1]), stripMesh(hull, G.Lower), 9),
    ).toBe(false);
  });
  it('requires the exact, oppositely wound side-wall loop and moves just the matching upper cap', () => {
    const result = moveShells(body, G.Upper, [1], 'leg-rim');
    expect(result?.triangles).toBe(12);
    expect(result!.surfaces.filter((s) => s.group === G.Upper)).toEqual([
      upper,
    ]);
    expect(result!.moved).toEqual([{ ...cap, group: G.Lower }]);
    expect(moveShells(body, G.Lower, [1], 'leg-rim')).toBeUndefined();
    expect(moveShells(body, G.Upper, [1])).toBeUndefined();
  });
  it('rejects a missing or invalid source selection before inspecting the rim', () => {
    const a = stripMesh(body, G.Upper),
      b = stripMesh(body, G.Lower);
    for (const ids of [[], [-1], [999]])
      expect(matchesWaistRims(a, new Set(ids), b, 9)).toBe(false);
  });
  it('will not join a partial, inverted, missing or repeated edge', () => {
    // The two side triangles at the base of the box must keep their
    // measured winding even if all corner positions still coincide.
    const i = cap.indices;
    const a = Array.from({ length: i.length / 3 }, (_, k) => k * 3).find(
      (k) =>
        [...i.slice(k, k + 3)].filter((v) => cap.positions[3 * v + 2] === 9)
          .length === 2 &&
        [...i.slice(k, k + 3)].some((v) => cap.positions[3 * v + 2] > 9),
    )!;
    const edit = (...indices: number[]) => ({
      ...cap,
      indices: Uint32Array.from([
        ...i.slice(0, a),
        ...indices,
        ...i.slice(a + 3),
      ]),
    });
    for (const fixture of [
      box(G.Upper, [4.5, 0, 9.125], [1, 4, 0.25]),
      edit(),
      edit(i[a], i[a + 2], i[a + 1]),
      edit(...i.slice(a, a + 3), ...i.slice(a, a + 3)),
    ])
      expect(
        moveShells([upper, ...legs, fixture], G.Upper, [1], 'leg-rim'),
      ).toBeUndefined();
  });
  it('joins one supported cap to the thigh and preserves the source and opposite leg', () => {
    const before = surfaceDigest(body);
    const result = fit(body);
    expect(result?.repairs).toEqual([
      { section: S.RIGHT_THIGH, shells: [1], triangles: 12 },
    ]);
    expect(surfaceDigest(body)).toBe(before);
    const retained = (section: S) =>
      segmentBodySurfaces(
        result!.surfaces,
        sectionSubtree(section, C.BIPED),
        cuts,
      ).surfaces;
    expect(retained(S.RIGHT_THIGH).some((s) => s.material === M.Frame)).toBe(
      false,
    );
    for (const id of [S.LEFT_THIGH, S.RIGHT_SHIN, S.RIGHT_FOOT]) {
      const frame = retained(id).filter((s) => s.material === M.Frame);
      expect(
        frame.some((s) => s.positions.some((v, i) => i % 3 === 2 && v > 9)),
      ).toBe(true);
    }
  });
  it('declines a rim when the weld shifts the supporting leg centroid beyond the thigh selector', () => {
    const tooLow = cuts.map(
      (cut): ISectionCut =>
        cut.section === S.RIGHT_THIGH
          ? { ...cut, plane: { point: [0, 0, 5.2], normal: [0, 0, -1] } }
          : cut,
    );
    expect(
      segmentBodySurfaces(body, [S.RIGHT_THIGH], tooLow).removedTriangles,
    ).toBe(12);
    expect(fit(body, tooLow)).toBeUndefined();
  });
});

describe('isolated armor entirely on one side of the knee', () => {
  const detail = (z: number) => box(G.Upper, [5, 0, z], [1, 1, 1], M.Trim);
  it('assigns intersecting plates only if each has direct lower support', () => {
    const plate = (x: number) =>
      box(G.Upper, [x, 0.35, 6.2], [1, 1, 1], M.Trim);
    const pair = fit([...core, detail(6), plate(4.9)]);
    expect(pair?.repairs).toEqual([
      { section: S.RIGHT_THIGH, shells: [1, 2], triangles: 24 },
    ]);
    expect(fit([...core, detail(6), plate(5.6)])).toBeUndefined();
  });
  it('takes high armor with a bounded extra selector only if it preserves every original surviving leg face', () => {
    const plate = detail(7.25);
    const fixture = [upper, ...legs, plate];
    const before = segmentBodySurfaces(
      fixture,
      [S.RIGHT_THIGH],
      cuts,
    ).surfaces.filter((s) => s.group === G.Lower);
    const result = fit(fixture);
    expect(result?.repairs).toEqual([
      { section: S.RIGHT_THIGH, shells: [1], triangles: 12 },
    ]);
    const selected = result!.cuts.filter((c) => c.section === S.RIGHT_THIGH);
    expect(selected).toHaveLength(2);
    expect(selected[0]).toEqual(cuts[3]);
    const after = segmentBodySurfaces(
      result!.surfaces,
      [S.RIGHT_THIGH],
      selected,
    ).surfaces.filter((s) => s.group === G.Lower);
    expect(surfaceDigest(after)).toBe(surfaceDigest(before));
    // A recessed brace lies fully inside the armor, with no supporting
    // surface contact. The proposed extra selector would wrongly take it.
    const brace = box(G.Lower, [5.2, 0, 7.25], [0.2, 0.2, 0.2]);
    expect(fit([...fixture, brace])).toBeUndefined();
  });
  it('moves independent thigh plates and a matching rim together with only their leg', () => {
    const cap = box(G.Upper, [4, 0, 9.125], [2, 4, 0.25], M.Frame);
    const fixture = [upper, ...legs, cap, detail(7.25)];
    const result = fit(fixture);
    expect(result?.repairs).toEqual([
      { section: S.RIGHT_THIGH, shells: [1, 2], triangles: 24 },
    ]);
    const { surfaces } = segmentBodySurfaces(
      result!.surfaces,
      [S.RIGHT_THIGH],
      result!.cuts,
    );
    expect(
      surfaces.every((s) => s.material !== M.Frame && s.material !== M.Trim),
    ).toBe(true);
    expect(surfaces.filter((s) => s.group === G.Lower)).toHaveLength(1);
  });
  it.each([
    [6, S.RIGHT_THIGH],
    [3, S.RIGHT_SHIN],
  ] as const)(
    'assigns an isolated plate at z=%d to %s only when every cut agrees',
    (z, owner) => {
      const fixture = [...core, detail(z)];
      const result = fit(fixture);
      expect(result?.repairs).toEqual([
        { section: owner, shells: [1], triangles: 12 },
      ]);
      for (const cut of cuts) {
        const omitted = sectionSubtree(cut.section, C.BIPED);
        const after = segmentBodySurfaces(
          result!.surfaces,
          omitted,
          cuts,
        ).surfaces;
        expect(after.some((s) => s.material === M.Trim)).toBe(
          !omitted.includes(owner),
        );
      }
    },
  );
  it('keeps a plate with surviving support, ambiguous location, or an incomplete lower chain in review', () => {
    const brace = box(G.Lower, [5.1, 0, 7.8], [0.6, 3, 5]);
    expect(fit([...core, detail(6), brace])).toBeUndefined();
    expect(fit([...core, detail(5)])).toBeUndefined();
    expect(fit([...core, detail(6)], cuts.slice(0, -1))).toBeUndefined();
    expect(fit([...core, detail(6)], cuts.concat(cuts[3]))).toBeUndefined();
    const crossing = cuts.map(
      (cut): ISectionCut =>
        cut.section === S.LEFT_THIGH
          ? { ...cut, bounds: { lo: [-6, -2, 0], hi: [6, 2, 10] } }
          : cut,
    );
    expect(fit([...core, detail(6)], crossing)).toBeUndefined();
  });
});

describe('reassigning upper motion group armor supported only by an articulated knee', () => {
  it('accepts a single guard wrapping a separate shin tip only when its clipped stump stays supported and closed', () => {
    const shaft = box(G.Lower, [-4, 0, 3.5], [2, 4, 5]);
    const sole = box(G.Lower, [-4, 0, 0.75], [2.5, 4, 1.5]);
    const fixture = [upper, pelvis, legs[1], shaft, sole, guard(-5, 5.25)];
    const result = fit(fixture);
    expect(result?.repairs).toEqual([
      { section: S.LEFT_THIGH, shells: [1], triangles: 12 },
    ]);
    const { surfaces } = segmentBodySurfaces(
      result!.surfaces,
      [S.LEFT_SHIN],
      cuts,
    );
    const trim = surfaces.filter((s) => s.material === M.Trim);
    expect(trim.length).toBeGreaterThan(0);
    expect(
      trim.every((s) => s.positions.every((p, i) => i % 3 !== 2 || p >= 5)),
    ).toBe(true);
    expect(
      fit([...fixture, box(G.Lower, [-5.25, 0, 5.25], [0.25, 3, 0.5])]),
    ).toBeUndefined();
  });
  it('moves the two guards intact without changing the cuts or consuming unrelated source triangles', () => {
    const original = surfaceDigest(print);
    const result = fit();
    expect(result?.repairs).toEqual([
      { section: S.LEFT_THIGH, shells: [1], triangles: 12 },
      { section: S.RIGHT_THIGH, shells: [2], triangles: 12 },
    ]);
    expect(result!.cuts).toBe(cuts);
    expect(surfaceDigest(print)).toBe(original);
    const { surfaces } = result!;
    expect(surfaces.filter((s) => s.group === G.Upper)).toEqual([upper]);
    expect(surfaces.filter((s) => s.material === M.Trim)).toEqual(
      print.slice(-2).map((s) => ({ ...s, group: G.Lower })),
    );
    for (const [i, { thigh }] of chains.entries()) {
      const omitted = sectionSubtree(thigh, C.BIPED);
      const after = segmentBodySurfaces(surfaces, omitted, cuts).surfaces;
      const surviving = after.filter((s) => s.material === M.Trim);
      expect(surviving).toHaveLength(1);
      expect(surviving[0].indices).toHaveLength(36);
      expect(Math.sign(surviving[0].positions[0])).toBe(i ? -1 : 1);
      expect(after.some((s) => s.material === M.Eye)).toBe(true);
    }
  });

  it('requires a complete supported pair on opposite sides of the knee line', () => {
    for (const body of [
      [...core, guard(-5)],
      [...core, guard(-5), guard(5.8)],
      [...core, guard(-5), guard(5, 7)],
      [...core, guard(-5), guard(5, 5, M.Helmet)],
      [...core, guard(-5), guard(-3)],
    ])
      expect(fit(body)).toBeUndefined();
    expect(repairLegs(print, cuts, C.QUAD)).toBeUndefined();
    expect(repairLegs(print, cuts, C.TRIPOD)).toBeUndefined();
  });

  it('declines a guard still supported by surviving armor, or one not removed by its whole-leg selector', () => {
    const brace = box(G.Lower, [-5.1, 0, 7.8], [0.6, 3, 5]);
    expect(fit([...print, brace])).toBeUndefined();
    const low = cuts.map(
      (cut, i): ISectionCut =>
        i === 0
          ? { ...cut, plane: { point: [0, 0, 5.25], normal: [0, 0, -1] } }
          : cut,
    );
    expect(fit([...core, guard(-5, 5.5), guard(5)], low)).toBeUndefined();
  });

  it('refuses a knee plate that would lose its only support during shin loss', () => {
    const short = box(G.Lower, [-4, 0, 2.25], [2, 4, 4.5]);
    const unsupported = print.map((part) => (part === legs[0] ? short : part));
    expect(fit(unsupported)).toBeUndefined();
  });

  it('declines a missing, duplicated, split or conflicting lane', () => {
    expect(fit(print, cuts.slice(1))).toBeUndefined();
    expect(fit(print, [...cuts, cuts[2]])).toBeUndefined();
    const wrong = cuts.map(
      (cut, i): ISectionCut =>
        i === 3 ? { ...cut, mode: Mode.CLIP_AND_CAP, clipBounds: true } : cut,
    );
    expect(fit(print, wrong)).toBeUndefined();
    const overlap = cuts.map(
      (cut, i): ISectionCut =>
        i === 4 ? { ...cut, bounds: { lo: [-6, -2, 0], hi: [6, 2, 10] } } : cut,
    );
    expect(fit(print, overlap)).toBeUndefined();
  });
});
