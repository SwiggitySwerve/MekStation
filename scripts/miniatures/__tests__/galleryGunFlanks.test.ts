/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { registerTorsoCollars } from '../gallery/collarBounds';
import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { retainsStump } from '../gallery/cutsNested';
import { clearArmShards } from '../gallery/cutsShard';
import { selectsExactly } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { createSectionGeometryCheck } from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

describe('separate shoulder and gun assemblies on detailed artist prints', () => {
  for (const [ref, model] of [
    ['omega-shp-4x', 'omega-standard'],
    ['night-wolf-unknown', 'night-wolf-standard'],
    ['penetrator-ptr-4d', 'penetrator-ptr-4d'],
  ] as const) {
    itWithModels(
      'takes only the intended flank, arm and forearm from ' + model,
      async () => {
        const {
          jobs: [job],
          recipes,
          directory,
        } = readGalleryJobs([ref]);
        const rosters = new Map();
        for (const id of job.body.variantIds)
          rosters.set(id, await readGalleryRoster(id, C.BIPED));
        const pick = selectGalleryPrint(job, recipes, rosters, directory);
        expect(pick.asset.id).toBe(model);
        const low = model === 'omega-standard';
        for (const level of ['studio', 'board'] as const) {
          // Keep the original five-gun flank witnesses. The stripped
          // Omega and its narrowed shell sets have their own loss test.
          const body = low ? pick[level].original : pick[level].strip.surfaces;
          const seed = fitGalleryCuts(body, pick.geometry);
          const refined = refineGalleryCuts(body, pick.geometry, seed);
          const cuts = registerTorsoCollars(
            body,
            refined,
            low ? [] : pick[level].paired,
            C.BIPED,
          );
          const mesh = stripMesh(body, G.Upper);
          const fitted = clearArmShards(body, cuts, C.BIPED);
          const check = createSectionGeometryCheck(body);
          for (const [sign, side, shoulder, elbow] of [
            [-1, S.LEFT_TORSO, S.LEFT_UPPER_ARM, S.LEFT_FOREARM],
            [1, S.RIGHT_TORSO, S.RIGHT_UPPER_ARM, S.RIGHT_FOREARM],
          ] as const) {
            if (model === 'penetrator-ptr-4d') {
              const cut = fitted.find((c) => c.section === side)!;
              expect(check(cut)).toEqual([]);
              const omitted = sectionSubtree(side, C.BIPED);
              const loss = fitted.filter((c) => omitted.includes(c.section));
              const after = segmentBodySurfaces(body, omitted, loss);
              expect(countOpenSeams(body, after.surfaces, loss)).toBe(0);
              // Both separate arms must remain outside the outer laser at
              // x=11.9, even if one side of the torso needs a new seam.
              const arm = fitted.find((c) => c.section === shoulder)!;
              expect(arm).toBe(cuts.find((c) => c.section === shoulder));
              expect(arm.mode).toBe(Mode.REMOVE_SHELLS);
              const arms = mesh.shells.filter(
                (s) => (sign < 0 ? -s.hi[0] : s.lo[0]) > 13,
              );
              expect(arms).toHaveLength(2);
              expect(selectsExactly(body, mesh, arm, arms)).toBe(true);
              continue;
            }
            // Measured witnesses independent of the fitter: below the
            // Omega waist either a forward gun or a hanging elbow link,
            // above Night Wolf's belt the shoulder, plugs and roof rack.
            const flank = mesh.shells.filter(
              (s) =>
                (sign < 0 ? -s.hi[0] : s.lo[0]) > (low ? 2 : 6) &&
                (low ? s.lo[2] > 20 || s.hi[1] > 0 : s.hi[2] > 30),
            );
            const limb = flank.filter((s) =>
              low ? s.lo[2] < 15 : (sign * (s.lo[0] + s.hi[0])) / 2 > 16,
            );
            const gun = limb.filter((s) => s.hi[2] < 14.6);
            // The Night Wolf's right sleeve, liner and inner tube left
            // with its shoulder gun. The pivot stays on the flank.
            expect(flank).toHaveLength(low ? 13 : sign < 0 ? 5 : 7);
            expect(limb).toHaveLength(low ? 6 : 3);
            if (low) expect(gun).toHaveLength(4);
            const [torso, arm, forearm] = [side, shoulder, elbow].map(
              (id) => fitted.find((c) => c.section === id)!,
            );
            const extra = fitted.filter(
              (c) => c.section === side && c !== torso,
            );
            expect(extra).toHaveLength(1);
            expect(check(extra[0])).toEqual([]);
            if (low) {
              // The launcher bank lies over the hip. Removing the entire
              // side in one step would also erase the bridge to the leg.
              const bank = flank.filter((s) => s.lo[2] > 20);
              const pocket = flank.filter((s) => !bank.includes(s));
              expect(bank).toHaveLength(6);
              expect(selectsExactly(body, mesh, torso, bank)).toBe(true);
              expect(selectsExactly(body, mesh, extra[0], pocket)).toBe(true);
              expect(retainsStump(body, extra[0], [arm, forearm])).toBe(true);
            } else {
              expect(retainsStump(body, torso, [arm, forearm])).toBe(true);
              expect(selectsExactly(body, mesh, torso, flank)).toBe(true);
              expect(extra[0].mode).toBe(Mode.CLIP_AND_CAP);
            }
            expect(retainsStump(body, arm, [forearm])).toBe(true);
            for (const c of [torso, arm, forearm]) {
              expect(check(c)).toEqual([]);
              const omitted = sectionSubtree(c.section, C.BIPED);
              const selected = fitted.filter((k) =>
                omitted.includes(k.section),
              );
              const out = segmentBodySurfaces(body, omitted, selected);
              expect(countOpenSeams(body, out.surfaces, selected)).toBe(0);
              expect(out.removedTriangles).toBeGreaterThan(0);
              if (!low && c === torso) {
                expect(out.capTriangles).toBeGreaterThan(0);
                // The welded shoulder casing must also leave, not just
                // the separate parts. The belt below it stays in place.
                const rest = stripMesh(out.surfaces, G.Upper);
                const { positions, indices } = rest;
                const aboveBelt = Array.from(indices).filter(
                  (v) => positions[3 * v + 2] > 30,
                );
                expect(aboveBelt.length).toBeGreaterThan(0);
                expect(
                  aboveBelt.every((v) => sign * positions[3 * v] < 8),
                ).toBe(true);
                expect(
                  rest.shells.some(
                    (s) =>
                      s.lo[2] < 25 && sign * (sign < 0 ? s.lo : s.hi)[0] > 12,
                  ),
                ).toBe(true);
                continue;
              }
              if (!low && c === forearm) {
                const before = cuts.find((k) => k.section === elbow)!;
                const original = segmentBodySurfaces(body, [elbow], [before]);
                expect(surfaceDigest(out.surfaces)).toBe(
                  surfaceDigest(original.surfaces),
                );
                continue;
              }
              const parts = c === torso ? flank : c === arm ? limb : gun;
              expect(c.mode).toBe(Mode.REMOVE_SHELLS);
              if (c !== torso)
                expect(selectsExactly(body, mesh, c, parts)).toBe(true);
              expect(out.capTriangles).toBe(0);
              expect(out.removedTriangles).toBe(
                parts.reduce((n, s) => n + s.triangles.length, 0),
              );
            }
          }
        }
      },
      60000,
    );
  }
});
