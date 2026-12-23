/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry, LatheGeometry, Vector2 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { projectStockSeat } from '../gallery/alignment';
import { barrelAxis } from '../gallery/barrelAxis';
import { pairedBarrel } from '../gallery/barrels';
import { readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { supported } from '../gallery/stripCandidates';
import { galleryBounds, stripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { crosses, meshTree } from '../mounts/checks';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The ridge slopes down toward the muzzle, pulling the exposed section
// centers off the line through the two circular ends of the sleeve.
function ridged(sign: number, change?: 'offset' | 'long' | 'sloped') {
  const length = change === 'long' ? 4.7 : 2.35;
  const barrel = new LatheGeometry(
    [
      [1.35, -7.5],
      [1.25, -6],
      [1, -0.2],
      [1, length - 0.3],
      [0.78, length],
      [0.54, length],
      [0.54, length - 0.34],
      [0, length - (change === 'sloped' ? 0.27 : 0.34)],
    ].map(([r, y]) => new Vector2(r, y)),
    24,
    Math.PI / 24, // Keep the mesh seam between cardinal probes.
  );
  const p = barrel.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Both rings still fit individually, but their centers disagree.
    if (change === 'offset' && y < -7) p.setX(i, p.getX(i) + 0.0105);
    if (y > -1 && p.getZ(i) > 0.99)
      p.setZ(i, p.getZ(i) + 0.24 * (1 - y / length));
  }
  const plate = new BoxGeometry(6, 2, 6).translate(0, -1, 0);
  const mesh = stripMesh(
    [barrel, plate].map((g) => {
      if (sign < 0) g.rotateZ(Math.PI);
      return {
        group: G.Upper,
        material: M.Armor,
        positions: Float32Array.from(g.getAttribute('position').array),
        normals: Float32Array.from(g.getAttribute('normal').array),
        indices: Uint32Array.from(g.getIndex()!.array),
      };
    }),
    G.Upper,
  );
  const { lo, hi } = mesh.shells[0];
  const c = supported(mesh, { kind: 'shell', shell: 0, lo, hi }, sign, 40)!;
  return barrelAxis(mesh, c, sign)!;
}

it.each([1, -1])(
  'uses a buried collar only for a short, concentric, recessed barrel facing %s',
  (sign) => {
    const axis = ridged(sign);
    expect(axis.frame.forward).toEqual([0, sign, 0]);
    expect(axis.frame.origin[1]).toBeCloseTo(sign * 2.35, 5);
    expect(axis.reach).toBeCloseTo(2.35, 5);
    expect(axis.width).toBeCloseTo(2 * Math.cos(Math.PI / 24), 4);
    for (const changed of ['offset', 'long', 'sloped'] as const) {
      expect(ridged(sign, changed).frame.forward[2]).toBeLessThan(-0.02);
    }
  },
);

itWithModels(
  'seats the Lao Hu LB 10-X on the forearm at the artist muzzle on both meshes',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(
      'lao-hu-lhu-2b',
      'lao-hu-lhu-3b',
    );
    const { record } = await prepareBody(job, recipes, directory, false);
    // The mech's tonnage sets every gun's size.
    const sizing = { tonnage: job.body.tonnage };
    const shared = record.levels.studio.removals.find(
      (v) => v.location === L.RIGHT_ARM,
    )!.axis!;
    const roots = [MountLevel.Studio, MountLevel.Board].map((level) => {
      const r = record.levels[level];
      const arm = r.removals.find((v) => v.location === L.RIGHT_ARM)!;
      const surfaces = readGalleryLevel(job.asset, level, directory);
      const original = stripMesh(surfaces, G.Upper);
      const shell = original.shells[level === MountLevel.Studio ? 24 : 22];
      expect(arm.removedTriangles).toBe(shell.triangles.length);
      const { lo, hi, id } = shell;
      const c = supported(
        original,
        { kind: 'shell', shell: id, lo, hi },
        1,
        galleryBounds(surfaces).height,
      )!;
      expect(arm.axis!.frame.forward).toEqual([0, 1, 0]);
      expect(arm.axis!.frame.origin[1]).toBeCloseTo(hi[1], 5);
      expect(arm.axis!.reach).toBeCloseTo(c.reach, 5);
      const seat = r.table.hardpoints.find((v) => v.id === 'ra-front')!;
      expect(seat.barrelFit).toBeDefined();
      expect(seat.barrelFit!.estimated).toBeUndefined();
      const stock = r.stockPlacements.find((v) => v.hardpointId === seat.id)!;
      const [gun] = seatHardware(seat, [stock.style], level, sizing).weapons;
      const { extent, orientation } = projectStockSeat(seat, gun);
      if (!extent) throw Error('No measurable right-arm gun on ' + level);
      expect(orientation).toEqual({ yaw: 0, pitch: 0, roll: 0 });
      // The thickness is the table's, the length stays the artist's.
      const table = gunExtents(stock.style, level, sizing);
      expect(extent.width).toBeCloseTo(table.width, 4);
      expect(extent.height).toBeCloseTo(table.height, 4);
      expect(extent.depth).toBeCloseTo(shared.reach, 4);
      // Exposed sections measure just under 2 units plus the small top ridge.
      expect(shared.width).toBeCloseTo(1.96, 2);
      expect(shared.height).toBeCloseTo(2.15, 2);
      const contact = seatContact(seat);
      expect(Math.abs(contact[1] + extent.depth - hi[1])).toBeLessThan(0.03);
      expect(Math.abs(contact[1] - c.center[1])).toBeLessThan(0.03);
      expect(Math.abs(contact[0] - c.center[0])).toBeLessThan(0.05);
      expect(Math.abs(contact[2] - c.center[2])).toBeLessThan(0.05);
      expect(crosses(meshTree(gun), shellTree(original, c.support!))).toBe(
        true,
      );
      return arm;
    });
    expect(pairedBarrel(roots[1], roots[0])).toEqual(roots[0].axis);
    await expectListedGaps(record);
  },
  60_000,
);
