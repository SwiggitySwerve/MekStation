/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  rimClearance,
  type IPodProfile,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

const style = (name: string) => weaponModuleStyle({ name, equipmentId: name })!;

function centered(cells: ReturnType<typeof profileCells>) {
  for (const p of cells) {
    expect(cells.some((q) => Math.hypot(p.x + q.x, p.z + q.z) < 1e-6)).toBe(
      true,
    );
  }
}

it('keeps the prescribed torso LRM 5 across even on a narrow tall plate', () => {
  const profile: IPodProfile = {
    outline: [
      [-1, -5],
      [1, -5],
      [1, 5],
      [-1, 5],
    ],
    wells: [-3, -1, 1, 3].map((z) => ({ x: 0, z, radius: 0.7 })),
  };
  const cells = profileCells(profile, style('LRM 5'), BodyRegion.Torso);
  expect(cells).toHaveLength(5);
  expect(new Set(cells.map((p) => p.z)).size).toBe(1);
  centered(cells);
  const vertical = profileCells(profile, style('LRM 5'), BodyRegion.Leg);
  expect(new Set(vertical.map((p) => p.x)).size).toBe(1);
  expect(vertical[0].radius ** 2).toBeGreaterThan(2 * cells[0].radius ** 2);
});

it('keeps an odd insert centered on a round housing when several cells tie at the edge', () => {
  const profile: IPodProfile = {
    outline: Array.from({ length: 24 }, (_, i) => [
      4 * Math.cos((i * Math.PI) / 12),
      4 * Math.sin((i * Math.PI) / 12),
    ]),
    wells: Array.from({ length: 5 }, (_, i) => ({
      x: 2.5 * Math.cos((i * 2 * Math.PI) / 5),
      z: 2.5 * Math.sin((i * 2 * Math.PI) / 5),
      radius: 0.8,
    })),
  };
  const cells = profileCells(profile, style('MML 7'), BodyRegion.Torso);
  expect(cells).toHaveLength(7);
  centered(cells);
});

it('uses a symmetric five-cell group on a diamond without a prescribed layout', () => {
  const profile: IPodProfile = {
    outline: [
      [0, -4],
      [4, 0],
      [0, 4],
      [-4, 0],
    ],
    wells: [
      [0, -2],
      [2, 0],
      [0, 2],
      [-2, 0],
    ].map(([x, z]) => ({ x, z, radius: 0.9 })),
  };
  const cells = profileCells(profile, style('LRM 5'), BodyRegion.Arm);
  expect(cells).toHaveLength(5);
  centered(cells);
  for (const c of cells)
    expect(rimClearance(profile.outline, c.x, c.z)).toBeGreaterThan(c.radius);
});
