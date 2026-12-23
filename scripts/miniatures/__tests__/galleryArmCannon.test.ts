/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { podOffset } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'fits the five Bandersnatch chin tubes and places both autocannons above the paired arm lasers',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['bandersnatch-bndr-01a']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('bandersnatch-bndr-01ar');
    expect(record.approved).toBe(false);
    expect(record.checks.paired).toBe(10);
    expect(record.checks).toMatchObject({
      removals: true,
      sections: true,
      registration: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
    await expectListedGaps(record);
    expect(record.checks.geometry).toBe(listedVariants(record).length === 0);
    for (const level of ['studio', 'board'] as const) {
      const item = record.levels[level];
      expect(item.warnings).toEqual([]);
      expect(item.registrationIssues).toEqual([]);
      expect(item.sectionIssues).toEqual([]);
      expect(item.customIssues).toEqual([]);
      expect(item.probeIssues).toEqual([]);
      const bank = item.removals.find((r) => r.location === L.HEAD)!;
      expect(bank.kind).toBe('trim');
      expect(bank.openings).toBe(5);
      expect(bank.capTriangles).toBeGreaterThan(0);
      const seat = item.table.hardpoints.find((s) => s.id === 'hd-front')!;
      const face = seat.podFace!,
        profile = face.profile!,
        frame = seat.anchor.rest;
      expect(profile.wells).toHaveLength(5);
      expect(profile.ramp?.grade).toBeCloseTo(0.4, 3);
      expect(frame.forward[2]).toBeCloseTo(-0.371391, 4);
      expect(face.width * frame.scale).toBeCloseTo(1.45557, 3);
      const mouths = profile
        .wells!.map((w) =>
          applyFrame(frame, [
            w.x,
            face.front + podOffset(profile.ramp, w.z),
            w.z,
          ]),
        )
        .sort((a, b) => a[2] - b[2]);
      for (const [i, [x, y, z]] of mouths.entries()) {
        expect(Math.abs(x)).toBeLessThan(0.02);
        expect(Math.abs(z - (33.137 + i * 2.00365))).toBeLessThan(0.02);
        expect(
          Math.abs(y - Math.min(12.483, 9.722 + i * 0.80146)),
        ).toBeLessThan(0.1);
      }
      for (const [location, tip] of [
        [L.LEFT_ARM, [-18.235, 29.499, 29.76]],
        [L.RIGHT_ARM, [15.757, 25.043, 27.923]],
      ] as const) {
        const placements = item.stockPlacements.filter((p) =>
          p.instanceId.startsWith('mount:' + location + ':'),
        );
        expect(placements.map((p) => p.style)).toEqual([
          'autocannon.lb-x.s2.r10',
          'laser.s2',
          'laser.s2',
        ]);
        expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(3);
        const sockets = placements.map(
          (p) => item.table.hardpoints.find((s) => s.id === p.hardpointId)!,
        );
        const [cannon, ...lasers] = sockets;
        const frame = cannon.anchor.rest;
        const muzzle = applyFrame(frame, [0, cannon.barrelFit!.front, 0]);
        for (const [i, v] of tip.entries()) expect(muzzle[i]).toBeCloseTo(v, 2);
        expect(muzzle[2]).toBeGreaterThan(
          Math.max(...lasers.map((s) => s.anchor.rest.origin[2])) + 3,
        );
      }
    }
    expect(record.variants).toHaveLength(4);
    expect(record.variants.filter((v) => v.clear)).toHaveLength(
      4 - listedVariants(record).length,
    );
  },
  60000,
);
