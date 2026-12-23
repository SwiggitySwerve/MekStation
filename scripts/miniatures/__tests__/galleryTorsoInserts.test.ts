/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { confirmedChestBanks } from '../gallery/chestBanks';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { printedPart } from '../gallery/printedInsert';
import { pairedRemovals } from '../gallery/registration';
import { distance, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [id, count] of [
  ['hatamoto-kaze-htm-27v', 2],
  ['bruin-unknown', 3],
] as const) {
  itWithModels(
    `requires both original printed shells for every registered torso bank on ${id}`,
    async () => {
      const { board, studio } = await galleryPrintFixture(id)();
      const pairs = pairedRemovals(studio.strip.removals, board.strip.removals);
      const confirm = (candidate: typeof pairs) =>
        confirmedChestBanks(studio.original, board.original, candidate);
      const rows = confirm(pairs);
      expect(rows?.size).toBe(count);
      for (const row of rows!) {
        const high = pairs.get(row)!;
        const paired = board.paired.find(
          (r) => r.location === row.location && r.openings === row.openings,
        )!;
        expect(row.face).not.toBe(high.face);
        const fitted = studio.paired.find(
          (r) => r.location === row.location && r.openings === row.openings,
        )!;
        expect(paired.face).toBe(fitted.face);
        if (id === 'bruin-unknown' && row.location === L.CENTER_TORSO) {
          const rise = fitted.roofRowLift!;
          expect(rise).toBeGreaterThan(0);
          expect(paired.roofRowLift).toBe(rise);
          expect(fitted.face).toEqual({
            ...high.face,
            wells: high.face!.wells!.map((w) =>
              w.z < 0 ? { ...w, z: w.z + rise } : w,
            ),
          });
        } else expect(fitted.face).toBe(high.face);
        const rest = new Map(pairs);
        rest.delete(row);
        const missing = { ...row, removedTriangles: row.removedTriangles + 1 };
        expect(
          confirm(new Map(rest).set(missing, high))?.has(missing),
        ).not.toBe(true);
        expect(
          confirm(
            new Map(rest).set(row, {
              ...high,
              removedTriangles: high.removedTriangles + 1,
            }),
          )?.has(row),
        ).not.toBe(true);
        const face = row.face!;
        const [first, ...others] = face.wells!;
        const shifted = {
          ...row,
          face: {
            ...face,
            wells: [{ ...first, x: first.x + first.radius }, ...others],
          },
        };
        expect(
          confirm(new Map(rest).set(shifted, high))?.has(shifted),
        ).not.toBe(true);
      }
    },
    60000,
  );
}

for (const [id, model, openings] of [
  ['hatamoto-kaze-htm-27v', 'hatamoto-kaze-htm-27v', 5],
  ['shogun-shg-2h', 'shogun-shg-2f', 6],
] as const) {
  itWithModels(
    `keeps the printed openings and measured backing on ${model} at both levels`,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const { record: r } = await prepareBody(job, recipes, directory, false);
      expect(r.modelId).toBe(model);
      expect(r.checks.removals).toBe(true);
      await expectListedGaps(r);
      for (const level of Object.values(r.levels)) {
        expect(level.registrationIssues).toEqual([]);
        expect(level.sectionIssues).toEqual([]);
        expect(level.probeIssues).toEqual([]);
        expect(level.customIssues).toEqual([]);
        expect(level.damage.lost).toContain('probe-Left Torso-front');
        expect(level.damage.surviving).toContain('probe-Right Torso-front');
        for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
          const seat = level.table.hardpoints.find(
            (s) => s.location === location && s.podFace,
          )!;
          const root = level.removals.find(
            (r) => r.location === location && r.openings === openings,
          )!;
          const printed = r.levels.studio.removals.find(
            (p) => p.location === location && p.openings === openings,
          )!.face!;
          const { front, profile } = seat.podFace!;
          const frame = seat.anchor.rest;
          expect(profile!.wells).toHaveLength(openings);
          for (const [i, w] of profile!.wells!.entries()) {
            const tube = printed.wells![i];
            expect(
              distance(
                applyFrame(frame, [w.x, front, w.z]),
                applyFrame(printed.frame, [tube.x, 0, tube.z]),
              ),
            ).toBeLessThan(1e-5);
            expect(w.radius * frame.scale).toBeCloseTo(tube.radius, 5);
          }
          const contact = seatContact(seat);
          expect(distance(contact, root.center)).toBeLessThan(
            Math.min(root.width, root.height) / 2,
          );
          // The board support slopes inward here. Copying the studio
          // anchor leaves a gap even though the front still lines up.
          if (
            openings === 6 &&
            level === r.levels.board &&
            location === L.LEFT_TORSO
          ) {
            const asset = job.body.models.find((a) => a.id === model)!;
            const mesh = stripMesh(
              readGalleryLevel(asset, 'board', directory),
              G.Upper,
            );
            const { id: shell, lo, hi } = printedPart(mesh, root)!;
            const hit = frontFace(
              mesh,
              { kind: 'shell', shell, lo, hi },
              contact[0],
              contact[2],
              1,
            );
            expect(hit.depth).toBeCloseTo(contact[1], 4);
          }
        }
      }
      expect(r.details.filter((d) => d.issue)).toEqual([]);
      expect(r.checks).toMatchObject({
        removals: true,
        sections: true,
        registration: true,
        custom: true,
      });
      expect(r.review).toEqual([]);
      expect(r.approved).toBe(false);
    },
    120000,
  );
}
