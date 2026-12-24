/**
 * The stock guns are checked again on the table they are drawn with, after
 * the cover plates went in.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { withCoverPlates } from '@/components/gameplay/miniatureAssets/coverPlate';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { measureLevel } from '../gallery/measure';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('@/components/gameplay/miniatureAssets/coverPlate', () => {
  const actual = jest.requireActual(
    '@/components/gameplay/miniatureAssets/coverPlate',
  );
  return { ...actual, withCoverPlates: jest.fn(actual.withCoverPlates) };
});

const ref = 'locust-lct-1v';
const read = galleryPrintFixture(ref);

itWithModels(
  'sees what the plated table changes for the stock guns',
  async () => {
    const { asset, geometry, stock, stockId, board } = await read();
    const { body } = exactGalleryPrint(ref).job;
    const loadouts = stock.map((row) => row.roster.loadout);
    const measure = () =>
      measureLevel(
        { asset, body, geometry, stockId, loadouts, views: false },
        MountLevel.Board,
        board,
      );
    const row = stock.findIndex((s) => s.id === stockId);
    const { record, stockIssues } = await measure();
    const plated = record.table.hardpoints.find((s) => s.coverPlate)!;
    expect(plated).toBeDefined();
    expect(stockIssues[row]).toEqual([]);

    // Remove the spare points too, or the gun can move to a bracket on the
    // same pod. Only the check after plating sees the missing gun.
    jest.mocked(withCoverPlates).mockImplementationOnce((table) => ({
      ...table,
      hardpoints: table.hardpoints.filter(
        (s) => s.location !== plated.location || s.facing !== plated.facing,
      ),
    }));
    const changed = await measure();
    expect(changed.stockIssues[row]).toEqual([
      expect.stringMatching(/^missing:/),
    ]);
  },
  60_000,
);
