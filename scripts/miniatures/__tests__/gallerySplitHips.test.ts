/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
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
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { repairSplitHips } from '../gallery/repairSplitHips';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'bandersnatch-bndr-01a';
const read = galleryPrintFixture(id);

itWithModels(
  'rejects a displaced waist seam or a detached knee plate',
  async () => {
    const { board, geometry } = await read();
    const { surfaces } = board.strip;
    const before = surfaceDigest(surfaces);
    const { refined } = galleryCutPlan(surfaces, geometry);
    const fix = (body: typeof surfaces) =>
      repairSplitHips(body, refined, C.BIPED, board.paired);
    expect(!!fix(surfaces)).toBe(true);
    const waist = groupBounds(surfaces, G.Lower).hi[2];
    for (const seam of [true, false]) {
      let changed = 0;
      const damaged = surfaces.map((s) => {
        if (s.group !== G.Upper) return s;
        const p = s.positions.slice();
        for (let i = 0; i < p.length; i += 3) {
          const hip = p[i + 2] === waist && p[i] < -9;
          const knee =
            p[i] > 8 &&
            p[i] < 14 &&
            Math.abs(p[i + 1]) < 3.5 &&
            p[i + 2] < 21.2;
          if (seam ? hip : knee) {
            p[i] += seam ? 0.1 : 35;
            changed++;
          }
        }
        return { ...s, positions: p };
      });
      expect(changed).toBeGreaterThan(0);
      expect(!!fix(damaged)).toBe(false);
    }
    expect(surfaceDigest(surfaces)).toBe(before);
  },
  60000,
);

itWithModels(
  'keeps both complete Bandersnatch hips below the torso cuts',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('bandersnatch-bndr-01ar');
    expect(record.approved).toBe(false);
    expect(record.variants).toHaveLength(4);
    await expectListedGaps(record);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      custom: true,
      registration: true,
      paired: 10,
    });
    expect(record.review).toEqual([]);
    const print = await read();
    for (const level of ['studio', 'board'] as const) {
      const { table, repairs } = record.levels[level];
      const { strip, paired } = print[level];
      const { refined } = galleryCutPlan(strip.surfaces, print.geometry);
      const fixed = repairSplitHips(strip.surfaces, refined, C.BIPED, paired)!;
      const body = fixed.surfaces;
      expect(surfaceDigest(body)).toBe(record.levels[level].surfaceHash);
      const lower = body.filter((s) => s.group === G.Lower);
      const damage = (section: S) =>
        segmentBodySurfaces(
          body,
          sectionSubtree(section, C.BIPED),
          table.sectionCuts!,
        ).surfaces;
      for (const section of [
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
        S.LEFT_UPPER_ARM,
        S.RIGHT_UPPER_ARM,
      ]) {
        const remaining = damage(section);
        expect(
          surfaceDigest(remaining.filter((s) => s.group === G.Lower)),
        ).toBe(surfaceDigest(lower));
      }
      const thighs = [S.LEFT_THIGH, S.RIGHT_THIGH];
      for (const [i, section] of thighs.entries()) {
        const cut = table.sectionCuts!.find((c) => c.section === section)!;
        expect(cut.bounds!.hi[2]).toBeCloseTo(i ? 30.72 : 29.75, 1);
        expect(repairs.find((r) => r.section === section)?.shells).toHaveLength(
          i ? 3 : 2,
        );
        const survivors = stripMesh(damage(section), G.Lower).shells;
        expect(
          survivors.filter((s) => s.lo[0] < 0 && s.hi[0] > 0),
        ).toHaveLength(1);
        expect(
          survivors.filter((s) => (i ? s.lo[0] > 0 : s.hi[0] < 0)),
        ).toHaveLength(0);
        expect(
          survivors.filter((s) => (i ? s.hi[0] < 0 : s.lo[0] > 0)),
        ).toHaveLength(6);
      }
    }
  },
  90000,
);
