/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from '../gallery/types';

import { pairedBarrel } from '../gallery/barrels';
import { stripGalleryWeapons } from '../gallery/strip';
import { removalShortfall } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'penetrator-ptr-4d';
const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
function row(roots: readonly IRemoval[], side: L) {
  return roots
    .filter((r) => r.location === side && !r.rear)
    .sort((a, b) => Math.abs(a.center[0]) - Math.abs(b.center[0]));
}

const print = galleryPrintFixture(id);

itWithModels(
  'pairs all six independent recessed pulse lasers with the actual Penetrator visor hull',
  async () => {
    const { board, studio, score } = await print();
    expect(score).toMatchObject({
      modelId: id,
      paired: 9,
      requested: 9,
      issues: 0,
    });
    // Selected independently from the six isolated shell contacts on each
    // print. Keep the original glass, deep well walls and their paint intact.
    expect(surfaceDigest(studio.strip.surfaces)).toBe(
      'b734c9d6458aad0c14ef9c7f2efb27f9d9c4a0e3f52148f9fa4761c019440e90',
    );
    expect(surfaceDigest(board.strip.surfaces)).toBe(
      '678d27bb158e3e3a43f5415abf72ebd954abc6942bdd2f8943d889ffc15d4376',
    );
    for (const side of sides) {
      const high = row(studio.strip.removals, side);
      const low = row(board.strip.removals, side);
      expect(high).toHaveLength(3);
      expect(low).toHaveLength(3);
      for (const [i, root] of high.entries()) {
        const axis = pairedBarrel(low[i], root)!;
        expect(axis).toBeDefined();
        expect(frameErrors(axis.frame)).toEqual([]);
        expect(axis.frame.forward[2]).toBeCloseTo(-0.08194, 4);
        expect(axis.width).toBeCloseTo(2.1, 1);
        expect(axis.height).toBeCloseTo(2.1, 1);
        expect(axis.reach).toBeCloseTo([0.505, 0.42592, 0.4505][i], 4);
        expect(Math.abs(axis.frame.origin[0])).toBeCloseTo(
          [5.47, 8.67, 11.88][i],
          1,
        );
        expect(row(board.paired, side)[i].axis).toEqual(axis);
        expect(row(studio.paired, side)[i].axis).toEqual(axis);
      }
    }
  },
  30000,
);

itWithModels(
  'leaves both recessed rows alone with an incomplete, wrong-family or rear-facing roster',
  async () => {
    const { board, geometry, stock } = await print();
    const { loadout } = stock.find((s) => s.id === id)!.roster;
    const bank = loadout.filter((m) => m.location === L.LEFT_TORSO);
    const gun = bank[0];
    const arm = loadout.find((m) => m.location === L.LEFT_ARM)!;
    for (const changed of [
      loadout.filter((m) => m !== gun),
      loadout.map((m) =>
        m === gun
          ? { ...arm, location: gun.location, instanceId: gun.instanceId }
          : m,
      ),
      loadout.map((m) =>
        m.location && sides.includes(m.location)
          ? { ...arm, location: m.location, instanceId: m.instanceId }
          : m,
      ),
      loadout.map((m) => (m === gun ? { ...m, isRearMounted: true } : m)),
    ]) {
      const strip = stripGalleryWeapons(board.original, geometry, changed);
      for (const side of sides) expect(row(strip.removals, side)).toEqual([]);
      expect(strip.warnings).toContain(
        removalShortfall({ location: L.RIGHT_TORSO, rear: false }, 0, 3),
      );
    }
  },
  30000,
);

itWithModels(
  'keeps both banks intact when an otherwise matching lens is missing or aims off-axis',
  async () => {
    const { board, geometry, stock } = await print();
    const { loadout } = stock.find((s) => s.id === id)!.roster;
    const mesh = stripMesh(board.original, G.Upper);
    const edits = new StripEdits(mesh);
    // The inner right lens is its own shell. Pivot it about its muzzle,
    // preserving a visible face at the original position and depth.
    expect(edits.remove(mesh.shells[10].triangles)).toBe(true);
    const bare = edits.apply(board.original);
    const pivot = new Vector3(
      ...row(board.strip.removals, L.RIGHT_TORSO)[0].axis!.frame.origin,
    );
    const axis = new Vector3(1, 0, 0);
    const tilted = edits.removed(board.original).map((surface) => {
      const positions = surface.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        new Vector3()
          .fromArray(positions, i)
          .sub(pivot)
          .applyAxisAngle(axis, 0.05)
          .add(pivot)
          .toArray(positions, i);
      return { ...surface, positions };
    });
    for (const altered of [bare, [...bare, ...tilted]]) {
      const strip = stripGalleryWeapons(altered, geometry, loadout);
      for (const side of sides) {
        expect(row(strip.removals, side)).toHaveLength(0);
        expect(strip.warnings).toContain(
          removalShortfall({ location: side, rear: false }, 0, 3),
        );
      }
    }
  },
  30000,
);
