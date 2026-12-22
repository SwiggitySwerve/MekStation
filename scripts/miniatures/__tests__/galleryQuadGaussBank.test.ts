/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels, matchesBarrel, pairedBarrel } from '../gallery/barrels';
import { fitGalleryCuts } from '../gallery/cuts';
import { pairPrint } from '../gallery/pairedPrint';
import { pairedRemovals } from '../gallery/registration';
import { fitGallerySeats } from '../gallery/seats';
import { addSocketSeats } from '../gallery/sockets';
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
  'fits each of the four AP Gauss shafts from its own paired shell and preserves the raw observations',
  async () => {
    const { studio, board, geometry } = await read();
    const raw = [
      ...pairedRemovals(studio.strip.removals, board.strip.removals),
    ].filter(([b]) => b.location === L.RIGHT_TORSO);
    expect(raw).toHaveLength(4);
    expect(raw.filter(([b]) => b.axis)).toHaveLength(2);
    for (const [b, s] of raw) {
      expect(s.axis).toBeDefined();
      expect(pairedBarrel(b, s)).toBeUndefined();
    }
    for (const { strip, paired } of [studio, board]) {
      const right = paired.filter((r) => r.location === L.RIGHT_TORSO);
      expect(right.map((r) => r.axis)).toEqual(
        expect.arrayContaining(raw.map(([, s]) => s.axis)),
      );
      expect(
        strip.removals.find((r) => r.location === L.LEFT_TORSO)?.axis,
      ).toBeUndefined();
      const cuts = fitGalleryCuts(strip.surfaces, geometry);
      const seed = fitGallerySeats(
        strip.surfaces,
        geometry,
        cuts,
        strip.removals,
      );
      const bank = fitBarrels(
        paired,
        addSocketSeats(strip.surfaces, geometry, cuts, paired, seed),
      ).filter((s) => s.id.startsWith('rt-front'));
      expect(bank).toHaveLength(4);
      for (const [, r] of raw)
        expect(bank.filter((s) => matchesBarrel(s, r.axis!))).toHaveLength(1);
    }
  },
  30000,
);

itWithModels(
  'declines the bank when a single board muzzle moves within its unchanged housing bounds',
  async () => {
    const { studio, board, stock, stockId, geometry } = await read();
    const { status, roster } = stock.find((r) => r.id === stockId)!;
    const root = board.strip.removals.find(
      (r) => r.location === L.RIGHT_TORSO && r.axis,
    )!;
    const [x, y, z] = root.center;
    let moved = 0;
    const shifted = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (
          Math.abs(positions[i] - x) < root.width / 3 &&
          Math.abs(positions[i + 2] - z) < root.height / 3 &&
          Math.abs(positions[i + 1] - y - root.reach!) < 0.0001
        ) {
          positions[i] += root.width / 5;
          moved++;
        }
      return { ...s, positions };
    });
    expect(moved).toBeGreaterThan(4);
    const result = pairPrint({
      studio: studio.original,
      board: shifted,
      stockId,
      geometry,
      identified: true,
      status,
      roster,
      variants: stock.map((s) => s.status.weapons),
    });
    for (const level of [result.studio, result.board]) {
      const bank = level.paired.filter((r) => r.location === L.RIGHT_TORSO);
      expect(bank).toHaveLength(4);
      expect(bank.every((r) => !r.axis)).toBe(true);
    }
  },
  30000,
);
