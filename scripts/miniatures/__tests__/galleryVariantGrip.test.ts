/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'rokurokubi-rk-4k',
  donorId = 'rokurokubi-rk-4x';
const originalId = 'rokurokubi-rk-4t';

itWithModels(
  'proves the distinct five-part vibroblade on the final carrier and binds both sources',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([reference]);
    const prepared = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, prepared, false);
    const { record } = prepared;
    const donor = job.body.models.find((m) => m.id === donorId)!;
    expect(record.modelId).toBe(originalId);
    expect(record.approved).toBe(false);
    const x = record.variants.find((v) => v.stockId === donorId)!;
    expect(x.clear).toBe(true);
    expect(x.heldTool).toContain('smallvibroblade');
    expect(x.warnings).not.toContain('missing-style:' + x.heldTool);
    expect(record.variants.map((v) => v.clear)).toEqual([true, true, true]);
    expect(record.checks.paired).toBe(2);
    for (const level of LEVELS) {
      const fit = record.levels[level],
        primary = fit.heldTool!;
      expect(fit.alternateTools).toHaveLength(1);
      const alternate = fit.alternateTools![0];
      expect(alternate).toMatchObject({
        modelId: record.modelId,
        sourceHash: record.sourceHash,
        inputHash: fit.input.sha256,
        level,
        owner: S.RIGHT_HAND,
        grip: primary.grip,
        instanceId: x.heldTool,
        equipmentId: 'smallvibroblade',
        donor: {
          modelId: donorId,
          stockId: donorId,
          sourceHash: donor.sourceHash,
          inputHash: donor[level].sha256,
        },
      });
      expect(alternate.donor.shells).toHaveLength(5);
      expect(alternate.sourceToFit).toEqual(
        composeFrames(primary.grip, invertFrame(alternate.donor.grip)),
      );
      expect(alternate.lostWith).toEqual(primary.lostWith);
      expect(alternate.continuousGap).toBeGreaterThan(7);
      expect(alternate.surfaceHash).not.toBe(primary.surfaceHash);
      expect(alternate.stockHash).not.toBe(primary.stockHash);
      expect(alternate.stockHash).not.toBe(alternate.emptyHash);
      expect(alternate.originalSurfaceHash).not.toBe(alternate.surfaceHash);
      expect(JSON.stringify(alternate)).not.toMatch(
        /"(indices|positions|normals)":/,
      );
      const others = LEVELS.find((l) => l !== level)!;
      const cases = [
        [],
        [alternate, alternate],
        ...[
          { modelId: originalId },
          { stockId: reference },
          { inputHash: donor[others].sha256 },
          { shells: [0, 0, 0, 0, 0] },
          { sourceHash: record.sourceHash },
          { grip: primary.grip },
        ].map((edit) => [
          { ...alternate, donor: { ...alternate.donor, ...edit } },
        ]),
        ...[
          { instanceId: primary.instanceId },
          { owner: S.LEFT_HAND },
          { continuousGap: 0 },
          { originalSurfaceHash: undefined },
          { lostWith: [S.RIGHT_HAND] },
          { sourceToFit: primary.grip },
        ].map((edit) => [{ ...alternate, ...edit }]),
      ];
      for (const alternateTools of cases) {
        const broken = {
          ...record,
          levels: { ...record.levels, [level]: { ...fit, alternateTools } },
        };
        expect(() =>
          verifyGalleryResult(job, { ...prepared, record: broken }, false),
        ).toThrow('Wrong gallery tool');
      }
    }
  },
  120000,
);

itWithModels(
  'keeps the small blade unresolved without exactly one identified donor',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([reference]);
    const body = {
      ...job.body,
      models: job.body.models.filter((m) => m.id !== donorId),
    };
    expect(body.models.length).toBe(job.body.models.length - 1);
    const without = { ...job, body };
    const evidence = await prepareBody(without, recipes, directory, false);
    verifyGalleryResult(without, evidence, false);
    const x = evidence.record.variants.find((v) => v.stockId === donorId)!;
    expect(x.clear).toBe(false);
    expect(x.heldTool).toBeUndefined();
    expect(
      x.warnings.some(
        (w) => w.startsWith('missing-style:') && w.includes('smallvibroblade'),
      ),
    ).toBe(true);
    for (const level of LEVELS)
      expect(evidence.record.levels[level].alternateTools).toBeUndefined();
  },
  120000,
);
