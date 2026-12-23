/**
 * Losing an Archer side torso leaves nothing of it behind: no half of a
 * front vent beside the neck and no hairline of loose belt plate at the
 * waist. The general section checks pass with both in place, so these
 * assert the finished cut list and that the fit stops when it cannot apply.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { archerCutLeftovers } from '../gallery/archerCutLeftovers';
import { loseSections } from '../gallery/sectionLoss';
import { countOpenSeams } from '../gallery/verifySeams';
import { loadArcher } from './archerBody.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Mesh = readonly IMiniatureSurface[];
type Point = readonly [number, number, number];
interface ITriangle {
  readonly group: G;
  readonly points: readonly [Point, Point, Point];
}

/** The front of this print, and the neck plane where the walls stopped. */
const FRONT = 14.346,
  BEHIND_NECK = 8.55135555267334;
const sides = [
  [S.LEFT_TORSO, -3.5499],
  [S.RIGHT_TORSO, 3.7024],
] as const;

const isWall = (c: ISectionCut) =>
  c.group === G.Upper &&
  c.mode === Mode.CLIP_AND_CAP &&
  (c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO);
const isPlate = (c: ISectionCut) =>
  c.mode === Mode.REMOVE_SHELLS &&
  (c.section === S.LEFT_TORSO || c.section === S.RIGHT_TORSO);

/** The cut list as it stood before the leftovers were dealt with. */
function without(cuts: readonly ISectionCut[]): ISectionCut[] {
  return cuts.flatMap((c): ISectionCut[] => {
    if (isPlate(c)) return [];
    if (!isWall(c) || c.section !== S.LEFT_TORSO) return [c];
    const { lo, hi } = c.bounds!;
    return [{ ...c, bounds: { lo, hi: [hi[0], BEHIND_NECK, hi[2]] } }];
  });
}

function triangles(mesh: Mesh): ITriangle[] {
  const out: ITriangle[] = [];
  for (const { group, positions, indices } of mesh)
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k): Point => {
        const at = 3 * indices[i + k];
        return [positions[at], positions[at + 1], positions[at + 2]];
      });
      out.push({ group, points: [a, b, c] });
    }
  return out;
}
const vertex = (p: Point) => p.map((v) => Math.round(v * 2e4)).join();
const faceKey = (t: ITriangle) => t.group + t.points.map(vertex).join('|');

/** A new face lying on one of the lost sections' cut planes or box sides. */
function capTest(intact: ReadonlySet<string>, cuts: readonly ISectionCut[]) {
  const planes = cuts
    .filter((c) => c.mode === Mode.CLIP_AND_CAP)
    .flatMap(({ group, plane: { point, normal }, bounds, clipBounds }) => {
      const list = [
        {
          group,
          normal: [...normal],
          d: normal.reduce((n, v, i) => n + v * point[i], 0),
        },
      ];
      if (clipBounds && bounds)
        for (const axis of [0, 1, 2])
          for (const d of [bounds.lo[axis], bounds.hi[axis]])
            list.push({
              group,
              normal: [0, 1, 2].map((i) => Number(i === axis)),
              d,
            });
      return list;
    });
  return (t: ITriangle) =>
    !intact.has(faceKey(t)) &&
    planes.some(
      (p) =>
        p.group === t.group &&
        t.points.every(
          (v) =>
            Math.abs(v.reduce((n, x, i) => n + x * p.normal[i], -p.d)) < 5e-4,
        ),
    );
}

/** Faces joined by shared edges. */
function shells(faces: readonly ITriangle[]) {
  const parent = faces.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const owner = new Map<string, number>();
  faces.forEach((t, i) => {
    const keys = t.points.map(vertex);
    keys.forEach((a, k) => {
      const b = keys[(k + 1) % 3];
      const edge = t.group + (a < b ? a + '|' + b : b + '|' + a);
      const other = owner.get(edge);
      if (other === undefined) owner.set(edge, i);
      else parent[root(i)] = root(other);
    });
  });
  const out = new Map<number, ITriangle[]>();
  faces.forEach((t, i) => {
    const r = root(i);
    const list = out.get(r);
    if (list) list.push(t);
    else out.set(r, [t]);
  });
  return [...out.values()];
}
function area({ points: [a, b, c] }: ITriangle) {
  const u = b.map((v, i) => v - a[i]),
    v = c.map((x, i) => x - a[i]);
  return (
    Math.hypot(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ) / 2
  );
}
function describeShell(faces: readonly ITriangle[]) {
  const all = faces.flatMap((t) => t.points);
  const bound = (pick: (...v: number[]) => number) =>
    [0, 1, 2].map((i) => pick(...all.map((p) => p[i])).toFixed(3)).join();
  return [
    faces[0].group,
    bound(Math.min),
    bound(Math.max),
    faces.reduce((n, t) => n + area(t), 0).toFixed(3),
  ].join(' ');
}

