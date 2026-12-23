/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedFlankBattery } from '../gallery/flankBattery';
import { prepareBody } from '../gallery/prepare';
import { pairedRemovals } from '../gallery/registration';
import { distance, seatContact } from '../gallery/seats';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 90;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'juggernaut-jg-r9t1';
const read = galleryPrintFixture(id);

itWithModels(
  'replaces the Juggernaut’s eight pitched sleeves per flank and removes the entire bank with that torso',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(id);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('juggernaut-build-1');
    expect(record.approved).toBe(false);
    await expectListedGaps(record);
    expect(record.variants).toHaveLength(4);
    expect(row.clear).toBe(4 - listedVariants(record).length);
    expect(record.checks).toMatchObject({
      registration: true,
      sections: true,
      custom: false,
      paired: 19,
      requested: 26,
      removals: false,
      geometry: false,
    });
    expect(record.review).toContain('strip-paired:19/26');
    const print = await read();
    const { roster } = print.stock.find((s) => s.id === id)!;
    const raw = print.studio.strip.removals;
    for (const level of ['studio', 'board'] as const) {
      const { table, warnings, stockPlacements, registrationIssues } =
        record.levels[level];
      expect(registrationIssues).toEqual([]);
      // On the board mesh armor stands before one table-size arm probe.
      const blocked = level === 'board' ? ['blocked:la-front-3[0]'] : [];
      expect(record.levels[level].customIssues).toEqual(blocked);
      expect(record.levels[level].probeIssues).toEqual(blocked);
      const bodySurfaces = print[level].strip.surfaces;
      expect(surfaceDigest(bodySurfaces)).toBe(
        record.levels[level].surfaceHash,
      );
      for (const [location, section] of [
        [L.LEFT_TORSO, S.LEFT_TORSO],
        [L.RIGHT_TORSO, S.RIGHT_TORSO],
      ] as const) {
        expect(warnings).toContain(
          'strip-unresolved:' + location + ':front:8/10',
        );
        const seats = table.hardpoints.filter(
          (s) => s.location === location && s.facing === HardpointFacing.FRONT,
        );
        expect(seats).toHaveLength(10);
        const guns = seats.filter((s) => s.barrelFit?.estimated);
        expect(guns).toHaveLength(8);
        const matched = new Set();
        for (const s of seats) {
          expect(s.section).toBe(section);
          expect(
            stockPlacements.filter((p) => p.hardpointId === s.id),
          ).toHaveLength(1);
          const entry = record.alignment.find(
            (a) => a.level === level && a.seat === s.id,
          )!;
          expect(entry.issue).toContain('Original axis unmeasured');
          if (!s.barrelFit) {
            expect(entry.issue).toContain('No matching socket');
            expect(seatContact(s)[2]).toBeGreaterThan(43);
            expect(entry.pitch).toBe(0);
            expect(s.launcherGrade).toBeCloseTo(0.5006, 3);
            const rack = seatHardware(
              s,
              ['missile.lrm.s2.r10'],
              level === 'studio' ? MountLevel.Studio : MountLevel.Board,
              SIZING,
            );
            const frame = rack.slotFrames![0];
            expect(
              (Math.atan2(frame.forward[2], frame.forward[1]) * 180) / Math.PI,
            ).toBeCloseTo(26.593, 2);
            expect(
              distance(
                seatContact(s),
                seatContact({ ...s, anchor: { ...s.anchor, rest: frame } }),
              ),
            ).toBeLessThan(1e-6);
            expect(s.launcherGrade).toEqual(
              record.levels.studio.table.hardpoints.find((p) => p.id === s.id)
                ?.launcherGrade,
            );
            continue;
          }
          expect(s.launcherGrade).toBeUndefined();
          const tip = applyFrame(s.anchor.rest, [0, s.barrelFit.front, 0]);
          const source = raw.filter(
            (r) =>
              r.location === location &&
              r.axis &&
              distance(r.axis.frame.origin, tip) < 1e-5,
          );
          expect(source).toHaveLength(1);
          matched.add(source[0]);
          const axis = source[0].axis!;
          expect(s.anchor.rest.forward).toEqual(axis.frame.forward);
          expect(s.anchor.rest.up).toEqual(axis.frame.up);
          const { scale } = s.anchor.rest;
          expect(s.barrelFit.width * scale).toBeCloseTo(axis.width, 4);
          expect(s.barrelFit.height * scale).toBeCloseTo(axis.height, 4);
          // The barrel is estimated, so the gun has the whole table size.
          const gun = gunExtents(
            stockPlacements.find((p) => p.hardpointId === s.id)!.style,
            level as MountLevel,
            { tonnage: TONNAGE, chassisId: table.chassisId },
          );
          expect(entry.width).toBeCloseTo(gun.width, 4);
          expect(entry.height).toBeCloseTo(gun.height, 4);
          expect(entry.depth).toBeCloseTo(gun.length - HEEL_INSET * scale, 3);
          const printed = distance(tip, seatContact(s));
          expect((s.barrelFit.front - HEEL_INSET) * scale).toBeCloseTo(
            printed,
            4,
          );
          expect(entry.issue).not.toContain('No matching socket');
          if (tip[2] < 35) {
            expect(entry.pitch).toBeGreaterThan(-26);
            expect(entry.pitch).toBeLessThan(-22);
            expect(printed).toBeGreaterThan(3.6);
          } else {
            expect(entry.pitch).toBeGreaterThan(-7);
            expect(entry.pitch).toBeLessThan(-3);
            expect(printed).toBeLessThan(2.5);
          }
        }
        expect(matched.size).toBe(8);
        expect(guns.filter((s) => seatContact(s)[2] < 35)).toHaveLength(4);
        const omit = sectionSubtree(section, table.configuration);
        const damaged = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: record.modelId,
          bodySurfaces,
          level,
          table,
          loadout: roster.loadout,
          omittedSections: omit,
        });
        expect(damaged.placements).toEqual(
          stockPlacements.filter((p) => !omit.includes(p.section)),
        );
      }
    }
  },
  120000,
);

itWithModels(
  'declines the entire estimate for a displaced shaft, missing waist receipt or conflicting stock facing',
  async () => {
    const print = await read();
    const { status } = print.stock.find((s) => s.id === id)!;
    const { studio, board, geometry } = print;
    const pairs = pairedRemovals(studio.strip.removals, board.strip.removals);
    const check = (map = pairs, row = status) =>
      pairedFlankBattery(board.original, map, geometry, row);
    expect(check()?.size).toBe(16);
    const [low, high] = [...pairs].find(
      ([b]) => b.location === L.LEFT_TORSO && b.waistTriangles,
    )!;
    // Keep the removal bounds and supporting plate. Only the studio bore
    // moves across the shaft, which the board cross sections must reject.
    const axis = high.axis!;
    const [x, y, z] = axis.frame.origin;
    const displaced = new Map(pairs).set(low, {
      ...high,
      axis: {
        ...axis,
        frame: { ...axis.frame, origin: [x + axis.width / 3, y, z] },
      },
    });
    expect(check(displaced)).toBeUndefined();
    const missing = new Map(pairs);
    missing.delete(low);
    missing.set({ ...low, waistTriangles: undefined }, high);
    expect(check(missing)).toBeUndefined();
    expect(
      check(pairs, {
        ...status,
        weapons: status.weapons.map((w) =>
          w.location === L.RIGHT_TORSO ? { ...w, isRearMounted: true } : w,
        ),
      }),
    ).toBeUndefined();
  },
  90000,
);
