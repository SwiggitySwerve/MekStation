import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { whitworthLegCuts } from '../gallery/whitworthLegCuts';
import { points, read } from './galleryLegCuts.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'whitworth-wth-1s',
  model = 'whitworth-wth-1';
const roots = [S.LEFT_THIGH, S.RIGHT_THIGH];

let loaded: ReturnType<typeof read> | undefined;
for (const level of ['studio', 'board'] as const) {
  itWithModels(
    'drops the whole thigh plate without inner slivers on ' +
      model +
      ' ' +
      level,
    async () => {
      const print = await (loaded ??= read(ref, model));
      expect(print.asset.id).toBe(model);
      const body = print[level].strip.surfaces;
      const cuts = (
        print[level].cutPlan ?? galleryCutPlan(body, print.geometry)
      ).refined;
      const original = JSON.stringify(cuts),
        intact = surfaceDigest(body);
      const fixed = whitworthLegCuts(model, body, cuts);
      const waist = groupBounds(body, G.Lower).hi[2];
      const [left, right] = roots.map(
        (root) => cuts.find((c) => c.section === root)!,
      );
      const center = left.bounds!.hi[0];
      const flat = left.plane.point[2];
      const knee = cuts.find((c) => c.section === S.LEFT_SHIN)!.plane.point[2];
      expect(right.bounds!.lo[0]).toBe(center);
      // The crotch hangs between the thighs just above the flat root cut.
      const crotch = (x: number, _y: number, z: number) =>
        Math.abs(x - center) < 2 && z > flat && z < waist;
      const pelvis = points(body, crotch);
      expect(pelvis.size).toBeGreaterThan(20);
      const limbs = roots.map((root) => sectionSubtree(root, C.BIPED));
      for (const omitted of [...limbs, limbs.flat()]) {
        const damaged = segmentBodySurfaces(body, omitted, fixed);
        const selected = fixed.filter((c) => omitted.includes(c.section));
        expect(countOpenSeams(body, damaged.surfaces, selected)).toBe(0);
        const after = stripMesh(damaged.surfaces, G.Lower);
        for (const [i, root] of roots.entries()) {
          const out = (x: number) => (i ? 1 : -1) * (x - center);
          if (omitted.includes(root)) {
            // The thigh plate rises from the knee almost to the waist.
            const plate = (x: number, _y: number, z: number) =>
              out(x) > 4 && z > knee;
            expect(points(body, plate).size).toBeGreaterThan(100);
            expect(points(damaged.surfaces, plate).size).toBe(0);
            // The thighs lean inward. Nothing of this leg may remain
            // below the flat root cut, not even its inside face.
            const sliver = (x: number, _y: number, z: number) =>
              out(x) > 0 && z < flat;
            expect(points(damaged.surfaces, sliver).size).toBe(0);
          } else {
            const opposite = (x: number) => out(x) > 0;
            const kept = points(damaged.surfaces, opposite);
            expect(
              [...points(body, opposite)].filter((p) => !kept.has(p)),
            ).toEqual([]);
          }
        }
        const kept = points(damaged.surfaces, crotch);
        expect([...pelvis].filter((p) => !kept.has(p))).toEqual([]);
        if (roots.every((root) => omitted.includes(root))) {
          expect(after.shells).toHaveLength(1);
          expect(after.shells[0].lo[2]).toBeGreaterThan(flat);
        }
        expect(
          body.every(
            (s) => s.group !== G.Upper || damaged.surfaces.includes(s),
          ),
        ).toBe(true);
      }
      expect(fixed).toHaveLength(cuts.length);
      cuts.forEach((c, i) => {
        if (!roots.includes(c.section)) expect(fixed[i]).toBe(c);
      });
      expect(segmentBodySurfaces(body, [], fixed).surfaces).toBe(body);
      expect(surfaceDigest(body)).toBe(intact);
      expect(JSON.stringify(cuts)).toBe(original);
      expect(whitworthLegCuts('clint-clnt-2-3t', body, cuts)).toBe(cuts);
      expect(whitworthLegCuts(model, body, fixed)).toBe(fixed);
      const incomplete = cuts.filter((c) => c.section !== S.LEFT_SHIN);
      expect(whitworthLegCuts(model, body, incomplete)).toBe(incomplete);
      expect(
        whitworthLegCuts(
          model,
          body.filter((s) => s.group === G.Lower),
          cuts,
        ),
      ).toBe(cuts);
    },
    90000,
  );
}
