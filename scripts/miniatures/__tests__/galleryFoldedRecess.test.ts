/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { podOffset } from '@/components/gameplay/miniatureHierarchy/podProfile';

import { measureLevel } from '../gallery/measure';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// Physical offsets inside the top chin mouth and the lower diagonal mouth.
// Both bore centers and both front rims clear the carrier without a depth
// limit. The offsets are shares of the table tube radius.
itWithModels.each([
  ['bandersnatch-bndr-01a', 'bandersnatch-bndr-01ar', 'hd-front', 4, 0, 0.76],
  ['fire-falcon-prime', 'fire-falcon-prime', 'lt-front', 2, 0.55, -0.55],
] as const)(
  'keeps the folded stock openings on %s clear of the stripped carrier',
  async (id, model, socket, index, dx, dz) => {
    const { job } = exactGalleryPrint(id, model);
    // The mech's tonnage sets every gun's size.
    const sizing = { tonnage: job.body.tonnage };
    const print = await galleryPrintFixture(id, undefined, model)();
    const input = {
      ...job,
      geometry: print.geometry,
      stockId: print.stockId,
      loadouts: print.stock.map(({ roster }) => roster.loadout),
      views: false,
    };
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { record, surfaces } = await measureLevel(
        input,
        level,
        print[level],
        reference,
      );
      reference = record.table.hardpoints;
      const seat = reference.find((s) => s.id === socket)!;
      const { style } = record.stockPlacements.find(
        (p) => p.hardpointId === socket,
      )!;
      const pod = seat.podFace!;
      const profile = pod.profile!;
      const frame = seat.anchor.rest;
      const source = print[level].paired.find(
        (r) => r.location === seat.location && r.face?.ramp,
      )!.face!;
      expect(frame.forward).toEqual(source.frame.forward);
      expect(frame.up).toEqual(source.frame.up);
      const cells = profileCells(profile, style, BodyRegion.Torso);
      expect(cells).toHaveLength(source.wells!.length);
      for (const [i, cell] of cells.entries()) {
        const w = source.wells![i];
        const center = applyFrame(frame, [
          cell.x,
          pod.front + podOffset(profile.ramp, cell.z),
          cell.z,
        ]);
        const expected = applyFrame(source.frame, [
          w.x,
          podOffset(source.ramp, w.z),
          w.z,
        ]);
        expect(
          Math.hypot(...center.map((v, k) => v - expected[k])),
        ).toBeLessThan(1e-5);
        expect(profile.wells![i].radius * frame.scale).toBeCloseTo(w.radius, 5);
      }
      const radius = gunFactors(style, sizing).mouth! / 2;
      const [x, z] = [dx, dz].map((share) => (share * radius) / frame.scale);
      // Trace the same off-axis ray into the emitted wall and the body.
      // The board simplification puts the Falcon's closure closer to the lip.
      const local = invertFrame(frame);
      const depth = (mesh: typeof surfaces) =>
        frontFace(
          stripMesh(transformByFrame(mesh, local), seat.group),
          undefined,
          cells[index].x + x,
          cells[index].z + z,
          1,
        ).depth;
      const armor = depth(surfaces);
      const gun = depth(seatHardware(seat, [style], level, sizing).weapons[0]);
      const lip = pod.front + podOffset(profile.ramp, cells[index].z + z);
      expect(Number.isFinite(armor)).toBe(true);
      expect(gun).toBeGreaterThan(armor + 1e-5);
      expect(gun).toBeLessThan(lip - 1e-5);
      if (socket === 'hd-front' || level === MountLevel.Board)
        expect(cells[index].maxBoreDepth).toBeGreaterThan(0);
    }
  },
  120000,
);
