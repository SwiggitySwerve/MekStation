/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Box3, Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { prepareBody } from '../gallery/prepare';
import { touches } from '../gallery/repairFragments';
import { clearRoofRow } from '../gallery/roofRackClearance';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const style = weaponModuleStyle({ name: 'LRM 10', equipmentId: 'lrm-10' })!;
const id = 'bruin-unknown';
const print = galleryPrintFixture(id);
const center = L.CENTER_TORSO;
const region = BodyRegion.Torso;

itWithModels(
  'requires a matching visor across both prints and leaves unrelated or crowded rows alone',
  async () => {
    const { studio, board, stock, stockId } = await print();
    const { status } = stock.find((s) => s.id === stockId)!;
    const s = studio.strip.removals.find((r) => r.location === center)!;
    const b = board.strip.removals.find((r) => r.location === center)!;
    const { surfaces: high } = studio.strip,
      { surfaces: low } = board.strip;
    const fit = (root = s, other = low, weapons = status.weapons) =>
      clearRoofRow(root, b, high, other, weapons);
    expect(fit()?.studio.face).toBeDefined();
    expect(fit({ ...s, location: L.RIGHT_TORSO })).toBeUndefined();
    expect(fit({ ...s, rear: true })).toBeUndefined();
    expect(fit(s, low, [])).toBeUndefined();
    expect(
      fit(
        s,
        low.filter((surface) => surface.material !== M.Armor),
      ),
    ).toBeUndefined();
    const face = s.face!;
    expect(
      fit({ ...s, face: { ...face, boreSlope: [0.12, 0] } }),
    ).toBeUndefined();
    const crowded = face.wells!.map((w) =>
      w.z > 0 ? { ...w, z: w.z - 0.15 } : w,
    );
    expect(fit({ ...s, face: { ...face, wells: crowded } })).toBeUndefined();
  },
  30_000,
);

itWithModels(
  'keeps the original Bruin roof lip while clearing the visor under the bottom row on both meshes',
  async () => {
    const model = await print();
    const raw = model.studio.strip.removals.find(
      (r) => r.location === center,
    )!.face!;
    const measured = profileCells(raw, style, region);
    expect(measured).toHaveLength(10);
    const { job, directory, recipes } = exactGalleryPrint(id, model.asset.id);
    const { record } = await prepareBody(job, recipes, directory, false);
    for (const level of ['studio', 'board'] as const) {
      const view = model[level];
      const data = record.levels[level];
      const local = transformByFrame(
        view.strip.surfaces,
        invertFrame(raw.frame),
      );
      const occupied = (x: number, z: number, r: number) => {
        const box = new Box3(
          new Vector3(x - r, 0, z - r),
          new Vector3(x + r, 100, z + r),
        );
        return local.some((s) => touches(box, s));
      };
      // At least the central three tubes run into the sloping armored visor.
      expect(
        measured.filter((w) => occupied(w.x, w.z, w.radius)).length,
      ).toBeGreaterThanOrEqual(3);
      expect(data.removals.find((r) => r.location === center)!.face).toEqual(
        view.strip.removals.find((r) => r.location === center)!.face,
      );
      const seat = data.table.hardpoints.find((s) => s.id === 'ct-front')!;
      const pod = seat.podFace!,
        frame = seat.anchor.rest;
      expect(frame.forward).toEqual(raw.frame.forward);
      const cells = profileCells(pod.profile!, style, region);
      expect(cells).toHaveLength(10);
      const lifts: number[] = [];
      for (const [i, before] of measured.entries()) {
        const p = cells[i];
        const [x, y, z] = applyFrame(
          invertFrame(raw.frame),
          applyFrame(frame, [p.x, pod.front, p.z]),
        );
        expect(p.radius * frame.scale).toBeCloseTo(before.radius, 6);
        expect(x).toBeCloseTo(before.x, 6);
        expect(y).toBeCloseTo(0, 6);
        expect(occupied(x, z, p.radius * frame.scale)).toBe(false);
        if (before.z < 0) lifts.push(z - before.z);
        else expect(z).toBeCloseTo(before.z, 6);
      }
      expect(lifts).toHaveLength(5);
      expect(lifts[0]).toBeGreaterThan(0.2);
      expect(lifts[0]).toBeLessThan(0.29);
      for (const lift of lifts) expect(lift).toBeCloseTo(lifts[0], 6);
      const alignment = record.alignment.find(
        (a) => a.level === level && a.seat === seat.id,
      )!;
      expect(alignment.issue).toContain(
        'Lower launcher row raised ' + lifts[0].toFixed(3),
      );
      expect(data.registrationIssues).toEqual([]);
    }
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      registration: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
    await expectListedGaps(record);
    expect(record.checks.geometry).toBe(listedVariants(record).length === 0);
    expect(record.approved).toBe(false);
  },
  60_000,
);
