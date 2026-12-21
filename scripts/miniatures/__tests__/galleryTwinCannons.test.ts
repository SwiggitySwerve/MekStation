/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { pairedBarrel } from '../gallery/barrels';
import { stripGalleryWeapons } from '../gallery/strip';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const left = (removals: readonly IRemoval[]) =>
  removals
    .filter((r) => r.location === L.LEFT_ARM)
    .sort((a, b) => a.center[0] - b.center[0]);
const print = galleryPrintFixture('shrike-unknown');

itWithModels(
  'pairs both Shrike Ultra AC/10s independently, retaining both collars and removing their support tabs',
  async () => {
    const { board, studio, asset } = await print();
    expect(asset.id).toBe('shrike-2');
    const high = left(studio.strip.removals),
      low = left(board.strip.removals);
    expect(high).toHaveLength(2);
    expect(low).toHaveLength(2);
    for (const [i, source] of high.entries()) {
      const other = low[i];
      expect(source.removedTriangles).toBe([650, 637][i]);
      expect(other.removedTriangles).toBe([118, 122][i]);
      // Only the full print has two complete aperture rims per gun.
      expect(other.axis).toBeUndefined();
      expect(other.supportAxis).toBeDefined();
      expect(pairedBarrel(source, other)).toBeUndefined();
      const axis = pairedBarrel(other, source)!;
      expect(axis).toBeDefined();
      expect(frameErrors(axis.frame)).toEqual([]);
      expect(axis.frame.origin[0]).toBeCloseTo([-14.62862, -11.9428][i], 3);
      expect(axis.frame.forward[0]).toBeCloseTo(0.05465, 4);
      expect(axis.frame.forward[2]).toBeCloseTo(0.06556, 4);
      expect(axis.frame.up[0]).toBeCloseTo(0.19466, 4);
      expect(axis.width).toBeCloseTo(0.793, 2);
      expect(axis.height).toBeCloseTo(1.606, 2);
      expect(axis.reach).toBeCloseTo(6.66967, 3);
      for (const level of [board, studio])
        expect(left(level.paired)[i].axis).toEqual(axis);
    }
    for (const level of [studio, board]) {
      const mesh = stripMesh(level.strip.surfaces, G.Upper);
      const collars = mesh.shells.filter(
        (s) =>
          s.hi[0] < -10 &&
          s.lo[1] > 11 &&
          s.hi[1] < 13 &&
          s.lo[2] > 23 &&
          s.hi[2] < 26,
      );
      expect(collars).toHaveLength(2);
      expect(
        mesh.shells.filter(
          (s) => s.hi[0] < -10 && s.hi[1] > 13 && s.lo[2] > 23 && s.hi[2] < 27,
        ),
      ).toEqual([]);
    }
  },
  30000,
);

itWithModels(
  'never crosses the arm search edge for a single gun, another family or a rear-facing partner',
  async () => {
    const { board, geometry, stock } = await print();
    const { loadout } = stock.find((r) => r.id === 'shrike-2')!.roster;
    const ppc = stock
      .find((r) => r.id === 'shrike-3')!
      .roster.loadout.find((m) => m.location === L.LEFT_ARM)!;
    const first = loadout.find((m) => m.location === L.LEFT_ARM)!;
    for (const changed of [
      loadout.filter((m) => m !== first),
      loadout.map((m) =>
        m === first ? { ...ppc, instanceId: m.instanceId } : m,
      ),
      loadout.map((m) => (m === first ? { ...m, isRearMounted: true } : m)),
    ]) {
      const strip = stripGalleryWeapons(board.original, geometry, changed);
      expect(left(strip.removals).some((r) => r.center[0] > -13)).toBe(false);
    }
  },
  30000,
);

itWithModels(
  'requires a separate physical support tab for the inboard gun',
  async () => {
    const { board, geometry, stock } = await print();
    const { loadout } = stock.find((r) => r.id === 'shrike-2')!.roster;
    const mesh = stripMesh(board.original, G.Upper);
    const tab = mesh.shells.find(
      (s) =>
        s.lo[0] > -13 &&
        s.hi[0] < -12 &&
        s.lo[1] > 12 &&
        s.hi[1] < 15 &&
        s.lo[2] > 23 &&
        s.hi[2] < 25,
    )!;
    expect(tab.triangles).toHaveLength(8);
    const edited = new StripEdits(mesh);
    expect(edited.remove(tab.triangles)).toBe(true);
    const stripped = stripGalleryWeapons(
      edited.apply(board.original),
      geometry,
      loadout,
    );
    expect(left(stripped.removals).some((r) => r.center[0] > -13)).toBe(false);
  },
  30000,
);
