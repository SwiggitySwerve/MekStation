/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { fittedBarrelSize } from '@/components/gameplay/miniatureAssets/fitBarrel';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmBatteries } from '../gallery/armBatteries';
import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { checkedGalleryUnit } from '../mounts/hardpoints';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const cases = [
  {
    ref: 'jagermech-jm6-s',
    requested: 6,
    variants: 8,
    primary: 'AC/5',
    secondary: 'AC/2',
    mainReach: 5.5,
    sideReach: 2,
    mainWidth: 4.29,
    sideWidth: 1.93,
  },
  {
    ref: 'rifleman-rfl-1n',
    requested: 4,
    variants: 2,
    primary: 'Large Laser',
    secondary: 'Medium Laser',
    mainReach: 16.7,
    sideReach: 0.81,
    mainWidth: 2.46,
    sideWidth: 1.89,
  },
];

for (const sample of cases) {
  itWithModels(
    sample.ref +
      ' rejects conflicting detail levels, protected metal and competing assignments',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const roster = await readGalleryRoster(
        sample.ref,
        checkedGalleryUnit(sample.ref).configuration,
      );
      const status = rosterStatus(roster, false);
      const { geometry } = selectGalleryPrint(
        job,
        recipes,
        new Map([[sample.ref, roster]]),
        directory,
      );
      const studio = readGalleryLevel(job.asset, 'studio', directory);
      const board = readGalleryLevel(job.asset, 'board', directory);
      const before = [surfaceDigest(studio), surfaceDigest(board)];
      const strip = (surfaces: typeof studio) =>
        stripGalleryWeapons(surfaces, geometry, roster.loadout);
      const high = strip(studio),
        low = strip(board);
      const result = pairedArmBatteries(studio, board, { high, low }, status)!;
      expect(result.high.removals).toHaveLength(4);
      expect(result.low.removals).toHaveLength(4);
      const extra = {
        ...status,
        weapons: [...status.weapons, status.weapons[0]],
      };
      expect(
        pairedArmBatteries(studio, board, { high, low }, extra),
      ).toBeUndefined();
      const shifted = board.map((s) => {
        const positions = s.positions.slice();
        for (let i = 2; i < positions.length; i += 3) positions[i] += 0.36;
        return { ...s, positions };
      });
      const protectedMetal = board.map((s) =>
        s.material === M.Weapon ? { ...s, material: M.Glint } : s,
      );
      for (const altered of [shifted, protectedMetal]) {
        const observed = pairedArmBatteries(
          studio,
          altered,
          { high, low: strip(altered) },
          status,
        );
        expect(observed === undefined).toBe(true);
      }
      expect([surfaceDigest(studio), surfaceDigest(board)]).toEqual(before);
    },
    90000,
  );

  itWithModels(
    sample.ref +
      ' fits each stock gun to its own measured sleeve at both resolutions',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([sample.ref]);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(job.asset.id);
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 4,
        requested: sample.requested,
        geometry: false,
        removals: false,
        custom: true,
        registration: true,
        sections: true,
      });
      expect(record.selection.identified).toBe(false);
      expect(record.review).toContain('strip-unlabeled:' + job.asset.id);
      expect(record.variants).toHaveLength(sample.variants);
      expect(record.variants.every((v) => v.clear)).toBe(true);
      for (const level of ['studio', 'board'] as const) {
        const { removals, warnings, table, stockPlacements } =
          record.levels[level];
        for (const location of [L.LEFT_ARM, L.RIGHT_ARM]) {
          const arm = removals.filter((r) => r.location === location);
          expect(arm).toHaveLength(2);
          expect(arm.every((r) => r.axis && r.capTriangles > 0)).toBe(true);
          expect(warnings.some((w) => w.includes(location))).toBe(false);
          const ids = table.hardpoints
            .filter((s) => s.location === location)
            .map((s) => s.id);
          expect(ids).toHaveLength(2);
          expect(
            ids.every(
              (id) =>
                stockPlacements.filter((p) => p.hardpointId === id).length ===
                1,
            ),
          ).toBe(true);
          const aligned = record.alignment.filter(
            (a) => a.level === level && ids.includes(a.seat),
          );
          const main = aligned.find((a) => a.style === sample.primary)!;
          const side = aligned.find((a) => a.style === sample.secondary)!;
          expect(main.source).toBe('Measured barrel');
          expect(side.source).toBe('Measured barrel');
          expect(side.issue).toBeUndefined();
          expect(Math.abs(main.depth! - sample.mainReach)).toBeLessThan(0.2);
          expect(Math.abs(side.depth! - sample.sideReach)).toBeLessThan(0.2);
          expect(side.width).toBeCloseTo(sample.sideWidth, 1);
          if (sample.primary === 'AC/5') {
            const gun = table.hardpoints.find((s) => s.id === main.seat)!;
            const fit = gun.barrelFit!;
            expect(main.issue).toMatch(
              /^Housing narrowed to 9[89]\.\d% for clearance$/,
            );
            expect(main.width).toBeGreaterThan(sample.mainWidth * 0.98);
            expect(main.width).toBeLessThan(sample.mainWidth);
            expect(fit.width * gun.anchor.rest.scale).toBeCloseTo(
              sample.mainWidth,
              2,
            );
            // Every gun of a stock variant that fills both arm bores. The
            // lone Gauss Rifle of the JM6-DG keeps its size.
            expect(fit.housingStyles).toEqual([
              'autocannon.lb-x.s1.r2',
              'autocannon.light.s1.r2',
              'autocannon.s1.r2',
              'autocannon.s1.r5',
              'autocannon.ultra.s1.r5',
              'laser.s3',
            ]);
            expect(fittedBarrelSize(fit, 'gauss.s2').width).toBe(fit.width);
            const yaw = location === L.LEFT_ARM ? -2.5 : 1.5;
            expect(main.yaw).toBeCloseTo(yaw, 1);
            expect(side.yaw).toBeCloseTo(yaw, 1);
            expect(warnings).toContain('strip-unresolved:Left Torso:front:0/1');
            expect(warnings).toContain(
              'strip-unresolved:Right Torso:front:0/1',
            );
          } else {
            expect(main.issue).toBeUndefined();
            expect(main.width).toBeCloseTo(sample.mainWidth, 1);
          }
        }
      }
    },
    90000,
  );
}
