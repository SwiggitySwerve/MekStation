/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { pairedWristRacks } from '../gallery/wristRacks';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const print = galleryPrintFixture(
  'buccaneer-bcn-3r',
  undefined,
  'buccaneer-bcn-6w',
);

itWithModels(
  'locates the third Buccaneer MML below the right fist and keeps the other two chest faces flush',
  async () => {
    const p = await print();
    expect(p.stockId).toBe('buccaneer-bcn-6w');
    expect(p.score).toMatchObject({ paired: 3, requested: 4, issues: 1 });
    for (const level of [p.studio, p.board]) {
      expect(level.strip.warnings).toEqual([]);
      const bare = stripMesh(level.strip.surfaces, G.Upper);
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO, L.RIGHT_ARM]) {
        const root = level.paired.find((r) => r.location === location)!;
        expect(root.openings).toBe(5);
        expect(root.face?.wells).toHaveLength(5);
        expect(root.face).toEqual(
          p.studio.paired.find((r) => r.location === location)?.face,
        );
        expect(root.capTriangles).toBeGreaterThan(0);
        expect(root.reach).toBeCloseTo(0.19389, 4);
        for (const well of root.face!.wells!) {
          const [x, y, z] = applyFrame(root.face!.frame, [
            well.x,
            -root.reach!,
            well.z,
          ]);
          expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 3);
        }
        if (location === L.RIGHT_ARM) {
          expect(root.center[1]).toBeGreaterThan(10);
          expect(root.center[2]).toBeLessThan(28);
        }
      }
    }
  },
  60000,
);

itWithModels(
  'rejects a coarse source missing the physical launcher inserts even with matching removal records',
  async () => {
    const p = await print();
    const { roster, status } = p.stock.find((s) => s.id === p.stockId)!;
    const high = stripGalleryWeapons(
      p.studio.original,
      p.geometry,
      roster.loadout,
    );
    const low = stripGalleryWeapons(
      p.board.original,
      p.geometry,
      roster.loadout,
    );
    const tryPair = (source: typeof p.board.original) =>
      pairedWristRacks(
        high,
        low,
        p.studio.original,
        source,
        p.geometry,
        status,
      );
    expect(tryPair(p.board.original)?.pairs.size).toBe(3);
    expect(tryPair(p.board.strip.surfaces)).toBeUndefined();
  },
  60000,
);
