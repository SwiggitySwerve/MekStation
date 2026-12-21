/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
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
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function read(id: string) {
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

function points(mesh: readonly IMiniatureSurface[], group: G, material?: M) {
  const out: [number, number, number][] = [];
  for (const s of mesh)
    if (s.group === group && (!material || s.material === material))
      for (let i = 0; i < s.positions.length; i += 3)
        out.push([s.positions[i], s.positions[i + 1], s.positions[i + 2]]);
  return out;
}

/** Total triangle area, which survives the re-indexing a clip performs. */
function area(mesh: readonly IMiniatureSurface[], group: G, material: M) {
  let total = 0;
  for (const s of mesh)
    if (s.group === group && s.material === material)
      for (let t = 0; t < s.indices.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => 3 * s.indices[t + k]);
        const p = s.positions;
        const u = [0, 1, 2].map((i) => p[b + i] - p[a + i]);
        const v = [0, 1, 2].map((i) => p[c + i] - p[a + i]);
        total +=
          Math.hypot(
            u[1] * v[2] - u[2] * v[1],
            u[2] * v[0] - u[0] * v[2],
            u[0] * v[1] - u[1] * v[0],
          ) / 2;
      }
  return total;
}

/** The primary side wall: the upper torso plane that reaches lowest. */
function wall(cuts: readonly ISectionCut[], section: S) {
  const walls = cuts.filter(
    (c) =>
      c.section === section &&
      c.group === G.Upper &&
      Math.abs(c.plane.normal[0]) > 0.9,
  );
  return walls.sort(
    (a, b) => (a.bounds?.lo[2] ?? -Infinity) - (b.bounds?.lo[2] ?? -Infinity),
  )[0];
}

// The conversion waist sits above the leg armor. The band of frame
// between them is the underside of the torso. On a side torso loss no
// part of that band may remain outboard of the torso's own wall, taken
// where the wall crosses the waist (the Atlas right wall leans).
const cases = [
  ['archer-arc-2r', 'archer-primitive'],
  ['atlas-as7-d', 'atlas-r3'],
] as const;
for (const [id, model] of cases) {
  let pending: ReturnType<typeof read> | undefined;
  for (const level of LEVELS)
    itWithModels(
      'trims the ' + model + ' waist band with each side torso on ' + level,
      async () => {
        const { print, record } = await (pending ??= read(id));
        expect(record.modelId).toBe(model);
        const body = print[level].strip.surfaces;
        const info = record.levels[level];
        expect(surfaceDigest(body)).toBe(info.surfaceHash);
        const cuts = info.table.sectionCuts!;
        const armor = Math.max(
          ...points(body, G.Lower, M.Armor).map((p) => p[2]),
        );
        const waist = Math.max(...points(body, G.Lower).map((p) => p[2]));
        expect(waist - armor).toBeGreaterThan(1);
        for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
          const { point: o, normal: n } = wall(cuts, section).plane;
          const edge = o[0] + (n[1] * o[1] - n[2] * (waist - o[2])) / n[0];
          const outboard = ([x]: readonly number[]) =>
            Math.sign(n[0]) * (x - edge);
          const band = (mesh: readonly IMiniatureSurface[]) =>
            points(mesh, G.Lower).filter(
              (p) => p[2] > armor + 0.05 && outboard(p) > 1e-3,
            ).length;
          expect(band(body)).toBeGreaterThan(0);
          const lost = sectionSubtree(section, C.BIPED);
          const after = segmentBodySurfaces(body, lost, cuts).surfaces;
          expect(band(after)).toBe(0);
          expect(
            countOpenSeams(
              body,
              after,
              cuts.filter((c) => lost.includes(c.section)),
            ),
          ).toBe(0);
          // The leg armor below the band stays whole.
          const legs = (mesh: readonly IMiniatureSurface[]) =>
            area(mesh, G.Lower, M.Armor);
          expect(legs(after)).toBeCloseTo(legs(body), 4);
        }
        // An arm or a leg loss never reaches the waist band.
        for (const section of [S.LEFT_UPPER_ARM, S.LEFT_THIGH]) {
          const lost = sectionSubtree(section, C.BIPED);
          const after = segmentBodySurfaces(body, lost, cuts).surfaces;
          const band = (mesh: readonly IMiniatureSurface[]) =>
            points(mesh, G.Lower).filter((p) => p[2] > armor + 0.05).length;
          expect(band(after)).toBe(band(body));
        }
      },
      600000,
    );
}
