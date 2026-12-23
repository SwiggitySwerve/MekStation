/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Box3, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { PointWeld } from '@/components/gameplay/miniatureHierarchy/pointWeld';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import {
  dervishHipArmour,
  findWaistPlate,
  freeHipArmour,
} from '../gallery/dervishHipArmour';
import { newlyLoose } from '../gallery/loosePieces';
import { exerciseLoadout } from '../gallery/refine';
import { readGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { stripMesh } from '../gallery/stripMesh';
import { createGalleryVerifier } from '../gallery/verify';
import { countOpenSeams } from '../gallery/verifySeams';
import {
  drawnTriangles,
  printedHipTops,
  sideShellsOnWaist,
} from './catapult.test-support';
import { DERVISH, loadDervish } from './galleryDervish.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Surfaces = readonly IMiniatureSurface[];

const [LEFT, RIGHT] = BODY_SIDES;
const LOSSES: readonly (readonly S[])[] = [
  ...BODY_SIDES.flatMap((s) => [[s.arm], [s.torso], [s.thigh]]),
  [LEFT.torso, RIGHT.torso],
  [LEFT.thigh, RIGHT.thigh],
  [LEFT.torso, LEFT.thigh],
  [RIGHT.torso, RIGHT.thigh],
  [S.HEAD],
];
// In body units (the body is 49.5 tall). The cuts keep a slot of 0.002.
const NEAR = 0.003;

const shapes = (surfaces: Surfaces, group?: G) =>
  new Set(
    drawnTriangles(surfaces.filter((s) => !group || s.group === group)).map(
      (t) => t.shape,
    ),
  );

/** The faces of the armour that is cut free, which the legs must carry. */
const armour = (strip: Surfaces) => printedHipTops(freeHipArmour(strip));

/** The drawn faces, or those of them whose place in the drawing passes. */
const corners = (
  surfaces: Surfaces,
  drawn: (place: number) => boolean = () => true,
) => {
  let place = 0;
  return surfaces.flatMap(({ positions, indices }) => {
    const faces: Triangle[] = [];
    for (let t = 0; t < indices.length; t += 3)
      if (drawn(place++)) {
        const [a, b, c] = [0, 1, 2].map((k) =>
          new Vector3().fromArray(positions, 3 * indices[t + k]),
        );
        faces.push(new Triangle(a, b, c));
      }
    return faces;
  });
};

/** One text for each drawn face, whichever of its corners comes first. */
const keys = (surfaces: Surfaces, weld: PointWeld) =>
  surfaces.flatMap(({ positions: p, indices }) => {
    const ids = Int32Array.from({ length: p.length / 3 }, (_, v) =>
      weld.add(p[3 * v], p[3 * v + 1], p[3 * v + 2]),
    );
    return Array.from({ length: indices.length / 3 }, (_, t) =>
      [0, 1, 2]
        .map((k) => ids[indices[3 * t + k]])
        .sort((a, b) => a - b)
        .join(),
    );
  });

/** The faces of `from` that `other` does not draw as they are. */
function changed(from: Surfaces, other: Surfaces) {
  const weld = new PointWeld(1024);
  const same = new Set(keys(other, weld));
  const own = keys(from, weld);
  return corners(from, (place) => !same.has(own[place]));
}

/** The faces that can come within `NEAR` of a point. Each face is listed in
 * every upright column of side 1 that its box touches, with room to spare. */
function neighbours(faces: readonly Triangle[]) {
  const reach = 2 * NEAR;
  const columns = new Map<string, { face: Triangle; box: Box3 }[]>();
  for (const face of faces) {
    const box = new Box3()
      .setFromPoints([face.a, face.b, face.c])
      .expandByScalar(reach);
    const { min, max } = box;
    for (let x = Math.floor(min.x); x <= max.x; x++)
      for (let z = Math.floor(min.z); z <= max.z; z++) {
        const column = columns.get(x + ',' + z);
        if (column) column.push({ face, box });
        else columns.set(x + ',' + z, [{ face, box }]);
      }
  }
  return (p: Vector3) =>
    (columns.get(Math.floor(p.x) + ',' + Math.floor(p.z)) ?? [])
      .filter(({ box }) => box.containsPoint(p))
      .map(({ face }) => face);
}
type Neighbours = ReturnType<typeof neighbours>;

/** Points on the face that the given faces do not reach: its corners, the
 * middles of its sides and its centre are tried. */
function astray(face: Triangle, onto: Neighbours) {
  const { a, b, c } = face;
  const points = [
    a,
    b,
    c,
    a.clone().lerp(b, 0.5),
    b.clone().lerp(c, 0.5),
    c.clone().lerp(a, 0.5),
    face.getMidpoint(new Vector3()),
  ];
  const spot = new Vector3();
  return points.filter(
    (p) =>
      !onto(p).some(
        (t) => t.closestPointToPoint(p, spot).distanceToSquared(p) < NEAR ** 2,
      ),
  );
}

/** The legs must stay whole down to here: the hip armour needs as much below
 * it as it is tall. */
function armourFoot(strip: Surfaces) {
  const freed = freeHipArmour(strip);
  return Math.min(
    ...sideShellsOnWaist(freed, stripMesh(freed, G.Upper)).map(
      ({ lo, hi }) => 2 * lo[2] - hi[2],
    ),
  );
}

/** Points where a loss changes the legs above their foot or outside the lost
 * legs. They must still draw every old face there, and no new face may open
 * inside them. */
function strayDamage(
  lost: readonly S[],
  foot: number,
  body: Surfaces,
  after: Surfaces,
) {
  const [before, left] = [body, after].map((s) =>
    s.filter(({ group }) => group === G.Lower),
  );
  const signs = BODY_SIDES.filter((s) => lost.includes(s.thigh));
  const outside = (from: readonly Triangle[], faces: readonly Triangle[]) => {
    const onto = neighbours(faces);
    return from.flatMap((face) => {
      const own = signs.some(({ sign }) =>
        [face.a, face.b, face.c].every((p) => p.x * sign > 0),
      );
      return own && Math.max(face.a.z, face.b.z, face.c.z) <= foot
        ? []
        : astray(face, onto).filter((p) => !own || p.z > foot);
    });
  };
  const gone = changed(before, left),
    made = changed(left, before);
  return [...outside(gone, made), ...outside(made, gone)];
}

for (const level of LEVELS) {
  itWithModels(
    'hands the Dervish hip armour to the legs at ' + level,
    async () => {
      const { strip, body } = await loadDervish(level);
      const freed = freeHipArmour(strip);
      // A flat crown already stands on the waist on each side. It goes along.
      const standing = (surfaces: Surfaces) =>
        sideShellsOnWaist(surfaces, stripMesh(surfaces, G.Upper));
      const crowns = standing(strip),
        all = standing(freed);
      expect(crowns.map(sideOf).sort()).toEqual([-1, 1]);
      expect(all.map(sideOf).sort()).toEqual([-1, -1, 1, 1]);
      const same = (a: (typeof all)[number], b: (typeof all)[number]) =>
        String([...a.lo, ...a.hi]) === String([...b.lo, ...b.hi]);
      const shells = all.filter((s) => !crowns.some((c) => same(s, c)));
      expect(shells.map(sideOf).sort()).toEqual([-1, 1]);
      const { above } = findWaistPlate(strip);
      for (const { lo, hi } of shells) {
        expect(hi[2] - lo[2]).toBeGreaterThan(1.5);
        expect(hi[2]).toBeLessThan(above);
      }
      // The legs group does not turn in a torso twist.
      const faces = armour(strip).flatMap((t) => t.shapes);
      const lower = shapes(body, G.Lower),
        upper = shapes(body, G.Upper);
      expect(faces.length).toBeGreaterThan(100);
      expect(faces.filter((f) => !lower.has(f))).toEqual([]);
      expect(faces.filter((f) => upper.has(f))).toEqual([]);
      expect(sideShellsOnWaist(freed, stripMesh(body, G.Upper))).toHaveLength(
        0,
      );
    },
    600000,
  );

  itWithModels(
    'keeps the Dervish closed, held and its hip armour whole after every loss at ' +
      level,
    async () => {
      const { strip, body, cuts, configuration } = await loadDervish(level);
      const faces = armour(strip).flatMap((t) => t.shapes);
      const foot = armourFoot(strip);
      const intact = surfaceDigest(body);
      const loose = newlyLoose(body);
      for (const lost of LOSSES) {
        const { after, selected } = loseSections(
          body,
          lost,
          cuts,
          configuration,
        );
        const lower = shapes(after, G.Lower);
        expect(selected.length).toBeGreaterThan(0);
        expect(surfaceDigest(after)).not.toBe(intact);
        expect({
          lost,
          open: countOpenSeams(body, after, selected),
          loose: loose(after),
          cut: faces.filter((f) => !lower.has(f)).length,
          stray: strayDamage(lost, foot, body, after),
        }).toEqual({ lost, open: 0, loose: [], cut: 0, stray: [] });
      }
      expect(surfaceDigest(body)).toBe(intact);
    },
    600000,
  );

  itWithModels(
    'moves no surface of the intact Dervish, only divides it, at ' + level,
    async () => {
      const { strip, body } = await loadDervish(level);
      const { under, walls, above, inner, outer } = findWaistPlate(strip);
      const gone = changed(strip, body),
        made = changed(body, strip);
      // Every point of a face that was divided or moved between groups is
      // still drawn.
      const all = neighbours(corners(body));
      expect(gone.flatMap((f) => astray(f, all))).toEqual([]);
      // Every new face is a piece of an old one, or closes a cut.
      const planes = [
        ...[above, above + 0.002, under - 0.01, under - 0.012].map(
          (z) => (p: Vector3) => p.z - z,
        ),
        ...[-1, 1].flatMap((sign, i) => {
          const wall = walls[i].offset + walls[i].rise * above + 0.01;
          return [inner, outer, wall, wall + 0.002].map(
            (x) => (p: Vector3) => p.x - sign * x,
          );
        }),
      ];
      const caps = (f: Triangle) =>
        planes.some((d) => [f.a, f.b, f.c].every((p) => Math.abs(d(p)) < 1e-4));
      expect(made.length).toBeGreaterThan(0);
      const old = neighbours(gone);
      expect(
        made.filter((f) => !caps(f)).flatMap((f) => astray(f, old)),
      ).toEqual([]);
    },
    600000,
  );

  itWithModels(
    'keeps the measurement checks on the handed Dervish at ' + level,
    async () => {
      const { strip, body, row, print, variantIds } = await loadDervish(level);
      const { configuration, rearLocations } = print.geometry;
      const open = createGalleryVerifier(strip, row.table, level, TONNAGE);
      const handed = createGalleryVerifier(body, row.table, level, TONNAGE);
      const probe = exerciseLoadout(configuration, rearLocations);
      expect(handed.checkLoadout(probe)).toEqual(row.probeIssues);
      const loadouts = [row.customLoadout];
      expect(variantIds).toContain('dervish-dv-9d');
      for (const id of [DERVISH, ...variantIds])
        loadouts.push((await readGalleryRoster(id, C.BIPED)).loadout);
      for (const loadout of loadouts) {
        expect(handed.checkLoadout(loadout)).toEqual(
          open.checkLoadout(loadout),
        );
        const on = (bodySurfaces: Surfaces) =>
          assembleCustomMount({
            tonnage: TONNAGE,
            assetId: DERVISH,
            level,
            bodySurfaces,
            table: row.table,
            loadout,
          }).placements;
        expect(on(body)).toEqual(on(strip));
      }
      expect(handed.checkLoadout(loadouts[1])).toEqual([]);
      expect(handed.checkSections()).toEqual([]);
      expect(row.sectionIssues).toEqual([]);
    },
    600000,
  );

  itWithModels(
    'stops on a Dervish it does not recognise, at ' + level,
    async () => {
      const { strip, cuts } = await loadDervish(level);
      const plate = findWaistPlate(strip);
      const run = (body: Surfaces) => () =>
        dervishHipArmour(DERVISH, level, body, cuts);
      /** The upper body with some of its corners moved. */
      const moved = (move: (p: number[]) => number[] | undefined) =>
        strip.map((s) => {
          if (s.group !== G.Upper) return s;
          const positions = Float32Array.from(s.positions);
          for (let i = 0; i < positions.length; i += 3) {
            const to = move([positions[i], positions[i + 1], positions[i + 2]]);
            if (to) positions.set(to, i);
          }
          return { ...s, positions };
        });
      /** The upper body without the faces centred where `lost` says. */
      const without = (lost: (x: number, z: number) => boolean) =>
        strip.map((s) => {
          if (s.group !== G.Upper) return s;
          const indices: number[] = [];
          for (let i = 0; i < s.indices.length; i += 3) {
            const face = Array.from(s.indices.subarray(i, i + 3));
            const at = (d: number) =>
              face.reduce((sum, v) => sum + s.positions[3 * v + d], 0) / 3;
            if (!lost(at(0), at(2))) indices.push(...face);
          }
          return { ...s, indices: Uint32Array.from(indices) };
        });
      // A leg cut that is not the measured one, on the measured body.
      const higher = cuts.map((c) =>
        c.group === G.Lower && c.plane
          ? {
              ...c,
              plane: {
                ...c.plane,
                point: [
                  c.plane.point[0],
                  c.plane.point[1],
                  c.plane.point[2] + 0.01,
                ] as const,
              },
            }
          : c,
      );
      expect(() => dervishHipArmour(DERVISH, level, strip, higher)).toThrow(
        /left-thigh: not the measured legs, but \w{64}$/,
      );

      const [{ offset, rise }] = plate.walls;
      const wall = offset + rise * plate.above;

      expect(run(moved(([x, y, z]) => [x, y, z + 1.2]))).toThrow(
        'Dervish hip armour: no waist plate underside',
      );
      expect(
        run(
          moved(([x, y, z]) =>
            z < plate.above + 0.5 && x < -5 && x > -5.7
              ? [x - 0.1, y, z]
              : undefined,
          ),
        ),
      ).toThrow('Dervish hip armour: the two walls of the waist plate do not');
      // A face in the air beyond the armour, where the outer cut passes.
      const stray = {
        ...strip.find((s) => s.group === G.Upper)!,
        positions: Float32Array.from([
          ...[plate.outer - 0.5, 0, 27],
          ...[plate.outer + 0.5, 0, 27],
          ...[plate.outer, 1, 27.2],
        ]),
        normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: Uint32Array.from([0, 1, 2]),
      };
      expect(run([...strip, stray])).toThrow(
        'Dervish hip armour: the outer end of the armour is not clear',
      );
      const armourOn = (sides: readonly number[]) => (x: number, z: number) =>
        sides.includes(Math.sign(x)) &&
        Math.abs(x) > 5.7 &&
        Math.abs(x) < 11.3 &&
        z < plate.above;
      expect(run(without(armourOn([1])))).toThrow(
        /Dervish hip armour: cutting the armour free left \d+ edges open/,
      );
      // With both gone, some levels find no shared gap before the cuts.
      expect(run(without(armourOn([-1, 1])))).toThrow(
        /Dervish hip armour: (cutting the armour free|the two sides share no gap)/,
      );
      // The armour's top reaches past the gap under the torso.
      expect(
        run(
          moved(([x, y, z]) =>
            Math.abs(x) > wall + 0.1 &&
            Math.abs(x) < plate.outer &&
            z > plate.above - 0.3 &&
            z < plate.above
              ? [x, y, z + 0.3]
              : undefined,
          ),
        ),
      ).toThrow('Dervish hip armour: no clear gap over the armour');
    },
    600000,
  );
}

itWithModels(
  'gives every other model the Dervish step back the array it gave',
  async () => {
    const { strip, cuts } = await loadDervish(LEVELS[0]);
    for (const other of [
      DERVISH + '-alternate',
      'clint-clnt-2-3t',
      'catapult-cplt-k2',
    ])
      expect(dervishHipArmour(other, LEVELS[0], strip, cuts)).toBe(strip);
  },
  600000,
);
