/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const read = galleryPrintFixture(
  'fire-scorpion-unknown',
  C.QUAD,
  'fire-scorpion-3',
);

itWithModels(
  'keeps both physical Ultra AC/20 bores together on the left Fire Scorpion socket',
  async () => {
    const { studio, board } = await read();
    expect(
      studio.paired.find((r) => r.location === L.LEFT_TORSO)?.axis?.frame,
    ).toEqual(
      board.paired.find((r) => r.location === L.LEFT_TORSO)?.axis?.frame,
    );
    for (const level of [studio, board]) {
      const ac = level.paired.find((r) => r.location === L.LEFT_TORSO)!;
      expect(ac.sleeveWells).toBe(2);
      expect(ac.stockPiece?.style).toBe('autocannon.ultra.s3.r20');
      expect(ac.axis).toBeDefined();
      expect(level.paired.filter((r) => r.stockPiece)).toHaveLength(1);
    }
  },
  30000,
);
