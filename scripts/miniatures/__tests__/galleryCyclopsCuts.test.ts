import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  ChassisSource,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import { cyclops } from '../bodies/cyclops';
import { cyclopsCuts } from '../gallery/cyclopsCuts';
import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { madeUpPrint } from './bodyCyclops.test-support';

type Point = [number, number, number];

/** The body built from the made-up print: our own parts where the real body
 * has them. It is shrunk and lifted off the ground, as the cuts must follow
 * the model's own height and floor. */
const PARTS = cyclops(madeUpPrint());
const SCALE = 0.53;
const LIFT = 5;
const at = ([x, y, z]: Point): Point => [
  x * SCALE,
  y * SCALE,
  z * SCALE + LIFT,
];
const lower =
  /^(leg |left leg|right leg|pelvis|waist|hip socket|cod|rear skirt)/;

function surfaces(): IMiniatureSurface[] {
  return [G.Upper, G.Lower].map((group) => {
    const corners = PARTS.filter(
      ({ name }) => lower.test(name) === (group === G.Lower),
    ).flatMap(({ mesh }) => mesh.flat().map((p) => at([p[0], p[1], p[2]])));
    return {
      group,
      material: M.Armor,
      positions: new Float32Array(corners.flat()),
      normals: new Float32Array(corners.length * 3),
      indices: Uint32Array.from(corners, (_, i) => i),
    };
  });
}

const clip = (
  section: S,
  group: G,
  point: Point,
  normal: Point,
): ISectionCut => ({
  section,
  group,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: at(point), normal },
});
// The planes a fitter draws from arm width and the visor: each one falls
// through a part of this body. Its thigh boxes hold the whole legs.
const FITTED: readonly ISectionCut[] = [
  clip(S.HEAD, G.Upper, [0, 0, 88], [0, 0, 1]),
  clip(S.LEFT_TORSO, G.Upper, [-14, 0, 0], [-1, 0, 0]),
  clip(S.RIGHT_TORSO, G.Upper, [14, 0, 0], [1, 0, 0]),
  clip(S.LEFT_UPPER_ARM, G.Upper, [-28, 0, 0], [-1, 0, 0]),
  clip(S.RIGHT_UPPER_ARM, G.Upper, [28, 0, 0], [1, 0, 0]),
  {
    ...clip(S.LEFT_THIGH, G.Lower, [0, 0, 50], [0, 0, -1]),
    bounds: { lo: at([-30, -30, 0]), hi: at([-2, 30, 50]) },
  },
  {
    ...clip(S.RIGHT_THIGH, G.Lower, [0, 0, 50], [0, 0, -1]),
    bounds: { lo: at([2, -30, 0]), hi: at([30, 30, 50]) },
  },
  clip(S.LEFT_SHIN, G.Lower, [0, 0, 18], [0, 0, -1]),
];

/** Parts of one arm, and what else leaves with that side torso. */
const arm = (tag: 'R' | 'L'): RegExp =>
  new RegExp(
    `^(arm|WEAPON-arm laser|laser bezel|forearm.*|wrist cuff|elbow cop|shoulder (yoke|hood|skirt)|upper arm band) ${tag}$`,
  );
const torso = (tag: 'R' | 'L'): RegExp =>
  new RegExp(
    `^(hull side|deck|deck slat \\d|rear hatch|rear hatch cap|exhaust .*|shoulder (collar|socket)|brow) ${tag}$`,
  );
const RIGHT = ['RT pod', 'RT sill', 'WEAPON-AC/20 barrel', 'AC/20 port'];
const LEFT = ['LT pod', 'WEAPON-LRM rack'];
const LOST: readonly (readonly [S, (name: string) => boolean])[] = [
  [S.HEAD, (n) => /^(head|canopy|neck stub)/.test(n)],
  [
    S.LEFT_TORSO,
    (n) => torso('L').test(n) || arm('L').test(n) || LEFT.includes(n),
  ],
  [
    S.RIGHT_TORSO,
    (n) => torso('R').test(n) || arm('R').test(n) || RIGHT.includes(n),
  ],
  [S.LEFT_UPPER_ARM, (n) => arm('L').test(n)],
  [S.RIGHT_UPPER_ARM, (n) => arm('R').test(n)],
  [S.LEFT_THIGH, (n) => /^(leg L$|left leg)/.test(n)],
  [S.RIGHT_THIGH, (n) => /^(leg R$|right leg)/.test(n)],
];

