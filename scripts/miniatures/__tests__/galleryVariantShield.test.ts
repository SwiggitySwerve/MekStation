/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { fitVariantShield, shieldPrint } from '../gallery/variantShield';
import { readHeldPrint } from './galleryHeldTool.test-support';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'centurion-cn9-a';
const selected = 'centurion-cn11-oe';
const stock = 'centurion-cn11-od';

itWithModels(
  'rejects unlabelled or ambiguous OD prints, missing hands and substituted mounts',
  async () => {
    const {
      job: { body },
    } = exactGalleryPrint(reference);
    const carrier = body.models.find((m) => m.id === selected)!;
    const donor = body.models.find((m) => m.id === stock)!;
    expect(shieldPrint(body, carrier, stock)).toEqual(donor);
    expect(shieldPrint(body, donor, stock)).toBeUndefined();
    for (const models of [
      [...body.models, donor],
      body.models.filter((m) => m !== donor),
      ...[
        { designId: undefined },
        { source: 'unknown' },
        { sourceHash: carrier.sourceHash },
      ].map((change) =>
        body.models.map((m) => (m === donor ? { ...m, ...change } : m)),
      ),
    ])
      expect(shieldPrint({ ...body, models }, carrier, stock)).toBeUndefined();
    const input = await readHeldPrint(reference, stock);
    const { geometry, roster } = input;
    const hatchet = roster.loadout.find((m) => m.equipmentId === 'hatchet')!;
    const guard = roster.loadout.find((m) => m.equipmentId === 'mediumshield')!;
    for (const hand of [S.LEFT_HAND, S.RIGHT_HAND]) {
      expect(
        fitVariantShield(
          {
            ...input,
            geometry: {
              ...geometry,
              sections: geometry.sections.filter((s) => s !== hand),
            },
          },
          body.tonnage,
        ),
      ).toBeUndefined();
    }
    expect(
      fitVariantShield({ ...input, board: input.studio }, body.tonnage),
    ).toBeUndefined();
    for (const loadout of [
      [...roster.loadout, hatchet],
      roster.loadout.filter((m) => m !== guard),
      roster.loadout.map((m) =>
        m === guard ? { ...m, location: L.RIGHT_ARM } : m,
      ),
      roster.loadout.map((m) =>
        m === hatchet ? { ...m, slots: [5, 6, 7, 8] } : m,
      ),
      roster.loadout.map((m) =>
        m.isRearMounted ? { ...m, isRearMounted: false } : m,
      ),
    ])
      expect(
        fitVariantShield(
          { ...input, roster: { ...roster, loadout } },
          body.tonnage,
        ),
      ).toBeUndefined();
  },
  60_000,
);

