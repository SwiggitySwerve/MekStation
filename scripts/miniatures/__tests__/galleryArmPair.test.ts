/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedBracedPpc } from '../gallery/pairedArmFit';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [ref, stock, location, removed, tips] of [
  [
    'anubis-abs-3l',
    'anubis-abs-3t',
    L.RIGHT_ARM,
    [70, 72],
    [
      [9.72, 16.3, 39.61, 1.96],
      [10.27, 10.01, 37.93, 1.69],
    ],
  ],
  [
    'anubis-abs-3l',
    'anubis-abs-3t',
    L.LEFT_ARM,
    [79, 80, 81],
    [
      [-12.89, 4.36, 30.9, 1.68],
      [-13.12, 2.76, 29.61, 1.01],
    ],
  ],
  [
    'anzu-zu-g60',
    'anzu-zu-g60',
    L.RIGHT_ARM,
    [8, 10, 11],
    [
      [15.82, 17.61, 29.25, 1.29],
      [18.41, 10.76, 27.15, 1.49],
    ],
  ],
] as const) {
  itWithModels(
    stock + ' independently seats both weapons on ' + location,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.BIPED));
      const choice = selectGalleryPrint(job, recipes, rosters, directory);
      expect(choice.asset.id).toBe(stock);
      const loadout = rosters
        .get(stock)!
        .loadout.filter((m) => m.location === location);
      for (const level of ['studio', 'board'] as const) {
        const { original, paired } = choice[level];
        const bare = stripGalleryWeapons(original, choice.geometry, loadout);
        expect(bare.warnings).toEqual([]);
        expect(bare.removals).toHaveLength(2);
        // The artist's arm includes a flat top plate on the right (kept),
        // a collar suspended only by two left beams (removed), or a bent
        // support tab under a long PPC (removed with the gun).
        const mesh = stripMesh(original, G.Upper);
        const expected = new StripEdits(mesh);
        expect(
          expected.remove(removed.flatMap((id) => mesh.shells[id].triangles)),
        ).toBe(true);
        expect(surfaceDigest(bare.surfaces)).toEqual(
          surfaceDigest(expected.apply(original)),
        );
        const arm = paired
          .filter((r) => r.location === location)
          .sort((a, b) => b.reach! - a.reach!);
        expect(arm).toHaveLength(2);
        for (const [i, [x, y, z, d]] of tips.entries()) {
          const axis = arm[i].axis;
          expect(axis).toBeDefined();
          expect(axis!.frame.origin[0]).toBeCloseTo(x, 1);
          const shifted =
            level === 'board' && stock === 'anzu-zu-g60' && i === 0;
          expect(axis!.frame.origin[1]).toBeCloseTo(shifted ? 17.45 : y, 1);
          expect(axis!.frame.origin[2]).toBeCloseTo(z, 1);
          expect(axis!.width).toBeCloseTo(d, 1);
          expect(axis!.height).toBeCloseTo(d, 1);
          if (stock === 'anubis-abs-3t') {
            expect(axis!.frame.forward[0]).toBeLessThan(-0.07);
            expect(axis!.frame.forward[2]).toBeLessThan(-0.05);
          } else {
            expect(axis!.frame.forward[1]).toBeCloseTo(1, 3);
          }
        }
        if (location === L.RIGHT_ARM) {
          const wrong = loadout.map((m) => ({
            ...m,
            name: 'Medium Laser',
            equipmentId: 'medium-laser',
          }));
          const other = stripGalleryWeapons(original, choice.geometry, wrong);
          expect(other.removals).toEqual([]);
          expect(surfaceDigest(other.surfaces)).toBe(surfaceDigest(original));
        }
      }
    },
    60000,
  );
}