const triangleKey = (corners: ArrayLike<number>): string =>
  Array.from(corners, (v) => Math.fround(v).toFixed(4)).join();

/** Names of the parts with none of their triangles left, and of those cut
 * through, which have only some. */
function gone(result: readonly IMiniatureSurface[]): {
  whole: string[];
  partly: string[];
} {
  const left = new Set<string>();
  for (const s of result)
    for (let i = 0; i < s.indices.length; i += 3)
      left.add(
        triangleKey(
          [0, 1, 2].flatMap((k) => [
            ...s.positions.subarray(
              3 * s.indices[i + k],
              3 * s.indices[i + k] + 3,
            ),
          ]),
        ),
      );
  const whole: string[] = [];
  const partly: string[] = [];
  for (const { name, mesh } of PARTS) {
    const lost = mesh.filter(
      (t) => !left.has(triangleKey(t.flatMap((p) => at([p[0], p[1], p[2]])))),
    ).length;
    if (lost === mesh.length) whole.push(name);
    else if (lost) partly.push(name);
  }
  return { whole: whole.sort(), partly };
}

/** The cuts with every plane and box moved `by` percent of the height, so that
 * a positive value takes less and a negative one more. */
const moved = (cuts: readonly ISectionCut[], by: number): ISectionCut[] =>
  cuts.map((cut) => {
    const d = by * SCALE;
    const { point, normal } = cut.plane;
    const shift = (p: readonly number[], f: (i: number) => number): Point => [
      p[0] + f(0),
      p[1] + f(1),
      p[2] + f(2),
    ];
    return {
      ...cut,
      plane: { point: shift(point, (i) => normal[i] * d), normal },
      ...(cut.bounds
        ? {
            bounds: {
              lo: shift(cut.bounds.lo, () => d),
              hi: shift(cut.bounds.hi, () => -d),
            },
          }
        : {}),
    };
  });

describe.each(LOST)('losing %s', (section, lost) => {
  const expected = PARTS.map((p) => p.name)
    .filter(lost)
    .sort();
  const body = surfaces();
  const cuts = cyclopsCuts('cyclops-lineart', body, FITTED);

  it('takes its parts as whole shells and cuts no face', () => {
    const result = segmentBodySurfaces(body, [section], cuts);
    expect(result.capTriangles).toBe(0);
    expect(gone(result.surfaces)).toEqual({ whole: expected, partly: [] });
  });

  // No shell's middle lies close to a plane: paint moves a middle a little.
  it.each([0.3, -0.3])('takes the same parts with the cuts %s off', (by) => {
    const result = segmentBodySurfaces(body, [section], moved(cuts, by));
    expect(gone(result.surfaces).whole).toEqual(expected);
  });
});

it('leaves the lower limb cuts and every other print as fitted', () => {
  const body = surfaces();
  const cuts = cyclopsCuts('cyclops-lineart', body, FITTED);
  expect(cuts[7]).toBe(FITTED[7]);
  expect(cyclopsCuts('atlas-lineart', body, FITTED)).toBe(FITTED);
});

it('is applied to the finished table and rechecked there', () => {
  const table: GalleryTable = {
    version: 1,
    source: ChassisSource.GALLERY_CANDIDATE,
    configuration: MechConfiguration.BIPED,
    chassisId: 'cyclops-lineart',
    sections: FITTED.map((c) => c.section),
    joints: [],
    hardpoints: [],
    sectionCuts: FITTED,
  };
  const verify = jest.fn(() => []);
  const fit = finalizeLimbCuts(table, surfaces(), [], [], verify);
  expect([...fit.adjustedCuts].sort()).toEqual(
    LOST.map(([section]) => section).sort(),
  );
  expect(
    fit.table.sectionCuts?.filter(
      (c) => c.mode === SectionCutMode.REMOVE_SHELLS,
    ),
  ).toHaveLength(LOST.length);
  expect(verify).toHaveBeenCalledWith(fit.table);
});
