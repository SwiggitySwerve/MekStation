/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { collarMatches } from '../gallery/registration';
import { verifyGalleryResult } from '../gallery/results';
import { seatContact } from '../gallery/seats';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'keeps the Tolva torso weapons on the hull when the raised rear legs are lost',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['tolva-unknown']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('tolva-standard');
    for (const level of [record.levels.studio, record.levels.board]) {
      expect(level.sectionIssues).toEqual([]);
      for (const id of ['lt-front', 'lt-rear', 'rt-front', 'rt-rear']) {
        const seat = level.table.hardpoints.find((s) => s.id === id)!;
        const [x, , z] = seatContact(seat);
        expect(Math.abs(x)).toBeGreaterThan(5);
        expect(Math.abs(x)).toBeLessThan(10);
        expect(z).toBeGreaterThan(17);
      }
    }
    expect(record.checks.custom).toBe(true);
    expect(record.details.filter((d) => d.issue)).toEqual([]);
  },
  120000,
);

itWithModels(
  'keeps the Titan II machine guns below the six-well rack and gives each controller its own seat',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['titan-ii-ti-2p']);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.modelId).toBe('titan-ii-ti-2pa');
    verifyGalleryResult(job, result, false);
    for (const level of ['board', 'studio'] as const) {
      const fit = record.levels[level];
      const first = fit.removals.find((r) => r.sleeveWells === 4)!;
      const bad = {
        ...first,
        axis: { ...first.axis!, reach: first.axis!.reach + 0.2 },
      };
      const changed = {
        ...fit,
        removals: fit.removals.map((r) => (r === first ? bad : r)),
      };
      const levels = { ...record.levels, [level]: changed };
      expect(() =>
        verifyGalleryResult(
          job,
          { ...result, record: { ...record, levels } },
          false,
        ),
      ).toThrow('Wrong gallery piece');
    }
    expect(record.checks).toMatchObject({
      sections: true,
      custom: true,
      registration: true,
      removals: false,
    });
    await expectListedGaps(record);
    for (const level of [record.levels.studio, record.levels.board]) {
      const { table, removals, stockPlacements } = level;
      const guns =
        level.stockPieces?.filter((p) => p.style === 'machine-gun.s1') ?? [];
      expect(guns).toHaveLength(8);
      for (const gun of guns) {
        expect(gun.openings).toBe(4);
        expect(gun.casingCuts).toHaveLength(2);
      }
      const rack = table.hardpoints.find((s) => s.id === 'lt-front')!;
      expect(rack.podFace?.profile?.wells).toHaveLength(6);
      expect(rack.anchor.rest.forward[2]).toBeCloseTo(0.1128, 3);
      const matched = collarMatches(
        removals,
        table.hardpoints,
        stockPlacements,
      );
      for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const mounts = stockPlacements.filter((p) =>
          p.instanceId.includes(':' + location + ':'),
        );
        expect(new Set(mounts.map((p) => p.hardpointId)).size).toBe(2);
        for (const mount of mounts) {
          const seat = table.hardpoints.find(
            (s) => s.id === mount.hardpointId,
          )!;
          // The board stores its own raw shaft separately. The finished
          // seat uses the corroborated studio tip and measured armor.
          expect(seat.location).toBe(location);
          expect(seat.section).toBe(
            location === L.LEFT_ARM ? 'left-forearm' : 'right-forearm',
          );
          expect(seat.barrelFit).toBeDefined();
          expect(seat.barrelFit?.estimated).toBeFalsy();
          expect(Math.abs(seatContact(seat)[0])).toBeCloseTo(
            mount.style === 'ppc.plasma.s2' ? 19 : 14,
            0,
          );
        }
      }
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const mounts = stockPlacements.filter((p) =>
          p.instanceId.includes(':' + location + ':'),
        );
        expect(new Set(mounts.map((p) => p.hardpointId)).size).toBe(
          location === L.LEFT_TORSO ? 6 : 5,
        );
        for (const mount of mounts) {
          const seat = table.hardpoints.find(
            (s) => s.id === mount.hardpointId,
          )!;
          if (mount.style === 'machine-gun.s1') {
            expect(matched.get(seat)).toMatchObject({
              kind: 'shell',
              sleeveWells: 4,
              location,
            });
            expect(seat.barrelFit?.estimated).toBeFalsy();
            expect(
              rack.anchor.rest.origin[2] - seat.anchor.rest.origin[2],
            ).toBeGreaterThan(7);
          } else if (mount.style === 'machine-gun.array.s2') {
            expect(matched.has(seat)).toBe(false);
            expect(seat.barrelFit).toBeUndefined();
          } else expect(seat).toBe(rack);
        }
      }
    }
    expect(record.details.filter((d) => d.issue)).toEqual([]);
  },
  120000,
);
