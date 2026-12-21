/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import {
  fitBarrels,
  matchesBarrel,
  pairedBarrel,
  pairedEnvelope,
} from '../gallery/barrels';
import { fitGalleryCuts } from '../gallery/cuts';
import { confirmedJumpLaser } from '../gallery/jumpLaser';
import { fitGallerySeats } from '../gallery/seats';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const read = galleryPrintFixture(
  'ostscout-ott-7j',
  C.BIPED,
  'ostscout-mid-jump',
);

itWithModels(
  'fits the pitched center laser on a jumping sculpt without changing the raw board measurement',
  async () => {
    const { studio, board, score, geometry } = await read();
    expect(score.identified).toBe(false);
    const [high] = studio.strip.removals;
    const [low] = board.strip.removals;
    expect(high.axis).toBeDefined();
    expect(low.axis).toBeDefined();
    expect(pairedBarrel(low, high)).toBeUndefined();
    expect(pairedEnvelope(low, high)).toBeUndefined();
    expect(high.axis!.frame.forward[2]).toBeLessThan(-0.07);
    expect(low.axis!.frame.forward[2]).toBeLessThan(-0.12);
    for (const level of [studio, board]) {
      expect(level.paired).toHaveLength(1);
      expect(level.paired[0].axis).toEqual(high.axis);
      expect(level.paired[0].stockPiece).toBeUndefined();
      const { surfaces, removals } = level.strip;
      const cuts = fitGalleryCuts(surfaces, geometry);
      const seats = fitGallerySeats(surfaces, geometry, cuts, removals);
      const laser = fitBarrels(level.paired, seats).find(
        (s) => s.id === 'ct-front',
      )!;
      expect(matchesBarrel(laser, high.axis!)).toBe(true);
    }
  },
  30000,
);

itWithModels(
  'requires an intact matching board shaft and a single forward center weapon on a rigid pose',
  async () => {
    const { board, studio, stock, stockId, geometry } = await read();
    const { status } = stock.find((row) => row.id === stockId)!;
    const [low] = board.strip.removals,
      [high] = studio.strip.removals;
    const confirm = ({
      source = board.original,
      root = low,
      target = high,
      shape = geometry,
      roster = status,
    } = {}) => confirmedJumpLaser(source, root, target, shape, roster);
    expect(confirm()).toEqual(high.axis);
    expect(confirm({ source: board.strip.surfaces })).toBeUndefined();
    expect(
      confirm({
        root: {
          ...low,
          removedTriangles: low.removedTriangles - 1,
        },
      }),
    ).toBeUndefined();
    expect(confirm({ root: { ...low, rear: true } })).toBeUndefined();
    expect(confirm({ shape: { ...geometry, rigid: false } })).toBeUndefined();
    expect(
      confirm({
        roster: {
          ...status,
          weapons: [{ ...status.weapons[0], style: 'laser.s1' }],
        },
      }),
    ).toBeUndefined();
    expect(
      confirm({
        roster: {
          ...status,
          weapons: [...status.weapons, ...status.weapons],
        },
      }),
    ).toBeUndefined();
    const { frame } = high.axis!;
    const [x, y, z] = frame.origin;
    expect(
      confirm({
        target: {
          ...high,
          axis: {
            ...high.axis!,
            frame: { ...frame, origin: [x + high.width / 3, y, z] },
          },
        },
      }),
    ).toBeUndefined();
  },
  30000,
);
