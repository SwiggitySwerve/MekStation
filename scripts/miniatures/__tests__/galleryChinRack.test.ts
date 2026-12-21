/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmCannon } from '../gallery/armCannon';
import { pairedChinRack } from '../gallery/chinRack';
import { stripGalleryWeapons } from '../gallery/strip';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'rejects a displaced chin, a mismatched board cannon or a reordered stock arm',
  async () => {
    const print = await galleryPrintFixture('bandersnatch-bndr-01a')();
    const { geometry, studio, board } = print;
    const { status, roster } = print.stock.find((s) => s.id === print.stockId)!;
    const [high, low] = [studio, board].map((s) =>
      stripGalleryWeapons(s.original, geometry, roster.loadout),
    );
    const inputs = [high.surfaces, low.surfaces, board.original];
    const before = inputs.map(surfaceDigest);
    const shift = (surfaces: typeof low.surfaces) =>
      surfaces.map((s) => ({
        ...s,
        positions: s.positions.map((v, i) => (i % 3 ? v : v + 0.11)),
      }));
    const chin = pairedChinRack(high, low, geometry, status)!;
    const arms = pairedArmCannon(chin, board.original, geometry, status)!;
    for (const [original, rack, finished] of [
      [high, chin.high, arms.high],
      [low, chin.low, arms.low],
    ]) {
      expect(rack.removals.slice(0, -1)).toEqual(original.removals);
      expect(rack.removals.at(-1)?.location).toBe(L.HEAD);
      expect(finished.removals.filter((r) => r.openings)).toEqual(
        rack.removals.filter((r) => r.openings),
      );
    }
    // All five blind floors can still be visible through off-center rays.
    expect(
      pairedChinRack(
        high,
        { ...low, surfaces: shift(low.surfaces) },
        geometry,
        status,
      ),
    ).toBeUndefined();
    expect(
      pairedArmCannon(chin, shift(board.original), geometry, status),
    ).toBeUndefined();
    expect(
      pairedArmCannon(chin, board.original, geometry, {
        ...status,
        weapons: [...status.weapons].reverse(),
      }),
    ).toBeUndefined();
    expect(inputs.map(surfaceDigest)).toEqual(before);
  },
  60000,
);
