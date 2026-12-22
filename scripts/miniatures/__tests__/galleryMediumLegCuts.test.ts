/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { mediumLegCuts } from '../gallery/mediumLegCuts';
import { matchesWaistRims } from '../gallery/moveShells';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const roots = [S.LEFT_THIGH, S.RIGHT_THIGH];

/** The fitted thigh cuts: plane height and the two hip walls. */
const THIGHS = {
  studio: {
    height: 23.682467708587644,
    walls: [-2.7693265676498413, 2.7760952711105347],
  },
  board: {
    height: 23.70385290145874,
    walls: [-2.771827220916748, 2.778602123260498],
  },
};

function points(
  body: readonly IMiniatureSurface[],
  region: (x: number, y: number, z: number) => boolean,
) {
  const found = new Set<string>();
  for (const { group, positions: p, indices } of body) {
    if (group !== G.Lower) continue;
    for (const v of indices) {
      const x = p[3 * v],
        y = p[3 * v + 1],
        z = p[3 * v + 2];
      if (region(x, y, z)) found.add(pointKey(x, y, z));
    }
  }
  return found;
}

async function read(ref: string, model: string) {
  const { job, recipes, directory } = exactGalleryPrint(ref, model);
  const roster = await readGalleryRoster(model, C.BIPED);
  return selectGalleryPrint(
    job,
    recipes,
    new Map([[model, roster]]),
    directory,
  );
}

const model = 'dervish-dv-6m';
let loaded: ReturnType<typeof read> | undefined;
for (const level of ['studio', 'board'] as const) {
  itWithModels(
    'drops the thigh plates and keeps the complete pelvis on ' +
      model +
      ' ' +
      level,
    async () => {
      const print = await (loaded ??= read(model, model));
      expect(print.asset.id).toBe(model);
      const body = print[level].strip.surfaces;
      const cuts = (
        print[level].cutPlan ?? galleryCutPlan(body, print.geometry)
      ).refined;
      const original = JSON.stringify(cuts),
        intact = surfaceDigest(body);
      const fixed = mediumLegCuts(model, body, cuts);
      const [left, right] = roots.map(
        (root) => fixed.find((c) => c.section === root)!,
      );
      const { height, walls } = THIGHS[level];
      for (const { plane } of [left, right])
        expect(plane).toEqual({ point: [0, 0, height], normal: [0, 0, -1] });
      expect([left.bounds!.hi[0], right.bounds!.lo[0]]).toEqual(walls);
      const upper = stripMesh(body, G.Upper),
        waist = groupBounds(body, G.Lower).hi[2];
      const crowns = upper.shells.filter(
        (s) => s.lo[2] === waist && (s.lo[0] > 5 || s.hi[0] < -5),
      );
      expect(crowns).toHaveLength(2);
      const wall = cuts.find((c) => c.section === S.LEFT_THIGH)!.bounds!.hi[0];
      const center = (x: number, _y: number, z: number) =>
        Math.abs(x - wall) < 2.65 && z < 19.5;
      const pelvis = points(body, center);
      expect(pelvis.size).toBeGreaterThan(3);
      const limbs = roots.map((root) => sectionSubtree(root, C.BIPED));
      for (const omitted of [...limbs, limbs.flat()]) {
        const damaged = segmentBodySurfaces(body, omitted, fixed);
        const selected = fixed.filter((c) => omitted.includes(c.section));
        expect(countOpenSeams(body, damaged.surfaces, selected)).toBe(0);
        const after = stripMesh(damaged.surfaces, G.Lower);
        for (const [i, root] of roots.entries()) {
          const out = (x: number) => (i ? 1 : -1) * (x - wall);
          if (omitted.includes(root)) {
            const plate = (x: number, _y: number, z: number) =>
              out(x) > 5 && z < 23.5;
            expect(points(body, plate).size).toBeGreaterThan(100);
            expect(points(damaged.surfaces, plate).size).toBe(0);
            // The opposite intact leg can carry separate studs and shoe
            // fittings. Only the central bridge may reach into this side.
            expect(
              after.shells.filter((s) => out(i ? s.hi[0] : s.lo[0]) > 0),
            ).toHaveLength(1);
          } else {
            const opposite = (x: number) => out(x) > 0;
            // A bounded plane can split a triangle on the retained side.
            // Every original vertex on that side must still be present.
            const kept = points(damaged.surfaces, opposite);
            expect(
              [...points(body, opposite)].filter((p) => !kept.has(p)),
            ).toEqual([]);
          }
        }
        const kept = points(damaged.surfaces, center);
        expect([...pelvis].filter((p) => !kept.has(p))).toEqual([]);
        if (roots.every((root) => omitted.includes(root)))
          expect(after.shells).toHaveLength(1);
        for (const c of crowns)
          expect(matchesWaistRims(upper, new Set([c.id]), after, waist)).toBe(
            true,
          );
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
      expect(mediumLegCuts('other-print', body, cuts)).toBe(cuts);
      expect(mediumLegCuts('clint-clnt-2-3t', body, cuts)).toBe(cuts);
      expect(mediumLegCuts(model, body, fixed)).toBe(fixed);
      const incomplete = cuts.filter((c) => c.section !== S.LEFT_SHIN);
      expect(mediumLegCuts(model, body, incomplete)).toBe(incomplete);
      expect(
        mediumLegCuts(
          model,
          body.filter((s) => s.group === G.Lower),
          cuts,
        ),
      ).toBe(cuts);
    },
    90000,
  );
}