const small = (faces: readonly ITriangle[]) =>
  faces.reduce((n, t) => n + area(t), 0) < 8;

const lose = (body: Mesh, cuts: readonly ISectionCut[], loss: readonly S[]) =>
  loseSections(body, loss, cuts, C.BIPED);

/** Small pieces of print, not cap, that only the damage sets loose. */
function loose(
  body: Mesh,
  cuts: readonly ISectionCut[],
  loss: readonly S[],
): string[] {
  const { after, selected } = lose(body, cuts, loss);
  const whole = triangles(body);
  const known = new Set(shells(whole).filter(small).map(describeShell));
  const cap = capTest(new Set(whole.map(faceKey)), selected);
  const left = triangles(after);
  return shells(left.filter((t) => !cap(t)))
    .filter(small)
    .map(describeShell)
    .filter((s) => !known.has(s));
}

/** Points of the upper body still outside the wall of a lost side torso. */
function outboard(
  body: Mesh,
  cuts: readonly ISectionCut[],
  loss: readonly S[],
): number {
  return triangles(lose(body, cuts, loss).after)
    .filter((t) => t.group === G.Upper)
    .flatMap((t) => t.points)
    .filter(([x]) =>
      sides.some(
        ([section, wall]) =>
          loss.includes(section) && Math.sign(wall) * (x - wall) > 1e-3,
      ),
    ).length;
}

const torsoLosses: readonly (readonly S[])[] = [
  [S.LEFT_TORSO],
  [S.RIGHT_TORSO],
  [S.LEFT_TORSO, S.RIGHT_TORSO],
  [S.LEFT_TORSO, S.HEAD],
  [S.RIGHT_TORSO, S.HEAD],
  [S.LEFT_TORSO, S.RIGHT_TORSO, S.HEAD],
];
const otherLosses: readonly (readonly S[])[] = [
  ...[
    S.HEAD,
    S.LEFT_UPPER_ARM,
    S.RIGHT_UPPER_ARM,
    S.LEFT_FOREARM,
    S.RIGHT_FOREARM,
    S.LEFT_HAND,
    S.RIGHT_HAND,
    S.LEFT_THIGH,
    S.RIGHT_THIGH,
    S.LEFT_SHIN,
    S.RIGHT_SHIN,
    S.LEFT_FOOT,
    S.RIGHT_FOOT,
  ].map((s) => [s]),
  [S.HEAD, S.LEFT_UPPER_ARM, S.RIGHT_THIGH],
];

type Box = NonNullable<ISectionCut['bounds']>;

/** The body without the upper faces that `drop` picks. */
function dropFaces(
  body: Mesh,
  drop: (points: readonly Point[], material: M) => boolean,
): Mesh {
  return body.map((surface) => {
    if (surface.group !== G.Upper) return surface;
    const { positions, indices, material } = surface;
    const kept: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const face = [indices[i], indices[i + 1], indices[i + 2]];
      const points = face.map(
        (v): Point => [
          positions[3 * v],
          positions[3 * v + 1],
          positions[3 * v + 2],
        ],
      );
      if (!drop(points, material)) kept.push(...face);
    }
    return { ...surface, indices: Uint32Array.from(kept) };
  });
}

/** The body without the armor that lies wholly inside a box. */
const withoutPlate = (body: Mesh, { lo, hi }: Box) =>
  dropFaces(
    body,
    (points, material) =>
      material === M.Armor &&
      points.every((p) =>
        p.every((v, k) => v >= lo[k] - 1e-4 && v <= hi[k] + 1e-4),
      ),
  );

/** A small closed tetrahedron of armor floating inside a plate's box. The
 * wall only shaves the outer eighth of that box, so it never reaches it. */
function withRivet(body: Mesh, { lo, hi }: Box): Mesh {
  const [x, y, z] = lo.map((v, k) => 0.4 * v + 0.6 * hi[k]);
  const size = 0.02;
  return [
    ...body,
    {
      group: G.Upper,
      material: M.Armor,
      positions: Float32Array.from(
        [
          [x, y, z],
          [x + size, y, z],
          [x, y + size, z],
          [x, y, z + size],
        ].flat(),
      ),
      normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: Uint32Array.from([0, 2, 1, 0, 1, 3, 1, 2, 3, 0, 3, 2]),
    },
  ];
}

