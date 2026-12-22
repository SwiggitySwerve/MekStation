/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { legDetail } from '../gallery/lightLegDetail';
import { orionCuts } from '../gallery/orionCuts';
import { orionHipBlocks } from '../gallery/orionHipBlocks';
import { stripMesh } from '../gallery/stripMesh';

const ORION = 'orion-on1-k';

function box(group: G, center: FrameVec3, size: FrameVec3): IMiniatureSurface {
  const geo = new BoxGeometry(...size).translate(...center);
  return {
    group,
    material: M.Armor,
    positions: Float32Array.from(geo.getAttribute('position').array),
    normals: Float32Array.from(geo.getAttribute('normal').array),
    indices: Uint32Array.from(geo.getIndex()!.array),
  };
}

it('takes a loose hip block only below the waist and only with leaving shells', () => {
  const thigh: ISectionCut = {
    section: S.LEFT_THIGH,
    group: G.Lower,
    mode: Mode.REMOVE_SHELLS,
    bounds: { lo: [-8, -4, 0], hi: [0, 4, 10.5] },
    plane: { point: [0, 0, 10.5], normal: [0, 0, -1] },
  };
  const body = [
    // The leg leaves. The pelvis stays, and its top at 12 is the waist.
    box(G.Lower, [-4, 0, 5], [4, 4, 10]),
    box(G.Lower, [3, 0, 10], [6, 4, 4]),
    // Through the leg's outer face: the block to take.
    box(G.Upper, [-6, 0, 5], [1, 1, 1]),
    // Through the leg and the pelvis.
    box(G.Upper, [-1, 0, 9], [3, 1, 1]),
    // Through the leg only, but up past the waist.
    box(G.Upper, [-6, 0, 11], [1, 1, 4]),
  ];
  const upper = stripMesh(body, G.Upper);
  expect(upper.shells).toHaveLength(3);
  const taken = orionHipBlocks(ORION, body, upper, upper.shells, thigh);
  expect(taken?.map((s) => s.lo)).toEqual([[-6.5, -0.5, 4.5]]);
});

it('leaves every other chassis its own cuts, even where a thigh detail exists', () => {
  // A knee insert in each leg: the general rules find one on both sides.
  const sides = [
    [S.LEFT_THIGH, S.LEFT_SHIN, -1],
    [S.RIGHT_THIGH, S.RIGHT_SHIN, 1],
  ] as const;
  const body = [
    box(G.Upper, [0, 0, 14], [8, 8, 4]),
    ...sides.flatMap(([, , side]) => [
      box(G.Lower, [4 * side, 0, 6], [4, 4, 12]),
      box(G.Upper, [4 * side, 0, 5], [0.5, 0.5, 0.5]),
    ]),
  ];
  const cuts = sides.flatMap(([thigh, shin, side]) =>
    [
      [thigh, 9],
      [shin, 5],
    ].map(([section, z]): ISectionCut => {
      const x = [0, 8 * side].sort((a, b) => a - b);
      return {
        section: section as S,
        group: G.Lower,
        mode: Mode.CLIP_AND_CAP,
        clipBounds: true,
        bounds: { lo: [x[0], -4, 0], hi: [x[1], 4, 12] },
        plane: { point: [0, 0, z as number], normal: [0, 0, -1] },
      };
    }),
  );
  for (const [thigh] of sides)
    expect(legDetail(body, cuts, thigh, 'fixture')?.section).toBe(thigh);
  // The same body under the Orion's id gains both, so only the id decides.
  expect(orionCuts(ORION, body, cuts)).toHaveLength(cuts.length + 2);
  expect(orionCuts('fixture', body, cuts)).toBe(cuts);
});
