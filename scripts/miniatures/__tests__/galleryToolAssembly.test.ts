/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ref = 'neanderthal-ntl-ug';
itWithModels(
  'swaps the original hatchet off the stripped Neanderthal, keeps the hand, and proves each stock grip and damage owner',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([ref]);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const { record } = result;
    expect(record.approved).toBe(false);
    expect(record.modelId).toBe(ref);
    const first = record.levels.studio.heldTool;
    expect(first).toMatchObject({
      equipmentId: 'hatchet',
      owner: S.RIGHT_HAND,
      modelId: ref,
    });
    expect(record.checks.requested).toBe(6);
    expect(record.checks.paired).toBeGreaterThanOrEqual(5);
    expect(record.variants).toHaveLength(2);
    for (const variant of record.variants) {
      expect(variant.heldTool).toEqual(first!.instanceId);
      expect(variant.warnings).not.toContain(
        'missing-style:' + first!.instanceId,
      );
      expect(variant.studio).toEqual([]);
      expect(variant.board).toEqual([]);
      expect(variant.clear).toBe(true);
    }
    for (const level of LEVELS) {
      const evidence = record.levels[level];
      const tool = evidence.heldTool!;
      expect(tool).toMatchObject({
        level,
        instanceId: first!.instanceId,
        inputHash: job.asset[level].sha256,
        sourceHash: job.asset.sourceHash,
        owner: S.RIGHT_HAND,
        equipmentId: 'hatchet',
      });
      expect(tool.surfaceHash).toMatch(/^[a-f0-9]{64}$/);
      expect(tool.surfaceHash).not.toBe(evidence.surfaceHash);
      expect(tool.stockHash).not.toBe(tool.emptyHash);
      expect(tool.lostWith).toEqual(
        expect.arrayContaining([
          S.RIGHT_HAND,
          S.RIGHT_FOREARM,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_TORSO,
        ]),
      );
      expect(tool.lostWith).not.toContain(S.LEFT_TORSO);
      expect(
        evidence.stockPlacements.some((p) => p.instanceId === tool.instanceId),
      ).toBe(false);
      expect(
        evidence.customLoadout.some((p) => p.equipmentId === 'hatchet'),
      ).toBe(false);
      expect(evidence.sectionIssues).toEqual([]);
      expect(evidence.customIssues).toEqual([]);
      expect(
        record.alignment.find(
          (row) => row.level === level && row.instanceId === tool.instanceId,
        ),
      ).toMatchObject({
        source: 'Measured grip',
        seat: S.RIGHT_HAND,
        width: expect.any(Number),
        height: expect.any(Number),
        depth: expect.any(Number),
        pitch: expect.any(Number),
      });
      expect(JSON.stringify(tool)).not.toMatch(
        /"(indices|positions|normals)":/,
      );
      expect(tool.continuousGap).toBeGreaterThan(0);
      expect(tool.adjustment).toBeLessThan(0);
      const rejected = [];
      for (const [field, change] of Object.entries({
        input: { inputHash: '0'.repeat(64) },
        owner: { owner: S.LEFT_HAND },
        instance: { instanceId: 'bad' },
        level: { level: 'bad' },
        shell: { shell: -1 },
        equipment: { equipmentId: 'sword' },
        unknown: { equipmentId: 'unknown' },
        location: { location: 'Left Arm' },
        lostWith: { lostWith: [S.RIGHT_HAND] },
        empty: { emptyHash: tool.stockHash },
        noPose: { sourceToFit: undefined },
        original: { originalSurfaceHash: tool.surfaceHash },
        identity: { sourceToFit: IDENTITY_FRAME },
        angle: { adjustment: Math.PI / 4 },
        missingAngle: { adjustment: undefined },
        colliding: { continuousGap: 0 },
        badFrame: { grip: { scale: 1 } },
        size: { grip: { ...tool.grip, scale: 2 } },
      })) {
        const altered = {
          ...record,
          levels: {
            ...record.levels,
            [level]: { ...evidence, heldTool: { ...tool, ...change } },
          },
        };
        try {
          verifyGalleryResult(job, { ...result, record: altered }, false);
          rejected.push(field + ' accepted');
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !error.message.startsWith('Wrong gallery tool')
          )
            rejected.push(field + ' wrong error');
        }
      }
      expect(rejected).toEqual([]);
    }
  },
  120000,
);
