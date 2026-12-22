/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { pairedCenterLens } from '../gallery/centerLens';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { createClearanceCheck } from '../gallery/verifyClearance';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'mongoose-ii-mon-266';
const print = galleryPrintFixture(id);

itWithModels(
  'requires an identified and fully paired front lens on both meshes',
  async () => {
    const choice = await print();
    expect(pairedCenterLens(choice)).toBeDefined();
    expect(
      pairedCenterLens({
        ...choice,
        score: { ...choice.score, identified: false },
      }),
    ).toBeUndefined();
    const [root] = choice.board.paired;
    for (const paired of [[], [root, root], [{ ...root, rear: true }]]) {
      expect(
        pairedCenterLens({ ...choice, board: { ...choice.board, paired } }),
      ).toBeUndefined();
    }
  },
  60000,
);

itWithModels(
  'clears wide replacements through the Mongoose II chest ring without moving any stock laser',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const selected = await print();
    const { record } = result;
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 1,
      requested: 1,
      geometry: true,
      registration: true,
    });
    expect(record.variants.every((v) => v.clear)).toBe(true);
    for (const level of LEVELS) {
      const { table, surfaceHash } = record.levels[level];
      const body = selected[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const seat = table.hardpoints.find((s) => s.id === 'ct-front')!;
      const fit = seat.barrelFit!;
      const original = { ...seat, barrelFit: { ...fit, rim: undefined } };
      const checker = createClearanceCheck(body, level);
      const ppc = ['ppc.s2'] as const;
      expect(checker.inspect({ seat: original, styles: ppc }).issues).toEqual(
        level === MountLevel.Board ? ['blocked:ct-front[0]'] : [],
      );
      expect(checker.inspect({ seat, styles: ppc }).issues).toEqual([]);
      expect(fit.rim?.styles).toContain('ppc.s2');
      expect(fit.rim?.styles).toContain('gauss.s2');
      expect((fit.front - HEEL_INSET) * seat.anchor.rest.scale).toBeCloseTo(
        0.21893,
        4,
      );
      expect(
        (fit.rim!.front - HEEL_INSET) * seat.anchor.rest.scale,
      ).toBeCloseTo(0.56, 2);
      expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.08716, 4);
      for (const style of ['laser.er.s3', 'laser.er.s2', 'laser.s2'] as const) {
        expect(fit.rim?.styles).not.toContain(style);
        expect(
          surfaceDigest(seatHardware(seat, [style], level).weapons[0]),
        ).toBe(
          surfaceDigest(seatHardware(original, [style], level).weapons[0]),
        );
      }
      const prior = {
        ...table,
        hardpoints: table.hardpoints.map((s) => (s === seat ? original : s)),
      };
      for (const { roster } of selected.stock) {
        const input = {
          assetId: selected.asset.id,
          bodySurfaces: body,
          level,
          loadout: roster.loadout,
        };
        expect(
          surfaceDigest(assembleCustomMount({ ...input, table }).surfaces),
        ).toBe(
          surfaceDigest(
            assembleCustomMount({ ...input, table: prior }).surfaces,
          ),
        );
      }
    }
  },
  90000,
);
