/**
 * Owner ruling 2026-12-21 ("Armour plate cap"): below the seated laser, the
 * trimmed UrbanMech twin-lens socket is covered by an armour plate flush
 * with the old lens faces, and the plate leaves with the left arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { pairedArmCradle } from '../gallery/armCradle';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { pairedArmOptics } from '../gallery/pairedArmOptics';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import {
  urbanmechLensPlate,
  urbanmechUpperLens,
} from '../gallery/urbanmechUpperLens';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const variants = ['r60', 'r60l', 'r63', 'r68', 'r69', 'r70', 'r80'].map(
  (v) => 'urbanmech-um-' + v,
);
const modelId = 'urbanmech-metro-1';
// The trim leaves one flat Frame cap at y 7.056, x -13.71 to -11.844 and
// z 33.615 to 38.149 on both meshes. The upper lens apex is at
// (-12.778, 8.011, 36.651) and the lower one at (-12.778, 7.828, 34.789).
const CAP = { y: 7.056, x: [-13.71, -11.844], z: [33.615, 38.149] };
const LOWER_APEX = { x: -12.778, y: 7.828, z: 34.789 };

async function measure() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], variants);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  let print;
  for (const p of galleryPrints(job, recipes, rosters, directory))
    if (p.asset.id === modelId) {
      print = p;
      break;
    }
  if (!print) throw Error('Missing print ' + modelId);
  const { asset, geometry, stockId, stock } = print;
  const bare = pairedArmOptics(print) ?? pairedArmCradle(print);
  const arm = urbanmechLensPlate(asset.id, bare);
  if (!bare || !arm) throw Error('Missing arm optic preview');
  const input = {
    asset,
    body: job.body,
    geometry,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    heldInstances: stock.map(({ roster }) => roster.heldTool),
    secondInstances: stock.map(({ roster }) => roster.secondTool),
    alternateTools: stock.map(({ alternate }) => alternate),
    views: false,
    armOptic: urbanmechUpperLens(asset.id, arm.optic),
  };
  const studio = await measureLevel(input, MountLevel.Studio, arm.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    arm.board,
    studio.record.table.hardpoints,
  );
  return { job, recipes, directory, input, bare, arm, studio, board };
}
let source: ReturnType<typeof measure> | undefined;

type Point = readonly [number, number, number];

/** Upper-group Armor vertices in front of the cap, inside its outline. */
function plateVertices(surfaces: readonly IMiniatureSurface[]): Point[] {
  const out: Point[] = [];
  for (const { group, material, positions: p } of surfaces)
    if (group === G.Upper && material === M.Armor)
      for (let i = 0; i < p.length; i += 3)
        if (
          p[i] > CAP.x[0] - 0.05 &&
          p[i] < CAP.x[1] + 0.05 &&
          p[i + 1] > CAP.y - 0.05 &&
          p[i + 2] > CAP.z[0] - 0.2 &&
          p[i + 2] < CAP.z[1]
        )
          out.push([p[i], p[i + 1], p[i + 2]]);
  return out;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'plates the UrbanMech lens socket below the laser on ' + level,
    async () => {
      const { bare, arm, input, ...measured } = await (source ??= measure());
      const { surfaces: body, record, stockIssues } = measured[level];
      const { table, sectionIssues, customIssues, armOptic } = record;
      expect(sectionIssues).toEqual([]);
      expect(customIssues).toEqual([]);
      expect(stockIssues).toEqual(variants.map(() => []));
      // The laser stays on the upper lens.
      expect(armOptic!.frame.origin[2]).toBeCloseTo(36.651, 2);
      const [, uy, uz] = armOptic!.frame.origin;
      const [, fy, fz] = armOptic!.frame.forward;
      const [, vy, vz] = armOptic!.frame.up;
      const up = ([, y, z]: Point) => (y - uy) * vy + (z - uz) * vz;
      const ahead = ([, y, z]: Point) => (y - uy) * fy + (z - uz) * fz;

      // Without the plate the socket is bare; with it, one chamfered
      // octagonal plate, eight corners on its face and eight on its back.
      expect(plateVertices(bare[level].strip.surfaces)).toEqual([]);
      const plate = plateVertices(body);
      const keys = new Set(plate.map((p) => p.map((v) => v.toFixed(4)).join()));
      expect(keys.size).toBe(16);
      // Every plate face is wound toward its own normal, so none of them
      // is culled from the side it faces.
      const added = arm[level].strip.surfaces.at(-1)!;
      expect(added.indices.length).toBeGreaterThan(0);
      for (let i = 0; i < added.indices.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) =>
          new Vector3().fromArray(added.positions, 3 * added.indices[i + k]),
        );
        const normal = new Vector3().fromArray(
          added.normals,
          3 * added.indices[i],
        );
        expect(b.sub(a).cross(c.sub(a)).dot(normal)).toBeGreaterThan(0);
      }
      expect(plate.filter((p) => Math.abs(ahead(p)) < 1e-3)).toHaveLength(
        plate.length / 2,
      );

      // Flush: the front face is the plane through both old lens apices,
      // the plane the laser's muzzle sits on.
      const mesh = stripMesh(body, G.Upper);
      const apex = frontFace(mesh, undefined, LOWER_APEX.x, LOWER_APEX.z, 1);
      expect(mesh.materialByTriangle[apex.triangle!]).toBe(M.Armor);
      expect(apex.depth).toBeCloseTo(LOWER_APEX.y, 2);
      expect(Math.max(...plate.map(ahead))).toBeCloseTo(0, 3);

      // No Frame cap shows anywhere below the laser: the plate covers the
      // middle and the full lower bezel width, and the housing shows at the
      // chamfered corners.
      const top = Math.max(...plate.map(up));
      const topZ = uz + top * vz;
      expect(topZ).toBeGreaterThan(CAP.z[0] + 2.2);
      const seen = (x: number, z: number) =>
        mesh.materialByTriangle[frontFace(mesh, undefined, x, z, 1).triangle!];
      for (let x = CAP.x[0] + 0.02; x < CAP.x[1]; x += 0.1)
        for (let z = CAP.z[0] + 0.02; z < topZ - 0.02; z += 0.05)
          expect([x, z, seen(x, z)]).not.toEqual([x, z, M.Frame]);
      for (let z = CAP.z[0] + 0.02; z < topZ - 0.02; z += 0.05)
        expect([z, seen(LOWER_APEX.x, z)]).toEqual([z, M.Armor]);
      for (let x = CAP.x[0] + 0.02; x < CAP.x[1]; x += 0.1)
        expect([x, seen(x, LOWER_APEX.z)]).toEqual([x, M.Armor]);

      // The plate never covers the laser, for every stock laser. The laser
      // reaches below the plate's top edge: its bore is above the plate and
      // its front stands ahead of the plate over the whole overlap.
      const intact = new Set(
        body.flatMap(({ positions: p }) =>
          Array.from({ length: p.length / 3 }, (_, i) =>
            [p[3 * i], p[3 * i + 1], p[3 * i + 2]]
              .map((v) => v.toFixed(4))
              .join(),
          ),
        ),
      );
      for (const loadout of input.loadouts) {
        const mount = assembleCustomMount({
          tonnage: input.body.tonnage,
          assetId: modelId,
          level,
          bodySurfaces: body,
          table,
          loadout,
        });
        expect(
          mount.placements.filter((p) => p.hardpointId === 'la-front'),
        ).toHaveLength(1);
        const key = (v: Point) => v.map((n) => n.toFixed(4)).join();
        const added = (v: Point) =>
          Math.abs(v[0] - LOWER_APEX.x) < 1.5 &&
          v[2] > CAP.z[0] - 1 &&
          v[2] < CAP.z[1] + 2 &&
          !intact.has(key(v));
        const gun: Point[] = [];
        const faces: Vector3[][] = [];
        for (const { positions: p, indices } of mount.surfaces) {
          const at = (i: number): Point => [
            p[3 * i],
            p[3 * i + 1],
            p[3 * i + 2],
          ];
          for (let i = 0; i < p.length / 3; i++)
            if (added(at(i))) gun.push(at(i));
          for (let i = 0; i < indices.length; i += 3) {
            const corners = [0, 1, 2].map((k) => at(indices[i + k]));
            if (corners.every(added))
              faces.push(corners.map((v) => new Vector3(...v)));
          }
        }
        expect(gun.length).toBeGreaterThan(100);
        const heights = gun.map(up);
        const low = Math.min(...heights);
        expect(low).toBeLessThan(top);
        expect((low + Math.max(...heights)) / 2).toBeGreaterThan(top);
        // Look back along the bore at the part of the laser below the top
        // edge: the frontmost point of the laser is ahead of the plate face.
        const back = new Vector3(0, -fy, -fz);
        const xs = gun.map((v) => v[0]);
        const hidden: number[][] = [];
        let seenBelow = 0;
        for (let x = Math.min(...xs) + 0.005; x < Math.max(...xs); x += 0.02)
          for (let h = low + 0.005; h < top; h += 0.02) {
            const ray = new Ray(
              new Vector3(x, uy + h * vy + 50 * fy, uz + h * vz + 50 * fz),
              back,
            );
            let front = -Infinity;
            const hit = new Vector3();
            for (const [a, b, c] of faces)
              if (ray.intersectTriangle(a, b, c, false, hit))
                front = Math.max(front, ahead(hit.toArray()));
            if (front === -Infinity) continue;
            seenBelow++;
            if (front <= 0) hidden.push([x, h, front]);
          }
        expect(seenBelow).toBeGreaterThan(0);
        expect(hidden).toEqual([]);
      }

      // The plate goes with the left arm and stays for every other loss.
      const roots = [...new Set(table.sectionCuts!.map((c) => c.section))];
      expect(roots).toContain(S.LEFT_UPPER_ARM);
      for (const root of roots) {
        const gone = sectionSubtree(root, C.BIPED);
        const lost = segmentBodySurfaces(body, gone, table.sectionCuts!);
        const kept = plateVertices(lost.surfaces).length;
        if (gone.includes(S.LEFT_UPPER_ARM))
          expect([root, kept]).toEqual([root, 0]);
        else expect([root, kept]).toEqual([root, plate.length]);
        expect([
          root,
          countOpenSeams(
            body,
            lost.surfaces,
            table.sectionCuts!.filter((c) => gone.includes(c.section)),
          ),
        ]).toEqual([root, 0]);
      }
    },
    240000,
  );

itWithModels(
  'gallery preparation draws the plated socket',
  async () => {
    const { job, recipes, directory, studio, board } = await (source ??=
      measure());
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(modelId);
    expect(record.levels.studio.surfaceHash).toBe(
      surfaceDigest(studio.surfaces),
    );
    expect(record.levels.board.surfaceHash).toBe(surfaceDigest(board.surfaces));
    expect(record.variants.every((v) => v.clear)).toBe(true);
  },
  240000,
);