function corroborate(change = '') {
  const ppc = (x: number, y: number, reach: number) => ({
    width: 1.3,
    height: 1.3,
    reach,
    frame: {
      origin: [x, y, 29] as const,
      forward: [0, 1, 0] as const,
      up: [0, 0, 1] as const,
      scale: 1,
    },
  });
  const common = {
    location: L.RIGHT_ARM,
    kind: 'shell' as const,
    rear: false,
    width: 1.3,
    height: 1.3,
    removedTriangles: 12,
    capTriangles: 0,
  };
  const studio: IRemoval = {
    ...common,
    center: [15, 10, 29],
    bracedPpc: true,
    axis: change === 'lost-bore' ? undefined : ppc(15, 17.5, 7.5),
  };
  const board: IRemoval = {
    ...common,
    center: [15, 9.83, 29],
    bracedPpc: change === 'missing-tab' ? undefined : true,
    supportAxis: ppc(
      15,
      change === 'shifted-tip' ? 17.38 : 17.33,
      change === 'shifted-root' ? 7.55 : 7.5,
    ),
  };
  const source: IRemoval = {
    ...common,
    center: [18, 10.5, 29],
    axis: ppc(18, 10.65, 0.15),
  };
  const second: IRemoval = {
    ...source,
    center: [18, change === 'moved-lens' ? 10.55 : 10.5, 29],
  };
  const pairs = new Map([
    [board, studio],
    [second, source],
  ]);
  const weapons = (['ppc.light.s1', 'laser.er.s2'] as const).map((style) => ({
    style,
    location: L.RIGHT_ARM,
    isRearMounted: false,
  }));
  return pairedBracedPpc(board, studio, pairs, weapons);
}

it('moves the horizontal cap with the backing of the braced gun', () => {
  expect(corroborate()?.board.axis?.frame.origin).toEqual([15, 17.33, 29]);
});
it.each([
  'lost-bore',
  'missing-tab',
  'shifted-tip',
  'shifted-root',
  'moved-lens',
])('rejects unmatched braced gun evidence (%s)', (change) => {
  expect(corroborate(change)).toBeUndefined();
});

for (const [ref, stock, variants, expected] of [
  [
    'anubis-abs-3l',
    'anubis-abs-3t',
    7,
    [
      ['Right Arm:er-large-laser', 9.1, -4.92, -3.59, 0.34],
      ['Right Arm:er-medium-laser', 2.89, -4.92, -3.59, 0.34],
      ['Left Arm:er-medium-laser', 5.49, -4.48, -3.65, -10.88],
      ['Left Arm:er-small-laser', 4.01, -5.67, -3.87, -10.96],
    ],
  ],
  [
    'anzu-zu-g60',
    'anzu-zu-g60',
    2,
    [
      ['Right Arm:light-ppc', 7.53, 0.04, 0.04, 0],
      ['Right Arm:er-medium-laser', 0.17, 0, 0, 0],
    ],
  ],
] as const) {
  itWithModels(
    'preserves stock weapon order, exposure and damage on ' + stock,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([ref]);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe(stock);
      expect(record.approved).toBe(false);
      expect(record.variants).toHaveLength(variants);
      await expectListedGaps(record);
      for (const level of ['studio', 'board'] as const) {
        const fitted = record.levels[level];
        expect(fitted.sectionIssues).toEqual([]);
        expect(fitted.registrationIssues).toEqual([]);
        expect(fitted.customIssues).toEqual([]);
        expect(fitted.probeIssues).toEqual([]);
        expect(fitted.damage.lost).toContain('probe-Left Arm-front');
        expect(fitted.damage.surviving).toContain('probe-Right Arm-front');
        const placements = record.alignment.filter((p) => p.level === level);
        for (const [id, depth, yaw, pitch, roll] of expected) {
          const match = placements.find((p) =>
            p.instanceId?.includes(':' + id + ':'),
          );
          expect(match?.source).toBe('Measured barrel');
          expect(match?.depth).toBeCloseTo(depth, 1);
          expect(match?.yaw).toBeCloseTo(yaw, 1);
          expect(match?.pitch).toBeCloseTo(pitch, 1);
          expect(match?.roll).toBeCloseTo(roll, 1);
          expect(match?.issue).toBeUndefined();
        }
      }
    },
    120000,
  );
}
