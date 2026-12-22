/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { jagermechTorsoCuts } from '../gallery/jagermechTorsoCuts';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'jagermech-jm6-s';
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  const { record } = await prepareBody(job, recipes, directory, false);
  return { print, record };
}
let pending: ReturnType<typeof read> | undefined;

async function load(level: (typeof LEVELS)[number]) {
  const { print, record } = await (pending ??= read());
  expect(record.modelId).toBe('jagermech-rangefinder');
  const body = print[level].strip.surfaces;
  const info = record.levels[level];
  expect(surfaceDigest(body)).toBe(info.surfaceHash);
  return {
    original: print[level].original,
    body,
    cuts: info.table.sectionCuts!,
  };
}

/** A loose piece is a welded upper-body shell under one square model unit.
 * The smallest separate piece of the artist print has 16.7. */
function loose(mesh: readonly IMiniatureSurface[]) {
  const data = stripMesh(mesh, G.Upper);
  const corner = (at: number) =>
    new Vector3().fromArray(data.positions, 3 * data.indices[at]);
  return data.shells
    .filter(
      ({ triangles }) =>
        triangles.reduce(
          (sum, t) =>
            sum +
            new Triangle(
              corner(3 * t),
              corner(3 * t + 1),
              corner(3 * t + 2),
            ).getArea(),
          0,
        ) < 1,
    )
    .map(({ lo, hi }) => ({ lo, hi }));
}

// Beside the side torso planes the hull ends at Z 47.5 and the antenna tips
// start at Z 49.7. Everything above this height is antenna.
const ANTENNA = 48.5;

/** Area and width of the upper body above the antenna floor, independent of
 * how a clip re-triangulates it. */
function antenna(mesh: readonly IMiniatureSurface[]) {
  let area = 0,
    left = Infinity,
    right = -Infinity;
  for (const s of mesh)
    if (s.group === G.Upper)
      for (let t = 0; t < s.indices.length; t += 3) {
        const face = [0, 1, 2].map((k) =>
          new Vector3().fromArray(s.positions, 3 * s.indices[t + k]),
        );
        const kept: Vector3[] = [];
        face.forEach((a, i) => {
          const b = face[(i + 1) % 3];
          if (a.z >= ANTENNA) kept.push(a);
          if ((a.z - ANTENNA) * (b.z - ANTENNA) < 0)
            kept.push(a.clone().lerp(b, (ANTENNA - a.z) / (b.z - a.z)));
        });
        for (let i = 2; i < kept.length; i++)
          area += new Triangle(kept[0], kept[i - 1], kept[i]).getArea();
        for (const { x } of kept) {
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
      }
  return { area, left, right };
}

/** How far the hull below the antenna still reaches toward a lost side. */
function reach(mesh: readonly IMiniatureSurface[], sign: number) {
  let far = -Infinity;
  for (const s of mesh)
    if (s.group === G.Upper)
      for (let i = 0; i < s.positions.length; i += 3)
        if (s.positions[i + 2] < ANTENNA)
          far = Math.max(far, sign * s.positions[i]);
  return far;
}

// Where each cut face sits, measured outward. Only the studio left one moved,
// from 6.261, to take the loose chip with it.
const FACE = {
  board: { [S.LEFT_TORSO]: 6.166, [S.RIGHT_TORSO]: 6.385 },
  studio: { [S.LEFT_TORSO]: 6.199, [S.RIGHT_TORSO]: 6.387 },
};

/** The side torso cuts as they were measured: no height limit, and the studio
 * left plane outside the fin. */
function unfitted(
  cuts: readonly ISectionCut[],
  level: (typeof LEVELS)[number],
): readonly ISectionCut[] {
  return cuts.map((cut) => {
    if (cut.section !== S.LEFT_TORSO && cut.section !== S.RIGHT_TORSO)
      return cut;
    const { bounds: _bounds, clipBounds: _clip, plane, ...rest } = cut;
    const [x, y, z] = plane.point;
    const moved = level === 'studio' && cut.section === S.LEFT_TORSO;
    return {
      ...rest,
      plane: { ...plane, point: [moved ? -6.261431884765625 : x, y, z] },
    };
  });
}

function lose(
  body: readonly IMiniatureSurface[],
  section: S,
  cuts: readonly ISectionCut[],
) {
  const lost = sectionSubtree(section, C.BIPED);
  return {
    after: segmentBodySurfaces(body, lost, cuts).surfaces,
    own: cuts.filter((c) => lost.includes(c.section)),
  };
}

for (const level of LEVELS) {
  for (const [section, sign] of [
    [S.LEFT_TORSO, -1],
    [S.RIGHT_TORSO, 1],
  ] as const) {
    itWithModels(
      'leaves no loose JagerMech piece after ' + section + ' on ' + level,
      async () => {
        const { original, body, cuts } = await load(level);
        if (original) expect(loose(original)).toEqual([]);
        expect(loose(body)).toEqual([]);
        const { after, own } = lose(body, section, cuts);
        expect(loose(after)).toEqual([]);
        expect(reach(after, sign)).toBeCloseTo(FACE[level][section], 2);
        expect(countOpenSeams(body, after, own)).toBe(0);
      },
      600000,
    );

    itWithModels(
      'keeps the JagerMech antenna after ' + section + ' on ' + level,
      async () => {
        const { body, cuts } = await load(level);
        const whole = antenna(body);
        // Both tips reach past the side torso planes.
        expect(whole.left).toBeLessThan(-6.5);
        expect(whole.right).toBeGreaterThan(6.5);
        const left = antenna(lose(body, section, cuts).after);
        expect(left.left).toBeCloseTo(whole.left, 3);
        expect(left.right).toBeCloseTo(whole.right, 3);
        expect(left.area).toBeCloseTo(whole.area, 2);
      },
      600000,
    );
  }

  itWithModels(
    'refits the JagerMech cuts only on ' + level,
    async () => {
      const { body, cuts } = await load(level);
      const original = unfitted(cuts, level);
      expect(
        jagermechTorsoCuts('jagermech-rangefinder', body, original),
      ).toEqual(cuts);
      expect(jagermechTorsoCuts('atlas-r3', body, original)).toBe(original);
    },
    600000,
  );
}
