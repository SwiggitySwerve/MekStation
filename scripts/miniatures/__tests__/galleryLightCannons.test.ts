/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  frameErrors,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedCannonArms, pairedLightCannons } from '../gallery/lightCannons';
import { prepareBody } from '../gallery/prepare';
import { pairedRemovals } from '../gallery/registration';
import { crosses, meshTree } from '../mounts/checks';
import { galleryPrintFixture } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 95;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'tenshi-tn-10-o';
const print = galleryPrintFixture(id);
let measured: ReturnType<typeof prepareBody> | undefined;
function measurement() {
  if (!measured) {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    measured = prepareBody(job, recipes, directory, false);
  }
  return measured;
}

itWithModels(
  'seats the opposite Gauss rifle inside the short flared sleeve at both detail levels',
  async () => {
    const { studio, board } = await print();
    const { record, row } = await measurement();
    await expectListedGaps(record);
    expect(row.variants).toBe(4);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    expect(record.checks).toMatchObject({
      registration: true,
      sections: true,
      custom: true,
    });
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const detail = level === MountLevel.Board ? board : studio;
      const { table, stockPlacements } = record.levels[level];
      const seat = table.hardpoints.find((s) => s.id === 'la-front')!;
      const placement = stockPlacements.find((p) => p.hardpointId === seat.id)!;
      expect(placement.style).toBe('gauss.s2');
      expect(seat.barrelFit).toBeDefined();
      const { forward, scale } = seat.anchor.rest;
      expect(forward[2]).toBeCloseTo(-0.047, 3);
      const fit = seat.barrelFit!;
      const tip = applyFrame(seat.anchor.rest, [0, fit.front, 0]);
      const reduced = level === MountLevel.Board;
      expect(tip[0]).toBeCloseTo(reduced ? -19.523 : -19.371, 2);
      expect(tip[1]).toBeCloseTo(reduced ? 16.698 : 16.568, 2);
      expect(tip[2]).toBeCloseTo(reduced ? 29.467 : 29.238, 2);
      expect(fit.width * scale).toBeCloseTo(reduced ? 2.04 : 2.024, 2);
      expect(fit.height * scale).toBeCloseTo(reduced ? 1.489 : 1.477, 2);
      const {
        weapons: [gun],
      } = seatHardware(seat, [placement.style], level, SIZING);
      expect(crosses(meshTree(gun), meshTree(detail.strip.surfaces))).toBe(
        true,
      );
      const inv = invertFrame({ ...seat.anchor.rest, origin: tip, scale: 1 });
      let end = -Infinity;
      for (const { positions } of gun)
        for (let i = 0; i < positions.length; i += 3)
          end = Math.max(
            end,
            applyFrame(inv, [
              positions[i],
              positions[i + 1],
              positions[i + 2],
            ])[1],
          );
      expect(end).toBeCloseTo(0, 4);
      const report = record.alignment.find(
        (r) => r.level === level && r.instanceId === placement.instanceId,
      )!;
      expect(report.depth).toBeCloseTo(reduced ? 2.208 : 2.332, 2);
      expect(report.issue).toBeUndefined();
    }
  },
  120000,
);

itWithModels(
  'withholds the Gauss axis if the reduced lip loses a tip while retaining the five opposite PPC fits',
  async () => {
    const { studio, board, geometry, stock, stockId } = await print();
    const { status } = stock.find((row) => row.id === stockId)!;
    const pairs = pairedRemovals(studio.strip.removals, board.strip.removals);
    const fit = (source = board.original) =>
      pairedCannonArms(studio.original, source, pairs, geometry, status);
    const gun = [...pairs.keys()].find((r) => r.location === L.LEFT_ARM)!;
    expect(fit()?.get(gun)?.board.axis).toBeDefined();
    // Remove one of two lip witnesses without changing the shell bounds.
    const dented = board.original.map((surface) => {
      const positions = surface.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (
          Math.hypot(
            positions[i] + 19.5448,
            positions[i + 1] - 16.692,
            positions[i + 2] - 29.0141,
          ) < 0.0002
        )
          positions[i + 1] -= 0.1;
      return { ...surface, positions };
    });
    const partial = fit(dented);
    expect(partial?.size).toBe(5);
    expect(partial?.has(gun)).toBe(false);
  },
  60000,
);

