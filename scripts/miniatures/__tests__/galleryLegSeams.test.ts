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

import { retryStride } from '../gallery/cutsStride';
import {
  createSectionGeometryCheck,
  closedCascade,
} from '../gallery/verifySections';

const chains = legChainsForConfiguration(C.BIPED);
function box(
  at: FrameVec3,
  size: FrameVec3,
  material = M.Armor,
  open = false,
): IMiniatureSurface {
  const shape = new BoxGeometry(...size).translate(...at).toNonIndexed();
  const count = shape.getAttribute('position').count - (open ? 6 : 0);
  return {
    group: G.Lower,
    material,
    positions: new Float32Array(shape.getAttribute('position').array).slice(
      0,
      3 * count,
    ),
    normals: new Float32Array(shape.getAttribute('normal').array).slice(
      0,
      3 * count,
    ),
    indices: Uint32Array.from({ length: count }, (_, i) => i),
  };
}
function fixture(direction: number) {
  const trunk = { ...box([0, 0, 30], [10, 10, 20]), group: G.Upper };
  const pelvis = box([0, 0, 19], [8, 8, 4], M.Frame);
  const leg = (s: number, m: M) => [
    box([4 * s, 2 * s * direction, 16], [4, 5, 8], m),
    box([4 * s, 4 * s * direction, 9], [4, 5, 10], m),
    box([2 * s, 6 * s * direction, 3], [10, 5, 6], m, true),
    // A toe extends past the center axis while belonging to its own shoe.
    box([-2 * s, 7 * s * direction, 1.6], [4, 3, 2], m),
  ];
  const left = leg(-1, M.Trim),
    right = leg(1, M.Weapon);
  const body = [trunk, pelvis, ...left, ...right];
  const cuts = chains.flatMap(({ thigh, shin, foot }, i) =>
    [thigh, shin, foot].map(
      (section, j): ISectionCut => ({
        section,
        group: G.Lower,
        mode: Mode.CLIP_AND_CAP,
        clipBounds: true,
        bounds: { lo: [i ? 5 : -7, -9, 0], hi: [i ? 7 : 5, 9, 21] },
        plane: { point: [0, 0, [16, 11, 3.3][j]], normal: [0, 0, -1] },
      }),
    ),
  );
  return { body, cuts, left, right, trunk, pelvis };
}
const solve = (
  body: IMiniatureSurface[],
  cuts: ISectionCut[],
  check = createSectionGeometryCheck(body),
) => retryStride(body, chains, cuts, 0.4, check, (c) => c);

it.each([-1, 1])(
  'follows both artist legs down to every overlapping toe in stride %s',
  (direction) => {
    const { body, cuts, trunk, pelvis, left, right } = fixture(direction);
    const check = createSectionGeometryCheck(body);
    expect(
      cuts.flatMap(check).filter((e) => e.startsWith('cut-open:')).length,
    ).toBeGreaterThanOrEqual(4);
    const before = surfaceDigest(body);
    const result = solve(body, cuts);
    expect(result.flatMap(check)).toEqual([]);
    expect(surfaceDigest(body)).toBe(before);
    for (const [side, { thigh, shin, foot }] of chains.entries()) {
      for (const [i, section] of [thigh, shin, foot].entries()) {
        const cut = result.find((c) => c.section === section)!;
        expect(cut.mode).toBe(Mode.REMOVE_SHELLS);
        expect(cut.clipBounds).toBeUndefined();
        expect(closedCascade(body, result, cut, C.BIPED)).toBe(true);
        const damage = segmentBodySurfaces(
          body,
          sectionSubtree(section, C.BIPED),
          result,
        );
        expect(damage.capTriangles).toBe(0);
        const kept = [
          trunk,
          pelvis,
          ...left.slice(0, side ? left.length : i),
          ...right.slice(0, side ? i : right.length),
        ];
        expect(surfaceDigest(damage.surfaces)).toBe(surfaceDigest(kept));
      }
    }
  },
);
it('refuses ambiguous contact, a missing link, a rigid pose and any non-seam failure', () => {
  const { body, cuts, left, trunk } = fixture(1);
  const bridge = box([0, 0, 8], [8, 8, 1]);
  expect(solve([...body, bridge], cuts)).toEqual(cuts);
  expect(
    solve(
      body.filter((s) => s !== left[1]),
      cuts,
    ),
  ).toEqual(cuts);
  expect(
    solve(
      body.filter((s) => s !== trunk),
      cuts,
    ),
  ).toEqual(cuts);
  const check = createSectionGeometryCheck(body);
  expect(
    solve(body, cuts, (c) =>
      c.section === S.LEFT_SHIN ? ['cut-visor:left-shin'] : check(c),
    ),
  ).toEqual(cuts);
});
it('retains a proven opposite chain and keeps the pelvis when only one thigh fails', () => {
  const { body, cuts, trunk, pelvis, left } = fixture(1);
  const fitted = cuts.map((c) => ({
    ...c,
    bounds: c.section.startsWith('left-')
      ? { lo: [-7, -9, 0] as const, hi: [7, 0, 21] as const }
      : { lo: [-7, 0, 0] as const, hi: [7, 9, 21] as const },
  }));
  const check = createSectionGeometryCheck(body);
  const thigh = fitted.find((c) => c.section === S.RIGHT_THIGH)!;
  const result = solve(body, fitted, (c) =>
    c === thigh ? ['cut-open:right-thigh@3'] : check(c),
  );
  expect(result.find((c) => c.section === S.RIGHT_THIGH)?.mode).toBe(
    Mode.REMOVE_SHELLS,
  );
  for (const cut of fitted.filter((c) => c !== thigh))
    expect(result).toContain(cut);
  const lost = segmentBodySurfaces(
    body,
    sectionSubtree(S.RIGHT_THIGH, C.BIPED),
    result,
  );
  expect(surfaceDigest(lost.surfaces)).toBe(
    surfaceDigest([trunk, pelvis, ...left]),
  );
});
it('leaves both hip plates attached to the bearing and refuses an unsupported plate', () => {
  const { trunk, left, right, cuts } = fixture(1);
  const bearing = box([0, 0, 19], [2, 6, 4], M.Frame);
  const plates = [-1, 1].map((side) =>
    box([side * 2, 0, 18], [3, 5, 6], M.Frame),
  );
  const body = [trunk, bearing, ...plates, ...left, ...right];
  const fixed = solve(body, cuts);
  expect(fixed.flatMap(createSectionGeometryCheck(body))).toEqual([]);
  const loss = segmentBodySurfaces(
    body,
    sectionSubtree(S.LEFT_THIGH, C.BIPED),
    fixed,
  );
  expect(surfaceDigest(loss.surfaces)).toBe(
    surfaceDigest([trunk, bearing, ...plates, ...right]),
  );
  // Its centroid stays above every trial, but its only support is the
  // left thigh. A selector can be exact and still leave this plate floating.
  const loose = box([-5, -4, 18.5], [1.25, 2, 3.5], M.Frame);
  expect(solve([...body, loose], cuts)).toEqual(cuts);
});