/** The body less one face of a vent housing, high and ahead of the neck,
 * where only the longer wall cuts through. */
function withHole(body: Mesh, x: number): Mesh {
  let holes = 0;
  const holed = dropFaces(body, (points) => {
    const xs = points.map((p) => p[0]);
    const hit =
      !holes &&
      Math.min(...xs) < x - 0.01 &&
      Math.max(...xs) > x + 0.01 &&
      points.every(([, y, z]) => y > BEHIND_NECK && z > 30);
    if (hit) holes++;
    return hit;
  });
  expect(holes).toBe(1);
  return holed;
}

for (const level of LEVELS) {
  const load = async () => {
    const { body, info } = await loadArcher(level);
    expect(info.sectionIssues).toEqual([]);
    return { body, cuts: info.table.sectionCuts! };
  };

  itWithModels(
    'carries both Archer torso walls to the front and gives each side its belt plate on ' +
      level,
    async () => {
      const { body, cuts } = await load();
      expect(cuts).toHaveLength(21);
      expect(groupBounds(body, G.Upper).hi[1]).toBeCloseTo(FRONT, 3);
      for (const [section, x] of sides) {
        const walls = cuts.filter((c) => c.section === section && isWall(c));
        expect(walls).toHaveLength(1);
        expect(walls[0].plane.point[0]).toBeCloseTo(x, 3);
        expect(walls[0].bounds!.hi[1]).toBeCloseTo(FRONT, 3);
        const plates = cuts.filter((c) => c.section === section && isPlate(c));
        expect(plates).toHaveLength(1);
        expect(plates[0].group).toBe(G.Upper);
      }
      const old = without(cuts);
      expect(archerCutLeftovers('other', body, old)).toBe(old);
      // The fit must stop, not keep the old look, when it cannot be applied.
      const wall = old.find((c) => isWall(c));
      expect(() =>
        archerCutLeftovers(
          'archer-primitive',
          body,
          old.filter((c) => c !== wall),
        ),
      ).toThrow('no bounded wall');
    },
    600000,
  );

  itWithModels(
    'stops the Archer cut fit on a body whose belt plates or vent changed on ' +
      level,
    async () => {
      const { body, cuts } = await load();
      const old = without(cuts);
      const fit = (mesh: Mesh) =>
        archerCutLeftovers('archer-primitive', mesh, old);
      // Undamaged, the old cuts still give the finished ones.
      expect(fit(body)).toEqual(cuts);
      for (const [section] of sides) {
        const plate = cuts.find(
          (c) => c.section === section && isPlate(c),
        )!.bounds!;
        expect(() => fit(withoutPlate(body, plate))).toThrow(
          'no single belt plate in ' + section,
        );
        expect(() => fit(withRivet(body, plate))).toThrow(
          'belt plate not separable, ' + section,
        );
      }
      // The left wall is the one carried forward, through its vent.
      const wall = old.find((c) => c.section === S.LEFT_TORSO && isWall(c))!;
      expect(() => fit(withHole(body, wall.plane.point[0]))).toThrow(
        'the longer torso wall does not close',
      );
    },
    600000,
  );

  itWithModels(
    'sets no piece of the Archer loose and opens no seam with a side torso gone on ' +
      level,
    async () => {
      const { body, cuts } = await load();
      // The same count finds the plates that the old cuts left standing.
      expect(loose(body, without(cuts), [S.LEFT_TORSO])).toHaveLength(1);
      expect(loose(body, without(cuts), [S.RIGHT_TORSO])).toHaveLength(1);
      // And half of the vent stood outside the left wall.
      expect(outboard(body, without(cuts), [S.LEFT_TORSO])).toBeGreaterThan(0);
      for (const loss of torsoLosses) {
        const { after, selected } = lose(body, cuts, loss);
        expect([loss, outboard(body, cuts, loss)]).toEqual([loss, 0]);
        expect([loss, loose(body, cuts, loss)]).toEqual([loss, []]);
        expect([loss, countOpenSeams(body, after, selected)]).toEqual([
          loss,
          0,
        ]);
      }
    },
    600000,
  );

  itWithModels(
    'leaves every Archer loss without a side torso as it was on ' + level,
    async () => {
      const { body, cuts } = await load();
      const digest = (list: readonly ISectionCut[], loss: readonly S[]) =>
        surfaceDigest(lose(body, list, loss).after);
      for (const loss of otherLosses)
        expect([loss, digest(cuts, loss)]).toEqual([
          loss,
          digest(without(cuts), loss),
        ]);
    },
    600000,
  );
}
