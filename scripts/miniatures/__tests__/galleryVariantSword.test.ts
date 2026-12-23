/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { isGunGap } from '../gallery/fittingIssues';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { swordTable, verifiedVariantSword } from '../gallery/variantSword';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const pairs = [
  {
    carrier: 'beowulf-beo-12',
    id: 'beowulf-beo-14',
    slots: '5,6,7',
    count: 7,
    scale: 1.294,
    paired: 3,
    requested: 3,
  },
  {
    carrier: 'hatamoto-chi-htm-26t',
    id: 'hatamoto-chi-htm-28t-shin',
    slots: '4,5,6,7,8,9',
    count: 30,
    scale: 1.177,
    paired: 4,
    requested: 4,
  },
];

for (const { carrier, id, slots, count, scale, paired, requested } of pairs) {
  const instance = 'mount:recovered:sword:Right Arm@' + slots;
  itWithModels(
    'registers the original gripping hand and sword for ' +
      id +
      ' on both meshes',
    async () => {
      const { job, recipes, directory } = exactGalleryPrint(carrier);
      const result = await prepareBody(job, recipes, directory, false);
      const { record, row } = result;
      expect(record.modelId).toBe(carrier);
      expect(record.stockId).toBe(carrier);
      expect(record.approved).toBe(false);
      const listed = listedVariants(record);
      expect(record.checks).toMatchObject({
        paired,
        requested,
        removals: paired === requested,
        geometry: paired === requested && !listed.length,
      });
      const v = record.variants.find((x) => x.stockId === id)!;
      // A torso gun without a good place takes nothing from the hand.
      expect(v).toMatchObject({
        clear: !listed.includes(id),
        heldTool: instance,
      });
      for (const issue of [...v.studio, ...v.board]) {
        expect(isGunGap(issue)).toBe(true);
        expect(issue).not.toContain(instance);
        expect(issue).not.toContain('ra-front');
      }
      expect(v.warnings).not.toContain('missing-style:' + instance);
      await expectListedGaps(record);
      if (paired === requested) expect(record.review).toEqual([]);
      expect(row.clear).toBe(job.body.variantIds.length - listed.length);
      expect(record.variants.filter((x) => x.sword || x.heldTool)).toEqual([v]);
      if (id === 'beowulf-beo-14') {
        for (const level of LEVELS) {
          const fit = record.levels[level];
          const arm = fit.table.hardpoints.filter((s) =>
            s.id.startsWith('la-front'),
          );
          expect(arm.map((s) => s.section)).toEqual([
            S.LEFT_FOREARM,
            S.LEFT_FOREARM,
          ]);
          const sights = record.alignment.filter(
            (a) => a.level === level && a.seat.startsWith('la-front'),
          );
          expect(sights).toHaveLength(2);
          for (const a of sights) {
            expect(a.source).toBe('Measured barrel');
            expect(a.issue).toBeUndefined();
            expect(a.yaw).toBeCloseTo(2.32, 2);
            expect(a.pitch).toBeCloseTo(1.19, 2);
            expect(a.roll).toBeCloseTo(6.4, 2);
          }
        }
      }
      verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
      for (const heldTool of [undefined, instance]) {
        const omitted = record.variants.map((x) =>
          x === v ? { ...x, heldTool, sword: undefined } : x,
        );
        expect(() =>
          verifyGalleryResult(
            job,
            { ...result, record: { ...record, variants: omitted } },
            false,
          ),
        ).toThrow(/gallery tool/i);
      }
      const sword = v.sword!;
      expect(sword.donorId).toBe(id);
      const donor = job.body.models.find((m) => m.id === id)!;
      for (const level of LEVELS) {
        const proof = sword[level],
          fit = record.levels[level],
          source = proof.source;
        expect(fit.heldTool).toBeUndefined();
        expect(proof.carrierHash).toBe(fit.surfaceHash);
        expect(source.inputHash).toBe(donor[level].sha256);
        expect(source.handShells).toHaveLength(count);
        expect(proof.removed).toHaveLength(count);
        expect(source.sourceToFit.scale).toBeCloseTo(scale, 2);
        expect(source.grip.scale).toBe(1);
        expect(source.grip.up[0]).toBeCloseTo(count === 7 ? -0.25 : 0.67, 1);
        expect(source.shells).toEqual(count === 7 ? [38, 44] : [130]);
        expect(source.shaft).toBe(count === 7 ? undefined : 17);
        expect(proof.continuousGap).toBeGreaterThan(0);
        expect(proof.lostWith).toEqual([
          S.RIGHT_TORSO,
          S.RIGHT_UPPER_ARM,
          S.RIGHT_FOREARM,
          S.RIGHT_HAND,
        ]);
        expect(proof.handCut).toMatchObject({
          section: S.RIGHT_HAND,
          mode: 'remove-shells',
        });
        const table = swordTable(fit.table, proof.handCut);
        expect(table.hardpoints.find((s) => s.id === 'ra-front')?.section).toBe(
          S.RIGHT_FOREARM,
        );
        expect(
          fit.table.hardpoints.find((s) => s.id === 'ra-front')?.section,
        ).toBe(S.RIGHT_HAND);
        expect(
          new Set([
            fit.surfaceHash,
            proof.bodyHash,
            proof.emptyHash,
            proof.stockHash,
          ]).size,
        ).toBe(4);
        const reject = (bad: typeof sword) =>
          expect(
            verifiedVariantSword(
              job.body,
              job.asset,
              fit,
              level,
              id,
              instance,
              bad,
            ),
          ).toBe(false);
        const changed = (patch: Partial<typeof proof>) => ({
          ...sword,
          [level]: { ...proof, ...patch },
        });
        reject({ ...sword, donorId: carrier });
        reject(changed({ lostWith: [S.RIGHT_HAND] }));
        reject(changed({ continuousGap: 0 }));
        reject(changed({ carrierHash: proof.emptyHash }));
        reject(
          changed({
            source: {
              ...source,
              sourceToFit: { ...source.sourceToFit, scale: 1 },
            },
          }),
        );
        reject(
          changed({
            source: { ...source, handShells: source.handShells.slice(1) },
          }),
        );
        reject(changed({ source: { ...source, bladeHash: source.handHash } }));
      }
    },
    120_000,
  );
}

itWithModels(
  'leaves the sword unresolved when the carrier has no matching artist hand',
  async () => {
    const { carrier, id, slots } = pairs[0];
    const { job, recipes, directory } = exactGalleryPrint(carrier, carrier);
    const result = await prepareBody(job, recipes, directory, false);
    const v = result.record.variants.find((x) => x.stockId === id)!;
    expect(v.clear).toBe(false);
    expect(v.warnings).toContain(
      'missing-style:mount:recovered:sword:Right Arm@' + slots,
    );
    expect(v.heldTool).toBeUndefined();
    expect(v.sword).toBeUndefined();
    verifyGalleryResult(job, result, false);
  },
  120_000,
);
