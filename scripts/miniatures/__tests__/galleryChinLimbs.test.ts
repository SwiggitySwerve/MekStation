/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { repairChinLimbs } from '../gallery/repairChinLimbs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { winding } from '../gallery/shellWinding';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'duan-gung-d9-g9';

itWithModels(
  'closes Duan Gung hands, torso and legs without approving its damaged source',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('duan-gung-short-bow');
    expect(Object.values(record.levels).map((l) => l.sectionIssues)).toEqual([
      [],
      [],
    ]);
    expect(record.checks).toMatchObject({
      sections: true,
      registration: true,
      custom: true,
      geometry: false,
    });
    expect(record.approved).toBe(false);
    await expectListedGaps(record);
    expect(row.clear).toBe(
      job.body.variantIds.length - listedVariants(record).length,
    );
    for (const level of ['studio', 'board'] as const) {
      const fit = record.levels[level];
      expect(fit.probeIssues).toEqual([]);
      expect(fit.repairs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'inverted-arm',
            section: S.LEFT_UPPER_ARM,
          }),
          expect.objectContaining({
            kind: 'inverted-leg',
            section: S.RIGHT_THIGH,
          }),
        ]),
      );
      expect(record.review).toContain(level + ':source-open-mirrored-limbs');
    }
  },
  120000,
);

itWithModels(
  'preserves the Duan Gung castings, assigns both complete forearms and retains the opposite side',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const rosters = new Map();
    for (const v of job.body.variantIds)
      rosters.set(v, await readGalleryRoster(v, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    for (const { strip, paired } of [pick.studio, pick.board]) {
      const body = strip.surfaces;
      const digest = surfaceDigest(body);
      const { refined } = galleryCutPlan(body, pick.geometry);
      const fit = repairChinLimbs(body, refined, C.BIPED, paired)!;
      expect(surfaceDigest(body)).toBe(digest);
      expect(repairChinLimbs(body, refined, C.BIPED, [])).toBeUndefined();
      expect(
        repairChinLimbs(body, [...refined, refined[0]], C.BIPED, paired),
      ).toBeUndefined();
      expect(
        repairChinLimbs(fit.surfaces, refined, C.BIPED, paired),
      ).toBeUndefined();
      const tris = (group: typeof body) =>
        group.reduce((n, s) => n + s.indices.length / 3, 0);
      expect(tris(fit.surfaces)).toBe(tris(body));
      const lower = stripMesh(fit.surfaces, G.Lower);
      expect(lower.shells.every((s) => winding(lower, s).volume > 0)).toBe(
        true,
      );
      const upper = stripMesh(fit.surfaces, G.Upper);
      const arms = upper.shells.filter((s) => s.hi[0] < -8 || s.lo[0] > 8);
      expect(arms).toHaveLength(4);
      expect(arms.every((s) => winding(upper, s).volume > 0)).toBe(true);
      const after = (id: S) =>
        stripMesh(
          segmentBodySurfaces(
            fit.surfaces,
            sectionSubtree(id, C.BIPED),
            fit.cuts,
          ).surfaces,
          G.Upper,
        );
      for (const left of [true, false]) {
        const distal = left ? S.LEFT_FOREARM : S.RIGHT_FOREARM;
        const removed = after(distal).shells;
        expect(removed).toHaveLength(upper.shells.length - 1);
        expect(removed.filter((s) => s.hi[1] > 10)).toHaveLength(1);
        const side = after(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
        expect(side.shells.filter((s) => s.hi[1] > 10)).toHaveLength(1);
        expect(
          side.shells.every((s) => (left ? s.lo[0] > -8 : s.hi[0] < 8)),
        ).toBe(true);
        const hand = after(left ? S.LEFT_HAND : S.RIGHT_HAND);
        expect(hand.shells).toHaveLength(upper.shells.length);
        expect(hand.shells.filter((s) => s.hi[1] > 10)).toHaveLength(1);
      }
    }
  },
  90000,
);
