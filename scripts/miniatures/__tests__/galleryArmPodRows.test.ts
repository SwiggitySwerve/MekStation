/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import {
  type IPodProfile,
  type IPodWell,
  podBounds,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import { prepareBody } from '../gallery/prepare';
import { exactGalleryPrint } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const outline = [
  [-1.85, -3.65],
  [1.85, -3.65],
  [1.85, -0.5],
  [2.7, -0.5],
  [2.7, 0.5],
  [1.85, 0.5],
  [1.85, 3.65],
  [-1.85, 3.65],
  [-1.85, 0.5],
  [-2.7, 0.5],
  [-2.7, -0.5],
  [-1.85, -0.5],
] as const;
const wells = [3, 1.5, 0, -1.5, -3].flatMap((z) =>
  [-1.3, 0, 1.3].map((x) => ({ x, z, radius: 0.44 })),
);
const style = 'missile.lrm.s3.r20';
const arm = (profile: IPodProfile) =>
  profileCells(profile, style, BodyRegion.Arm);

function rows(cells: readonly IPodWell[]) {
  const lines = new Map<number, number[]>();
  for (const { x, z } of cells) {
    const row = lines.get(z) ?? [];
    row.push(x);
    lines.set(z, row);
  }
  return [...lines]
    .sort(([a], [b]) => b - a)
    .map(([, xs]) => xs.sort((a, b) => a - b));
}

it('uses the three printed columns above a centered pair on a tall arm pod with side tabs', () => {
  const profile = { outline, wells: [...wells].reverse() };
  const cells = arm(profile);
  expect(rows(cells)).toEqual([
    ...Array.from({ length: 6 }, () => [-1.3, 0, 1.3]),
    [-0.65, 0.65],
  ]);
  expect(cells[0].radius).toBeGreaterThan(0.5);
  const original = profileCells(profile, 'missile.lrm.s2.r15', BodyRegion.Arm);
  expect(original.map(({ x, z }) => [x, z])).toEqual(
    profile.wells.map(({ x, z }) => [x, z]),
  );
});

it('rejects an interrupted printed column and keeps protected or unrelated layouts', () => {
  const regular = arm({ outline });
  const broken = wells.map((w, i) => (i === 7 ? { ...w, x: 0.25 } : w));
  expect(arm({ outline, wells: broken })).toEqual(regular);
  const lifted = wells.map((w, i) => (i === 7 ? { ...w, z: 0.25 } : w));
  expect(arm({ outline, wells: lifted })).toEqual(regular);
  expect(arm({ outline, wells, maxSleeveDepth: 0.4 })).toEqual(regular);
  expect(profileCells({ outline, wells }, style, BodyRegion.Torso)).toEqual(
    regular,
  );
  const fixed = { outline, wells: wells.slice(0, 3) };
  expect(
    rows(profileCells(fixed, 'missile.lrm.s1.r5', BodyRegion.Torso)).map(
      (r) => r.length,
    ),
  ).toEqual([5]);
  expect(
    rows(profileCells(fixed, 'missile.lrm.s1.r5', BodyRegion.Leg)).map(
      (r) => r.length,
    ),
  ).toEqual([1, 1, 1, 1, 1]);
});

it('keeps a depth limit on the same tube of a replacement layout', () => {
  const depths = Array<number | null>(20).fill(null);
  depths[18] = 0.1;
  const fitted = arm({
    outline,
    wells,
    boreLimits: [{ styles: [style], depths }],
  });
  expect(fitted.map(({ x, z, radius }) => ({ x, z, radius }))).toEqual(
    arm({ outline, wells }),
  );
  expect(fitted.map((w) => w.maxBoreDepth ?? null)).toEqual(depths);
});

itWithModels(
  'fills the Blood Kite arm plate at both levels without touching the rim or another sleeve',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(
      'blood-kite-unknown',
      'blood-kite-2',
    );
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('blood-kite-2');
    for (const level of ['studio', 'board'] as const) {
      const { table, customIssues } = record.levels[level];
      expect(customIssues).toEqual([]);
      const seat = table.hardpoints.find((h) => h.id === 'ra-front')!;
      const profile = seat.podFace!.profile!;
      expect(profile.wells).toHaveLength(15);
      const cells = arm(profile);
      expect(rows(cells).map((r) => r.length)).toEqual([3, 3, 3, 3, 3, 3, 2]);
      const { height } = podBounds(profile.outline);
      const zs = cells.map((c) => c.z);
      expect(
        (Math.max(...zs) - Math.min(...zs) + 2 * cells[0].radius) / height,
      ).toBeGreaterThan(0.99);
      expect(cells[0].radius * seat.anchor.rest.scale).toBeGreaterThan(0.5);
      for (const [i, c] of cells.entries()) {
        expect(rimClearance(profile.outline, c.x, c.z)).toBeGreaterThan(
          c.radius,
        );
        for (const b of cells.slice(0, i))
          expect(Math.hypot(b.x - c.x, b.z - c.z)).toBeGreaterThan(
            b.radius + c.radius,
          );
      }
    }
  },
  60000,
);