itWithModels(
  'keeps the OE carrier and uses only the labelled OD arms for its right hatchet and left shield',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(reference);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record).toMatchObject({
      modelId: selected,
      stockId: selected,
      approved: false,
    });
    expect(record.checks).toMatchObject({
      paired: 3,
      requested: 3,
      removals: true,
    });
    const v = record.variants.find((v) => v.stockId === stock)!;
    // The donor's centre lasers keep their printed shape and do not meet.
    expect(v).toMatchObject({
      clear: true,
      studio: [],
      board: [],
      shieldFit: { modelId: stock },
    });
    await expectListedGaps(record);
    expect(
      record.variants.filter((v) => v.shieldFit).map((v) => v.stockId),
    ).toEqual([stock]);
    expect(
      record.variants
        .filter((v) => v.stockId.includes('yen-lo-wang'))
        .every((v) => !v.clear),
    ).toBe(true);
    expect(v.warnings).toContain(
      'fitting:mount:recovered:mediumshield:Left Arm@4,5,6,7,8',
    );
    expect(v.warnings.some((w) => w.includes('hatchet'))).toBe(false);
    const donor = job.body.models.find((m) => m.id === stock)!;
    const proof = v.shieldFit!;
    for (const level of LEVELS) {
      const p = proof[level];
      expect(record.levels[level].table.sections).not.toContain(S.RIGHT_HAND);
      expect(p.table.sections).toContain(S.RIGHT_HAND);
      expect(p.inputHash).toBe(donor[level].sha256);
      expect(p.bodyHash).not.toBe(record.levels[level].surfaceHash);
      expect(p.bodyHash).not.toBe(p.stockHash);
      expect(p.guns).toHaveLength(4);
      expect(p.guns.map((g) => g.mouths?.length ?? 1)).toEqual([1, 9, 1, 1]);
      expect(p.guns[0].frame.forward[1]).toBeLessThan(-0.97);
      expect(p.guns[1].frame.forward[1]).toBeGreaterThan(0.97);
      expect(p.guns.every((g) => g.continuousGap > 0)).toBe(true);
      expect(p.hatchet).toMatchObject({
        owner: S.RIGHT_HAND,
        instanceId: 'mount:recovered:hatchet:Right Arm@4,5,6,7',
        gripDirections: 72,
      });
      expect(p.hatchet.fingers).toBe(level === 'studio' ? 11 : 10);
      expect(p.shield).toMatchObject({
        owner: S.LEFT_HAND,
        instanceId: 'mount:recovered:mediumshield:Left Arm@4,5,6,7,8',
        contacts: 12,
      });
      expect(p.shield.adjustment).toBeCloseTo(Math.PI / 12, 10);
      expect(p.shield.grip.forward[0]).toBeCloseTo(0.8, 10);
      expect(p.shield.grip.forward[1]).toBeCloseTo(-0.6, 10);
      expect(p.shield.sourceToFit.scale).toBe(1);
      expect(p.shield.originalHash).not.toBe(p.shield.surfaceHash);
      expect(p.shield.continuousGap).toBeGreaterThan(0.5);
      expect(p.hatchet.continuousGap).toBeGreaterThan(0.6);
      expect(p.losses).toHaveLength(10);
      for (const loss of p.losses) {
        const left = loss.section.startsWith('left-');
        expect(loss.kept).toContain(
          left ? p.hatchet.instanceId : p.shield.instanceId,
        );
        expect(loss.kept).not.toContain(
          left ? p.shield.instanceId : p.hatchet.instanceId,
        );
        expect(loss.kept).toHaveLength(loss.section.endsWith('-torso') ? 4 : 5);
      }
    }
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    const bad = (proofValue: typeof proof | undefined) => ({
      ...result,
      record: {
        ...record,
        variants: record.variants.map((row) =>
          row === v ? { ...row, shieldFit: proofValue } : row,
        ),
      },
    });
    for (const invalid of [
      undefined,
      { ...proof, modelId: selected },
      { ...proof, sourceHash: record.sourceHash },
      {
        ...proof,
        studio: {
          ...proof.studio,
          shield: {
            ...proof.studio.shield,
            sourceToFit: proof.board.shield.sourceToFit,
          },
        },
      },
      {
        ...proof,
        studio: {
          ...proof.studio,
          losses: proof.studio.losses.map((loss, i) =>
            i ? loss : { ...loss, stockHash: proof.studio.stockHash },
          ),
        },
      },
      {
        ...proof,
        board: { ...proof.board, inputHash: proof.studio.inputHash },
      },
      {
        ...proof,
        studio: {
          ...proof.studio,
          hatchet: { ...proof.studio.hatchet, gripDirections: 71 },
        },
      },
      {
        ...proof,
        board: {
          ...proof.board,
          shield: { ...proof.board.shield, adjustment: Math.PI / 15 },
        },
      },
      {
        ...proof,
        studio: { ...proof.studio, guns: proof.studio.guns.slice(1) },
      },
    ])
      expect(() => verifyGalleryResult(job, bad(invalid), false)).toThrow(
        /shield/,
      );
  },
  360_000,
);
