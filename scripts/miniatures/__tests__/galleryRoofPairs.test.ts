/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh } from '../gallery/stripMesh';
import { checkedGalleryUnit } from '../mounts/hardpoints';
import { wristIssues } from './lightrayWrist.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps both Lightray SRM-2s on the right, both roof lasers on the left and the chin gun with the center torso',
  async () => {
    const id = 'lightray-lgh-4y';
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { configuration } = checkedGalleryUnit(id);
    const rosters = new Map();
    for (const v of job.body.variantIds)
      rosters.set(v, await readGalleryRoster(v, configuration));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.score).toMatchObject({
      identified: true,
      modelId: id,
      requested: 6,
      paired: 6,
      issues: 0,
    });
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 6,
      registration: true,
      sections: true,
      removals: true,
      custom: false,
    });
    await expectListedGaps(record);
    expect(record.review).toEqual([]);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    for (const level of ['studio', 'board'] as const) {
      // Only custom racks lack a place under the right wrist.
      const { customIssues, probeIssues } = record.levels[level];
      expect(customIssues).toEqual(wristIssues(level as MountLevel));
      expect(probeIssues).toEqual([]);
      const { original, strip, paired } = print[level];
      const { table } = record.levels[level];
      const before = stripMesh(original, G.Upper),
        after = stripMesh(strip.surfaces, G.Upper);
      const glass = (parts: typeof original) =>
        surfaceDigest(parts.filter((s) => s.material === M.Eye));
      expect(glass(strip.surfaces)).toBe(glass(original));
      expect(before.shells.length - after.shells.length).toBe(6);
      const { eye } = galleryEyes(original, G.Upper);
      const damage = (part: S) =>
        stripMesh(
          segmentBodySurfaces(
            strip.surfaces,
            sectionSubtree(part, configuration),
            table.sectionCuts!,
          ).surfaces,
          G.Upper,
        );
      const left = damage(S.LEFT_TORSO),
        right = damage(S.RIGHT_TORSO),
        head = damage(S.HEAD);
      const racks = paired.filter((r) => r.location === L.RIGHT_TORSO);
      expect(racks).toHaveLength(2);
      expect(
        table.hardpoints.filter(
          (s) =>
            s.location === L.RIGHT_TORSO &&
            s.podFace?.profile?.wells?.length === 2,
        ),
      ).toHaveLength(2);
      for (const r of racks) {
        expect(r.face?.width).toBeCloseTo(4.346, 2);
        expect(r.face?.height).toBeCloseTo(2.173, 2);
        expect(r.face?.wells).toHaveLength(2);
        for (const w of r.face!.wells!) {
          const [x, lip, z] = applyFrame(r.face!.frame, [w.x, 0, w.z]);
          const floor = frontFace(before, undefined, x, z, 1);
          const backing = frontFace(after, undefined, x, z, 1);
          expect(lip - floor.depth).toBeGreaterThan(0.8);
          expect(floor.depth - backing.depth).toBeGreaterThan(0.03);
          expect(backing.depth).toBeCloseTo(r.center[1], 3);
        }
      }
      for (const r of paired.filter((r) => r.location !== L.RIGHT_ARM)) {
        const [x, y, z] = r.center;
        expect(frontFace(after, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
        expect(frontFace(head, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
        if (r.location === L.CENTER_TORSO) {
          expect(z).toBeLessThan(eye.lo[2]);
          expect(frontFace(left, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
          expect(frontFace(right, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
          continue;
        }
        expect(z).toBeGreaterThan(eye.hi[2]);
        const [lost, kept] =
          r.location === L.LEFT_TORSO ? [left, right] : [right, left];
        expect(frontFace(kept, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
        expect(frontFace(lost, undefined, x, z, 1).depth).not.toBeCloseTo(y, 3);
      }
    }
    const source = print.stock.find((row) => row.id === id)!;
    const roster = {
      ...source.roster,
      loadout: source.roster.loadout.map((m) =>
        m.location === L.CENTER_TORSO ? { ...m, location: L.HEAD } : m,
      ),
    };
    const status = rosterStatus(roster, false);
    const other = pairPrint({
      studio: print.studio.original,
      board: print.board.original,
      geometry: print.geometry,
      identified: true,
      roster,
      status,
      variants: [status.weapons],
    });
    expect(
      other.studio.paired.some(
        (r) => r.location === L.CENTER_TORSO || r.openings === 2,
      ),
    ).toBe(false);
  },
  150000,
);