itWithModels(
  'registers the five Tenshi light PPC bores on the original studio and reduced arm castings',
  async () => {
    const { studio, board } = await print();
    const source = board.strip.removals.filter(
      (r) => r.location === L.RIGHT_ARM,
    );
    expect(source).toHaveLength(5);
    expect(source.filter((r) => r.axis)).toHaveLength(1);
    const high = studio.paired.filter((r) => r.location === L.RIGHT_ARM);
    const low = board.paired.filter((r) => r.location === L.RIGHT_ARM);
    expect(high).toHaveLength(5);
    expect(low).toHaveLength(5);
    expect(
      low
        .map((r) => r.stockSocketOrder)
        .filter(Boolean)
        .sort(),
    ).toEqual([1, 2]);
    for (const [i, r] of low.entries()) {
      expect(r.stockSocketOrder).toEqual(high[i].stockSocketOrder);
      const a = high[i].axis!,
        b = r.axis!;
      expect(b).toBeDefined();
      expect(frameErrors(b.frame)).toEqual([]);
      expect(b.frame.forward).toEqual(a.frame.forward);
      expect(b.frame.up).toEqual(a.frame.up);
      expect(b.frame.forward[2]).toBeCloseTo(-0.052, 2);
      expect(b.width / a.width).toBeCloseTo(1.00785, 4);
      expect(b.reach).toBeGreaterThan(1);
      expect(b.reach).toBeLessThan(a.reach);
      expect(r.center).toEqual(applyFrame(b.frame, [0, -b.reach, 0]));
    }
  },
  60000,
);

itWithModels(
  'requires all five partners and a consistent cap plane on the reduced mesh',
  async () => {
    const { studio, board, geometry, stock, stockId } = await print();
    const { status } = stock.find((row) => row.id === stockId)!;
    const pairs = pairedRemovals(studio.strip.removals, board.strip.removals);
    const fit = (source = board.original, links = pairs, roster = status) =>
      pairedLightCannons(studio.original, source, links, geometry, roster);
    expect(fit()?.size).toBe(5);
    const missing = new Map(pairs);
    missing.delete([...pairs.keys()].find((r) => r.location === L.RIGHT_ARM)!);
    expect(fit(board.original, missing)).toBeUndefined();
    const weapons = status.weapons.map((w) =>
      w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
    );
    expect(fit(board.original, pairs, { ...status, weapons })).toBeUndefined();
    const tilted = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3) {
        if (
          Math.hypot(
            positions[i] - 18.61286,
            positions[i + 1] - 15.52786,
            positions[i + 2] - 31.14474,
          ) < 0.0001
        )
          positions[i + 1] -= 0.01;
      }
      return { ...s, positions };
    });
    expect(fit(tilted)).toBeUndefined();
  },
  60000,
);

itWithModels(
  'separates each light PPC and reserves opposite corners for a Streak launcher and an EMP cannon',
  async () => {
    const { record, row } = await measurement();
    await expectListedGaps(record);
    expect(row.variants).toBe(4);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    expect(record.checks).toMatchObject({
      registration: true,
      sections: true,
      custom: true,
    });
    expect(record.approved).toBe(false);
    for (const level of ['studio', 'board'] as const) {
      const selected = record.levels[level];
      const shots = selected.stockPlacements.filter(
        (p) => p.style === 'ppc.light.s1',
      );
      expect(new Set(shots.map((p) => p.hardpointId)).size).toBe(5);
      const fitted = record.alignment.filter(
        (r) => r.level === level && r.instanceId?.includes('light-ppc'),
      );
      expect(fitted).toHaveLength(5);
      for (const r of fitted) {
        expect(r.source).toBe('Measured barrel');
        expect(r.width).toBeCloseTo(
          gunExtents('ppc.light.s1', level as MountLevel, SIZING).width,
          4,
        );
        expect(r.issue).toBeUndefined();
      }
      const seats = selected.table.hardpoints.filter(
        (s) => s.location === L.RIGHT_ARM && s.facing === 'front',
      );
      expect(seats).toHaveLength(5);
      const [left, right] = seats.map((s) =>
        applyFrame(s.anchor.rest, [0, s.barrelFit!.front, 0]),
      );
      expect(Math.abs(left[0] - right[0])).toBeGreaterThan(2);
      expect(Math.abs(left[2] - right[2])).toBeGreaterThan(2);
      expect(seats.every((s) => s.section === S.RIGHT_UPPER_ARM)).toBe(true);
      expect(selected.registrationIssues).toEqual([]);
      expect(selected.customIssues).toEqual([]);
    }
  },
  90000,
);
