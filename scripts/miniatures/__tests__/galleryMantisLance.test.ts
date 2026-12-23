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

const carrier = 'mantis-sa-mn';
const donor = 'mantis-mts-l';
const instance = 'mount:recovered:lance:Right Arm@4,5';

itWithModels(
  'exchanges the Mantis claw pair for the exact right lance without inventing a hand',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(carrier);
    const prepared = await prepareBody(job, recipes, directory, false);
    const { record, row } = prepared;
    const variant = record.variants.find((v) => v.stockId === donor)!;
    // The lance is fitted beside two torso lasers which have no point.
    const torsoLasers = [
      'missing:mount:Left Torso:medium-pulse-laser:1',
      'missing:mount:Right Torso:medium-pulse-laser:1',
    ];
    expect(variant).toMatchObject({
      clear: false,
      heldTool: instance,
      warnings: [],
      unresolved: [],
      studio: torsoLasers,
      board: torsoLasers,
    });
    expect(variant.secondTool).toBeUndefined();
    expect(variant.weapons).toHaveLength(4);
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 5,
      geometry: false,
    });
    expect(record.approved).toBe(false);
    expect(record.variants.filter((v) => v.lance)).toEqual([variant]);
    verifyGalleryResult(job, JSON.parse(JSON.stringify(prepared)), false);

    const target = job.body.models.find((m) => m.id === donor)!;
    const invalid = (change: Partial<typeof variant>, subject = job) => {
      const variants = record.variants.map((v) =>
        v === variant ? { ...v, ...change } : v,
      );
      expect(() =>
        verifyGalleryResult(
          subject,
          { ...prepared, record: { ...record, variants } },
          false,
        ),
      ).toThrow(/gallery tool/i);
    };
    const native = record.variants.find((v) => v.stockId === carrier)!;
    invalid({ lance: undefined });
    invalid({ lance: undefined, heldTool: undefined });
    invalid({
      lance: undefined,
      heldTool: native.heldTool,
      secondTool: native.secondTool,
    });
    invalid({ heldTool: native.heldTool });
    invalid({ secondTool: native.secondTool });
    invalid({ warnings: ['missing-style:' + instance] });
    invalid({ unresolved: [instance] });
    for (const models of [
      job.body.models.filter((m) => m !== target),
      [...job.body.models, target],
      job.body.models.map((m) =>
        m === target ? { ...m, designId: undefined } : m,
      ),
      job.body.models.map((m) =>
        m === target ? { ...m, source: 'other' } : m,
      ),
    ])
      invalid({}, { ...job, body: { ...job.body, models } });
    const proof = variant.lance!;
    expect(proof.donorId).toBe(donor);
    for (const level of LEVELS) {
      const p = proof[level],
        fit = record.levels[level];
      expect(fit.table.sections).not.toContain(S.RIGHT_HAND);
      expect(fit.secondTool?.owner).toBe(S.RIGHT_FOREARM);
      expect(p.carrierHash).toBe(fit.surfaceHash);
      expect(p.source).toMatchObject({
        owner: S.RIGHT_FOREARM,
        instanceId: instance,
        inputHash: target[level].sha256,
        sourceHash: target.sourceHash,
        sourceToFit: { scale: 1 },
        grip: { scale: 1 },
      });
      expect(p.source.contacts).toBeGreaterThan(2);
      expect(p.source.triangles).toBeGreaterThan(0);
      expect(p.continuousGap).toBeGreaterThan(0);
      expect(p.lostWith).toEqual([
        S.RIGHT_TORSO,
        S.RIGHT_UPPER_ARM,
        S.RIGHT_FOREARM,
      ]);
      expect(
        new Set([
          p.carrierHash,
          p.stockHash,
          p.emptyHash,
          fit.secondTool?.stockHash,
        ]).size,
      ).toBe(4);
      const reject = (patch: Partial<typeof p>) =>
        invalid({ lance: { ...proof, [level]: { ...p, ...patch } } });
      reject({ lostWith: [S.RIGHT_HAND] });
      reject({ continuousGap: 0 });
      reject({ carrierHash: p.emptyHash });
      reject({ emptyHash: p.stockHash });
      reject({ source: { ...p.source, inputHash: fit.input.sha256 } });
      reject({ source: { ...p.source, contacts: p.source.contacts + 1 } });
      reject({ source: { ...p.source, bladeHash: 'b'.repeat(64) } });
      reject({
        source: {
          ...p.source,
          sourceToFit: { ...p.source.sourceToFit, scale: 1.01 },
        },
      });
      invalid({ lance: { ...proof, [level]: undefined } });
    }
    await expectListedGaps(record);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
  },
  120_000,
);

itWithModels(
  'leaves the single lance warning if only the paired-claw carrier is available',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(carrier, carrier);
    const prepared = await prepareBody(job, recipes, directory, false);
    const v = prepared.record.variants.find((v) => v.stockId === donor)!;
    expect(v.clear).toBe(false);
    expect(v.warnings).toContain('missing-style:' + instance);
    expect(v.heldTool).toBeUndefined();
    expect(v.secondTool).toBeUndefined();
    expect(v.lance).toBeUndefined();
    const torsoLasers = [
      'missing:mount:Left Torso:medium-pulse-laser:1',
      'missing:mount:Right Torso:medium-pulse-laser:1',
    ];
    expect(v.studio).toEqual(torsoLasers);
    expect(v.board).toEqual(torsoLasers);
    const { variants } = prepared.record;
    const listed = listedVariants(prepared.record);
    expect(
      variants
        .filter((x) => !x.clear)
        .map((x) => x.stockId)
        .sort(),
    ).toEqual(listed);
    expect(prepared.row.clear).toBe(variants.length - listed.length);
    verifyGalleryResult(job, prepared, false);
  },
  120_000,
);
