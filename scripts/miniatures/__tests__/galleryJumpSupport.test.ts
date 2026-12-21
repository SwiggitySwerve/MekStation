/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { liveEdges } from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  legChainsForConfiguration,
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { clearArmShards } from '../gallery/cutsShard';
import { readGalleryJobs } from '../gallery/inputs';
import { detailComparison } from '../gallery/registration';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

type Body = readonly IMiniatureSurface[];
function floorEdges(body: Body) {
  const { indices, positions: p } = stripMesh(body, G.Lower);
  const floor: [number, number][] = [];
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1];
    if (!p[3 * a + 2] && !p[3 * b + 2]) floor.push([a, b]);
  }
  return liveEdges(floor, { preserveMultiplicity: true }).edges.length;
}
function vertices(
  body: Body,
  include: (x: number, y: number, z: number) => boolean,
) {
  const points = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const v of indices) {
      const x = p[3 * v],
        y = p[3 * v + 1],
        z = p[3 * v + 2];
      if (include(x, y, z)) points.add(pointKey(x, y, z));
    }
  return points;
}

itWithModels(
  'fits the raised Ostscout legs above the plume and the reaching arm below its antenna',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['ostscout-ott-7j']);
    const rosters = new Map();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.asset.id).toBe('ostscout-mid-jump');
    let reference: ISeatHardpoint[] | undefined;
    for (const {
      strip: { surfaces: body, removals },
    } of [print.studio, print.board]) {
      const digest = surfaceDigest(body);
      const seed = fitGalleryCuts(body, print.geometry);
      const cuts = refineGalleryCuts(body, print.geometry, seed);
      const holes = floorEdges(body);
      expect(holes).toBeGreaterThan(0);
      const repair = repairLegs(body, cuts, C.BIPED);
      expect(repair).toBeDefined();
      const { surfaces: prepared, cuts: plan, repairs } = repair!;
      expect(repairs).toMatchObject([
        { kind: 'base-cap', triangles: holes - 2, contact: 'welded-plume' },
      ]);
      expect(prepared).toHaveLength(body.length + 1);
      expect(body.every((s, i) => prepared[i] === s)).toBe(true);
      expect(surfaceDigest(prepared.slice(0, -1))).toBe(digest);
      const cap = prepared.at(-1)!;
      expect(cap.material).toBe(M.Frame);
      expect(
        cap.indices.every(
          (v) =>
            cap.positions[3 * v + 2] === 0 && cap.normals[3 * v + 2] === -1,
        ),
      ).toBe(true);
      expect(floorEdges(prepared)).toBe(0);
      const cutsWithArms = clearArmShards(prepared, plan, C.BIPED);
      const seats = fitGallerySeats(
        prepared,
        print.geometry,
        cutsWithArms,
        removals,
        reference,
      );
      const forearm = seats.find((s) => s.id === 'la-front')!;
      expect(forearm.section).toBe(S.LEFT_FOREARM);
      if (reference) {
        const contact = detailComparison(reference, seats).find(
          (d) => d.id === forearm.id,
        )!;
        expect(contact.issue).toBeUndefined();
        expect(contact.shift).toBeLessThan(0.1);
      }
      reference = seats;
      const mast = vertices(body, (x, _y, z) => x < -7 && z > 38);
      const palm = vertices(body, (x, y, z) => x < -9 && y > 14 && z > 26);
      expect(mast.size).toBeGreaterThan(0);
      expect(palm.size).toBeGreaterThan(0);
      for (const id of [S.LEFT_UPPER_ARM, S.LEFT_FOREARM, S.LEFT_HAND]) {
        const omitted = sectionSubtree(id, C.BIPED);
        const selected = cutsWithArms.filter((c) =>
          omitted.includes(c.section),
        );
        const result = segmentBodySurfaces(prepared, omitted, selected);
        const remnant = vertices(result.surfaces, () => true);
        expect([...mast].every((k) => remnant.has(k))).toBe(true);
        expect([...palm].every((k) => !remnant.has(k))).toBe(true);
        expect(countOpenSeams(prepared, result.surfaces, selected)).toBe(0);
        expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
        if (id !== S.LEFT_UPPER_ARM)
          expect(selected.find((c) => c.section === id)!.plane.normal).toEqual([
            0, 1, 0,
          ]);
      }
      for (const [i, { thigh, shin, foot }] of legChainsForConfiguration(
        C.BIPED,
      ).entries()) {
        const sign = i ? 1 : -1;
        // Witness regions inside the actual sculpture, away from all joints.
        const original = vertices(
          body,
          (x, y, z) => z <= 3.5 || z >= 23 || y < -3 || sign * x < -2.5,
        );
        const bands = [
          [20, 22],
          [14, 16],
          [7, 9],
        ].map(([lo, hi]) =>
          vertices(
            body,
            (x, y, z) => sign * x > 3 && y > 2 && z > lo && z < hi,
          ),
        );
        expect(bands.every((band) => band.size > 0)).toBe(true);
        const sizes = [];
        for (const [index, id] of [thigh, shin, foot].entries()) {
          const omitted = sectionSubtree(id, C.BIPED);
          const result = segmentBodySurfaces(prepared, omitted, plan);
          expect(
            countOpenSeams(
              prepared,
              result.surfaces,
              plan.filter((c) => omitted.includes(c.section)),
            ),
          ).toBe(0);
          expect(stripMesh(result.surfaces, G.Lower).shells).toHaveLength(1);
          expect(floorEdges(result.surfaces)).toBe(0);
          const remnant = vertices(result.surfaces, () => true);
          expect([...original].every((k) => remnant.has(k))).toBe(true);
          for (const [part, band] of bands.entries())
            expect(
              [...band].every((k) => remnant.has(k) === part < index),
            ).toBe(true);
          sizes.push(result.removedTriangles);
        }
        expect(sizes[2]).toBeGreaterThan(0);
        expect(sizes[1]).toBeGreaterThan(sizes[2]);
        expect(sizes[0]).toBeGreaterThan(sizes[1]);
      }
      expect(repairLegs(prepared, plan, C.BIPED)).toBeUndefined();
      expect(repairLegs(body, cuts.slice(0, -1), C.BIPED)).toBeUndefined();
      expect(repairLegs(body, cuts, C.QUAD)).toBeUndefined();
      expect(surfaceDigest(body)).toBe(digest);
    }
  },
  90000,
);
