/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  customMountSeats,
  seatHardware,
} from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { detailComparison } from '../gallery/registration';
import { stripMesh } from '../gallery/stripMesh';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels.each([
  [
    'werewolf-wer-lf-004',
    'werewolf-wer-lf-005',
    L.RIGHT_ARM,
    'streak.srm.s1.r6',
  ],
  ['nyx-nx-80', 'nyx-nx-90', L.CENTER_TORSO, 'missile.srm.s1.r6'],
] as const)(
  'keeps the paired %s launcher sleeves out of the armor behind the rim',
  async (id, model, location, stock) => {
    const { job } = exactGalleryPrint(id, model);
    // The mech's tonnage sets every gun's size.
    const sizing = { tonnage: job.body.tonnage };
    const print = await galleryPrintFixture(id, undefined, model)();
    const input = {
      body: job.body,
      asset: print.asset,
      geometry: print.geometry,
      stockId: print.stockId,
      loadouts: print.stock.map(({ roster }) => roster.loadout),
      heldInstances: print.stock.map(({ roster }) => roster.heldTool),
      secondInstances: print.stock.map(({ roster }) => roster.secondTool),
      views: false,
    };
    const high = await measureLevel(input, MountLevel.Studio, print.studio);
    const low = await measureLevel(
      input,
      MountLevel.Board,
      print.board,
      high.record.table.hardpoints,
    );
    expect(
      detailComparison(
        high.record.table.hardpoints,
        low.record.table.hardpoints,
      ).filter((row) => row.issue),
    ).toEqual([]);
    const original = print.studio.strip.removals.find(
      (r) => r.location === location && r.face,
    )!.face!;
    const collisions: string[] = [];
    for (const [level, source, fit] of [
      [MountLevel.Studio, print.studio, high],
      [MountLevel.Board, print.board, low],
    ] as const) {
      expect(fit.record).toMatchObject({
        issues: [],
        probeIssues: [],
        sectionIssues: [],
        customIssues: [],
        registrationIssues: [],
      });
      const root = source.paired.find(
        (r) => r.location === location && r.face,
      )!;
      expect(root.center).toEqual(
        source.strip.removals.find((r) => r.location === location && r.face)!
          .center,
      );
      expect(root.face!.frame).toEqual(original.frame);
      expect(root.face!.wells).toEqual(original.wells);
      const seat = customMountSeats(fit.record.table).find(
        (s) => s.location === location && s.podFace,
      )!;
      const profile = seat.podFace!.profile!;
      const frame = seat.anchor.rest;
      const body = meshTree(fit.surfaces);
      // Triangles of one sleeve, taken from the printed rating of this level.
      let perTube = 0;
      // Every original bore stays in place, including roll and forward depth.
      const local = invertFrame(original.frame);
      expect(profile.wells).toHaveLength(6);
      for (const [i, well] of profile.wells!.entries()) {
        const center = applyFrame(
          local,
          applyFrame(frame, [well.x, seat.podFace!.front, well.z]),
        );
        const ref = original.wells![i];
        expect(
          Math.hypot(center[0] - ref.x, center[1], center[2] - ref.z),
        ).toBeLessThan(1e-5);
      }
      for (const [style, count] of [
        [stock, 6],
        ['missile.lrm.s3.r20', 20],
        ['missile.lrm.s2.r10', 10],
        [undefined, 0],
      ] as const) {
        const { weapons, supports } = seatHardware(
          seat,
          style ? [style] : [],
          level,
          sizing,
        );
        const parts = [...supports, ...weapons.flat()];
        const sleeves = parts.filter((s) => s.material === M.Weapon);
        const { shells } = stripMesh(sleeves, G.Upper);
        const triangles = shells.reduce((n, s) => n + s.triangles.length, 0);
        if (style === stock) {
          perTube = triangles / count;
          expect(Number.isInteger(perTube) && perTube > 0).toBe(true);
        }
        // Every tube is there. Sleeves which touch share a shell.
        expect(triangles).toBe(count * perTube);
        expect(shells.length).toBeLessThanOrEqual(count);
        expect(shells.length > 0).toBe(count > 0);
        const backing = meshTree(parts.filter((s) => s.material !== M.Weapon));
        expect(crosses(body, backing)).toBe(true);
        if (!count) continue;
        const steel = meshTree(sleeves);
        expect(crosses(steel, backing)).toBe(true);
        if (crosses(body, steel)) collisions.push(level + '/' + style);
      }
    }
    expect(collisions).toEqual([]);
  },
  120000,
);
