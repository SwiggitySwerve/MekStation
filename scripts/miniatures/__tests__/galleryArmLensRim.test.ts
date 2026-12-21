/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { pairedArmLens } from '../gallery/armLensRim';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { createGalleryVerifier } from '../gallery/verify';
import { createClearanceCheck } from '../gallery/verifyClearance';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'anzu-zu-g60';
const print = galleryPrintFixture(id);

itWithModels(
  'requires an identified braced PPC and an independent, paired lens with matching stock order',
  async () => {
    const choice = await print();
    const { paired } = choice.board;
    const ppc = paired.find((r) => r.bracedPpc)!;
    const lens = paired.find((r) => r.location === ppc.location && r !== ppc)!;
    const replace = (root: typeof ppc, change: Partial<typeof ppc>) => ({
      ...choice,
      board: {
        ...choice.board,
        paired: paired.map((r) => (r === root ? { ...r, ...change } : r)),
      },
    });
    expect(pairedArmLens(choice)?.location).toBe(ppc.location);
    for (const other of [
      { ...choice, score: { ...choice.score, identified: false } },
      replace(ppc, { bracedPpc: undefined }),
      replace(ppc, { stockSocketOrder: undefined }),
      replace(lens, { rear: true }),
      replace(lens, { axis: { ...lens.axis!, reach: lens.axis!.reach * 2 } }),
      { ...choice, board: { ...choice.board, paired: [...paired, lens] } },
    ]) {
      expect(pairedArmLens(other)).toBeUndefined();
    }
  },
  60000,
);

itWithModels(
  'opens the Anzu outer lens for wider swaps and keeps both stock arm assemblies unchanged',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(id);
    const result = await prepareBody(job, recipes, directory, false);
    verifyGalleryResult(job, result, false);
    const selected = await print();
    const { record } = result;
    expect(record.modelId).toBe(id);
    expect(record.checks).toMatchObject({
      paired: 4,
      requested: 4,
      geometry: true,
    });
    expect(record.variants.every((v) => v.clear)).toBe(true);
    for (const level of LEVELS) {
      const { table, surfaceHash, stockPlacements } = record.levels[level];
      const body = selected[level].strip.surfaces;
      expect(surfaceDigest(body)).toBe(surfaceHash);
      const seat = table.hardpoints.find((s) => s.id === 'ra-front-2')!;
      const fit = seat.barrelFit!;
      const lifted = {
        ...seat,
        barrelFit: {
          ...fit,
          housingScale: undefined,
          housingStyles: undefined,
        },
      };
      const original = {
        ...seat,
        barrelFit: { ...lifted.barrelFit, rim: undefined },
      };
      const prior = {
        ...table,
        hardpoints: table.hardpoints.map((s) => (s === seat ? original : s)),
      };
      const checker = createClearanceCheck(body, level);
      const input = { assetId: id, bodySurfaces: body, level };
      const source = selected.stock.find((v) => v.id === id)!.roster.loadout;
      const laser = stockPlacements.find((p) => p.hardpointId === seat.id)!;
      expect(laser.style).toBe('laser.er.s2');
      const swap = source.map((m) =>
        m.instanceId === laser.instanceId
          ? { ...m, equipmentId: 'ppc', name: 'PPC' }
          : m,
      );
      const verify = createGalleryVerifier(body, table, level);
      expect(verify.checkLoadout(swap, prior)).toEqual(
        level === MountLevel.Board ? ['blocked:ra-front-2[0]'] : [],
      );
      expect(verify.checkLoadout(swap)).toEqual([]);
      expect(fit.rim?.styles).toEqual(
        expect.arrayContaining(['ppc.s2', 'gauss.s2', 'ppc.light.s1']),
      );
      expect(fit.rim!.styles).not.toContain(laser.style);
      expect(fit.rim!.styles).not.toContain('laser.s2');
      expect((fit.front - HEEL_INSET) * seat.anchor.rest.scale).toBeCloseTo(
        0.1676,
        4,
      );
      expect(
        (fit.rim!.front - HEEL_INSET) * seat.anchor.rest.scale,
      ).toBeCloseTo(0.428, 2);
      // The lowered side wall is tighter than the original shaft. Its
      // limiting board contact is on the Arrow IV housing, not this PPC.
      const bounds = (s: typeof seat) =>
        groupBounds(seatHardware(s, ['ppc.s2'], level).weapons[0], s.group);
      const before = bounds(lifted);
      const after = bounds(seat);
      expect(after.hi[0] - after.lo[0]).toBeCloseTo(1.11864, 4);
      expect(after.hi[1]).toBeCloseTo(before.hi[1], 5);
      expect(after.lo[1]).toBeCloseTo(before.lo[1], 5);
      expect(fit.housingStyles).toEqual(fit.rim!.styles);
      for (const style of fit.rim!.styles) {
        const styles = [style];
        expect(checker.inspect({ seat: original, styles }).issues).toEqual(
          level === MountLevel.Board ? ['blocked:ra-front-2[0]'] : [],
        );
        expect(checker.inspect({ seat, styles }).issues).toEqual([]);
      }
      for (const { roster } of selected.stock) {
        const loadout = roster.loadout;
        const before = assembleCustomMount({ ...input, table: prior, loadout });
        const after = assembleCustomMount({ ...input, table, loadout });
        expect(after.placements).toEqual(before.placements);
        expect(surfaceDigest(after.surfaces)).toBe(
          surfaceDigest(before.surfaces),
        );
      }
    }
  },
  90000,
);
