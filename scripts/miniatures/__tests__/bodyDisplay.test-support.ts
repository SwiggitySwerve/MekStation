/** @spec docs/miniature-weapon-mounts.md
 * Check the actual GLB, where a reduced socket can be closed by its own wall.
 */
import { Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  defaultBipedSectionCuts,
  segmentBodySurfaces,
} from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';
import type { IBodyUnderTest } from './bodyFiles.test-support';

import { isSolid, weldCorners } from '../bodies/measure';
import {
  fromIndexed,
  mapVertices,
  mul,
  type IPart,
  type Mesh,
  type Vec3,
} from '../bodies/mesh';
import { TRIANGLE_TARGETS } from '../convert';
import { encodeMiniature } from '../encode';
import { tallyEdges } from '../gallery/edgeTally';
import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { createGalleryVerifier } from '../gallery/verify';
import { modelTreatment } from '../recipes';
import { converted } from './bodyConversion.test-support';

interface IDisplayBody {
  readonly parts: readonly IPart[];
  readonly checkSections: () => readonly string[];
  readonly afterLoss: (section: SectionId) => readonly IPart[];
}

export interface IDisplayChecks {
  readonly tonnage: number;
  readonly tests: (read: () => IDisplayBody) => void;
}

export function bodyCuts(
  surfaces: readonly IMiniatureSurface[],
  chassisId: string,
  missing: readonly SectionId[],
): GalleryTable {
  const sectionCuts = defaultBipedSectionCuts(surfaces).filter(
    (c) => !missing.includes(c.section),
  );
  return finalizeLimbCuts(
    {
      version: 1,
      source: ChassisSource.GALLERY_CANDIDATE,
      configuration: MechConfiguration.BIPED,
      chassisId,
      sections: sectionCuts.map((c) => c.section),
      joints: [],
      hardpoints: [],
      sectionCuts,
    },
    surfaces,
    [],
    [],
    () => [],
  ).table;
}

interface IFaceHit {
  readonly name: string;
  readonly distance: number;
  readonly front: boolean;
}

/** Keep both sides when casting. Culling back faces would hide a fold. */
export function firstFace(
  parts: readonly IPart[],
): (from: Vec3, dir: Vec3) => IFaceHit {
  const triangles = parts.flatMap(({ name, mesh }) =>
    mesh.map(([a, b, c]) => ({
      name,
      tri: new Triangle(
        new Vector3(...a),
        new Vector3(...b),
        new Vector3(...c),
      ),
    })),
  );
  return (from: Vec3, dir: Vec3) => {
    const ray = new Ray(new Vector3(...from), new Vector3(...dir));
    const point = new Vector3();
    let closest: IFaceHit | undefined;
    for (const { name, tri } of triangles) {
      if (!ray.intersectTriangle(tri.a, tri.b, tri.c, false, point)) continue;
      const distance = point.distanceTo(ray.origin);
      if (!closest || distance < closest.distance)
        closest = {
          name,
          distance,
          front: tri.getNormal(new Vector3()).dot(ray.direction) < 0,
        };
    }
    if (!closest) throw Error('No hit from ' + from.join());
    return closest;
  };
}

export function describeDisplay(
  loaded: IBodyUnderTest,
  id: string,
  waist: number,
  missing: readonly SectionId[],
  { tonnage, tests }: IDisplayChecks,
): void {
  const { original, sha256 } = loaded.body;
  const entry = { id, name: id, original, sha256 };
  const profile = modelTreatment(
    {
      sourceId: id,
      referenceId: id,
      models: [entry],
      source: { author: '', title: '', listing: '', license: '' },
      treatment: {
        waist,
        forward: '+y',
        useSourceOrigin: true,
        pivot: [0, 0],
        cockpit: [0, 0, 90, 5, 5],
      },
    },
    tonnage,
    entry,
  );
  describe.each(LEVELS)('%s GLB', (level) => {
    let display: IDisplayBody;
    let actual: IPart[];
    beforeAll(async () => {
      const target = TRIANGLE_TARGETS[level];
      const { surfaces, owners, height } = await converted(
        loaded,
        waist,
        target,
        profile,
      );
      const identity = { id, sourceHash: sha256, level };
      const table = bodyCuts(surfaces, id, missing);
      const bytes = encodeMiniature(surfaces, {
        ...identity,
        credit: id,
        points: table,
      });
      const decoded = decodeBody(bytes, identity);
      expect(decoded.points).toEqual(table);
      const collect = (input: readonly IMiniatureSurface[]) => {
        const map = new Map<string, Mesh>();
        for (const surface of input)
          for (const face of fromIndexed(surface)) {
            const name = owners.get(face[0].join());
            if (!name || face.some((p) => owners.get(p.join()) !== name))
              throw Error('Unknown or mixed triangle');
            if (!map.has(name)) map.set(name, []);
            map.get(name)!.push(face);
          }
        return Array.from(map, ([name, mesh]) => ({ name, mesh }));
      };
      // Measurements in the model's units, after conversion at its own tonnage.
      const normalize = (parts: IPart[]) =>
        parts.map(({ name, mesh }) => ({
          name,
          mesh: mapVertices(mesh, (p) => mul(p, 100 / height)),
        }));
      actual = collect(decoded.surfaces);
      display = {
        parts: normalize(actual),
        checkSections: () =>
          createGalleryVerifier(
            decoded.surfaces,
            table,
            level,
            tonnage,
          ).checkSections(),
        afterLoss: (section) => {
          const result = segmentBodySurfaces(
            decoded.surfaces,
            [section],
            table.sectionCuts,
          );
          expect(result.capTriangles).toBe(0);
          return normalize(collect(result.surfaces));
        },
      };
    }, 30000);

    it('retains one closed outward fitting per source part without doubled faces', () => {
      expect(actual).toHaveLength(loaded.parts.length);
      const failed = actual.filter(({ mesh }) => {
        const { points, indices } = weldCorners(mesh);
        return (
          tallyEdges(indices, mesh.keys(), points.length).some(
            (e) => e.faces.length !== 2 || e.balance !== 0,
          ) || !isSolid(mesh)
        );
      });
      expect(failed.map((p) => p.name)).toEqual([]);
    }, 30000);
    tests(() => display);
  });
}
