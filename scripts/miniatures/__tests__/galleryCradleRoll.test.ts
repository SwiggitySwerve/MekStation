/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { cradleFrame } from '../gallery/cradleRoll';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'rolls the Shadow Cat Prime Gauss with the lower right socket while keeping the source discrepancy visible',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['shadow-cat-prime']);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.variants).toHaveLength(13);
    await expectListedGaps(record);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 0,
      requested: 3,
      removals: false,
      geometry: false,
      sections: true,
      custom: true,
    });
    expect(record.review).toContain('strip-paired:0/3');
    for (const [level, data] of Object.entries(record.levels)) {
      const { armOptic, stockPlacements, table } = data;
      expect(record.review).toContain(
        level + ':source-arm-count:Right Arm:2/1',
      );
      const [upper, lower] = armOptic!.studioTips;
      const seat = table.hardpoints.find((s) => s.location === L.RIGHT_ARM)!;
      expect(seat.section).toBe(S.RIGHT_UPPER_ARM);
      const gauss = stockPlacements.find((p) => p.hardpointId === seat.id)!;
      expect(gauss.style).toBe('gauss.s2');
      expect(
        stockPlacements
          .filter((p) => p.style === 'laser.er.s2')
          .map((p) => p.section)
          .sort(),
      ).toEqual([S.LEFT_HAND, S.RIGHT_TORSO]);
      const { rest } = seat.anchor;
      const row = new Vector3(...upper)
        .sub(new Vector3(...lower))
        .projectOnPlane(new Vector3(...rest.forward))
        .normalize();
      expect(new Vector3(...rest.up).dot(row)).toBeCloseTo(1, 6);
      expect(rest.up[0]).toBeCloseTo(-0.3833, 3);
      expect(rest.forward[0]).toBeCloseTo(-0.00807, 4);
      expect(rest.forward[2]).toBeCloseTo(-0.00158, 4);
      expect(seat.barrelFit?.estimated).toBe(true);
      expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(3.992, 3);
      expect(seatContact(seat)[1]).toBeCloseTo(5.066, 3);
      const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
      expect(
        new Vector3(...tip).distanceTo(new Vector3(...lower)),
      ).toBeLessThan(1e-5);
      const fit = record.alignment.find(
        (a) => a.level === level && a.instanceId === gauss.instanceId,
      )!;
      expect(fit.roll).toBeCloseTo(22.54, 1);
      expect(fit.issue).toContain('Original axis unmeasured');
      expect([
        ...data.registrationIssues,
        ...data.customIssues,
        ...data.probeIssues,
        ...data.sectionIssues,
      ]).toEqual([]);
    }
  },
  90000,
);

it('requires both faceplates to corroborate the cant, with a distinct narrow bridge', () => {
  const pitch = 5;
  const frame = {
    origin: [0, 10, 0] as const,
    forward: [0, 1, 0] as const,
    up: [0, 0, 1] as const,
    scale: 1,
  };
  const lower = { frame, width: 2, height: 2, reach: 2 };
  const upper = { ...lower, frame: { ...frame, origin: [-3, 10, 4] as const } };
  const bearing = (x: number, y: number, z: number) => {
    const v = (-3 * x + 4 * z) / 5;
    const u = (4 * x + 3 * z) / 5;
    return (
      Math.abs(y - 8) < 1e-6 &&
      (Math.hypot(u, v) < 2.7 || Math.hypot(u, v - 5) < 2.7 || Math.abs(u) < 1)
    );
  };
  const cradle = {
    top: upper,
    bottom: lower,
    cradle: { center: [0, 8, 0] as const },
    pitch,
    backed: bearing,
  };
  const expected = cradleFrame(cradle)!;
  expect(expected.up[0]).toBeCloseTo(-0.6, 6);
  expect(expected.up[2]).toBeCloseTo(0.8, 6);
  expect(cradleFrame({ ...cradle, backed: () => true })).toBeUndefined();
  expect(
    cradleFrame({
      ...cradle,
      backed: (x, y, z) => x > -4.8 && bearing(x, y, z),
    }),
  ).toBeUndefined();
  expect(
    cradleFrame({
      ...cradle,
      backed: (x, y, z) => z >= -1.3 && bearing(x, y, z),
    }),
  ).toBeUndefined();
});
