/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const invictus = 'grigori-c-grg-o-invictus';
const dominus = 'grigori-c-grg-oa-dominus';
const instance = 'mount:recovered:retractable-blade:Left Arm@7,8,9,10';

itWithModels(
  'fits the Invictus rail only on its own variant, without crediting a removal on the Dominus',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(invictus);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.modelId).toBe(dominus);
    expect(record.stockId).toBe(dominus);
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 6,
      removals: false,
      geometry: false,
    });
    expect(record.approved).toBe(false);
    const v = record.variants.find((x) => x.stockId === invictus)!;
    // The blade is fitted beside two left torso guns which have no room.
    const torso = [
      'collision:lt-front[0]/lt-front-2[0]',
      'blocked:lt-front-2[0]',
    ];
    expect(v).toMatchObject({
      clear: false,
      studio: torso,
      board: torso,
      heldTool: instance,
    });
    expect(v.warnings).not.toContain('missing-style:' + instance);
    expect(record.variants.filter((x) => x.rail)).toEqual([v]);
    expect(record.variants.filter((x) => x.heldTool)).toEqual([v]);
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    // The rail answers for its blade: no gap may name it, and no other kind
    // of issue may stand beside it.
    for (const issue of ['blocked:' + instance, 'floating:lt-front[0]']) {
      const variants = record.variants.map((x) =>
        x === v ? { ...x, studio: [...x.studio, issue] } : x,
      );
      expect(() =>
        verifyGalleryResult(
          job,
          { ...result, record: { ...record, variants } },
          false,
        ),
      ).toThrow('Wrong gallery tool');
    }
    const inflated = {
      ...record.checks,
      paired: 6,
      removals: true,
      geometry: true,
    };
    expect(() =>
      verifyGalleryResult(
        job,
        {
          ...result,
          record: {
            ...record,
            selection: { ...record.selection, paired: 6 },
            checks: inflated,
            review: [],
          },
          row: { ...result.row, checks: inflated, issues: [] },
        },
        false,
      ),
    ).toThrow(/removal count/i);
    const rail = v.rail!;
    expect(rail.donorId).toBe(invictus);
    const donor = job.body.models.find((m) => m.id === invictus)!;
    for (const level of LEVELS) {
      const fit = record.levels[level],
        proof = rail[level];
      expect(fit.heldTool).toBeUndefined();
      expect(proof.carrierHash).toBe(fit.surfaceHash);
      expect(proof.source.inputHash).toBe(donor[level].sha256);
      expect(proof.source.sourceToFit.scale).toBeCloseTo(1.054, 2);
      expect(proof.source.recess).toBeGreaterThan(0.25);
      expect(proof.source.recess).toBeLessThan(0.32);
      expect(proof.source.clearance).toBeGreaterThan(0);
      expect(proof.continuousGap).toBeGreaterThan(0);
      expect(proof.lostWith).toEqual(
        expect.arrayContaining([
          S.LEFT_TORSO,
          S.LEFT_UPPER_ARM,
          S.LEFT_FOREARM,
        ]),
      );
      expect(proof.lostWith).not.toContain(S.LEFT_HAND);
      expect(
        new Set([
          fit.surfaceHash,
          proof.bodyHash,
          proof.emptyHash,
          proof.stockHash,
        ]).size,
      ).toBe(4);
      const edited = (change: Partial<typeof proof>) => ({
        ...rail,
        [level]: { ...proof, ...change },
      });
      for (const suspect of [
        { ...rail, donorId: dominus },
        edited({ carrierHash: proof.stockHash }),
        edited({ emptyHash: proof.stockHash }),
        edited({ continuousGap: 0 }),
        edited({ lostWith: [S.LEFT_HAND] }),
        ...[
          { inputHash: fit.input.sha256 },
          { recess: 0 },
          { supportHash: 'a'.repeat(64) },
          { sourceToFit: { ...proof.source.sourceToFit, scale: 1 } },
        ].map((bad) => edited({ source: { ...proof.source, ...bad } })),
      ]) {
        const variants = record.variants.map((x) =>
          x === v ? { ...x, rail: suspect } : x,
        );
        expect(() =>
          verifyGalleryResult(
            job,
            { ...result, record: { ...record, variants } },
            false,
          ),
        ).toThrow('Wrong gallery tool');
      }
    }
    await expectListedGaps(record);
    expect(result.row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
  },
  120_000,
);

itWithModels(
  'keeps the missing style when the carrier has no uniquely identified donor',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(invictus, dominus);
    const result = await prepareBody(job, recipes, directory, false);
    const v = result.record.variants.find((x) => x.stockId === invictus)!;
    expect(v.clear).toBe(false);
    expect(v.warnings).toContain('missing-style:' + instance);
    expect(v.heldTool).toBeUndefined();
    expect(v.rail).toBeUndefined();
    verifyGalleryResult(job, result, false);
  },
  120_000,
);
