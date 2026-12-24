import { PartQuality } from '@/types/campaign/quality/PartQuality';

import {
  checkMaintenance,
  maintenanceDamage,
  maintenanceTarget,
} from '../maintenanceCheck';

const { A, B, C, D, E, F } = PartQuality;

/** Two dice that add up to `total`. */
function dice(total: number): () => number {
  const first = Math.min(6, total - 1);
  const faces = [first, total - first];
  return () => (faces.shift()! - 1) / 6;
}

describe('maintenanceTarget', () => {
  it.each([
    ['a regular technician', { quality: D, techSkill: 7, unpaid: false }, 6],
    ['nobody', { quality: D, unpaid: false }, 9],
    ['the worst quality', { quality: A, techSkill: 7, unpaid: false }, 9],
    ['the best quality', { quality: F, techSkill: 7, unpaid: false }, 4],
    ['no money', { quality: D, techSkill: 7, unpaid: true }, 7],
  ])('with %s', (_what, input, target) => {
    expect(maintenanceTarget(input)).toBe(target);
  });
});

describe('maintenanceDamage', () => {
  // The margins of Maintenance.java:580-659, each side of every edge.
  it.each([
    [A, -1, 0],
    [A, -2, 1],
    [A, -3, 1],
    [A, -4, 2],
    [A, -5, 3],
    [A, -6, 3],
    [A, -7, 4],
    [B, -2, 0],
    [B, -3, 1],
    [B, -6, 1],
    [B, -7, 2],
    [C, -3, 0],
    [C, -4, 1],
    [C, -6, 1],
    [C, -7, 2],
    [D, -4, 0],
    [D, -5, 1],
    [E, -5, 0],
    [E, -6, 1],
    [F, -6, 0],
    [F, -7, 1],
  ])('quality %s with a margin of %i does %i', (quality, margin, points) => {
    expect(maintenanceDamage(quality, margin)).toBe(points);
  });
});

describe('checkMaintenance', () => {
  // The margins of Maintenance.java:580-668, each side of every edge.
  it.each([
    [A, 4, B],
    [A, 3, A],
    [A, -7, A],
    [B, 4, C],
    [B, 3, B],
    [B, -5, B],
    [B, -6, A],
    [C, 5, D],
    [C, 4, C],
    [C, -4, C],
    [C, -5, B],
    [D, 5, E],
    [D, 4, D],
    [D, -3, D],
    [D, -4, C],
    [E, 6, F],
    [E, 5, E],
    [E, -2, E],
    [E, -3, D],
    [F, 8, F],
    [F, -2, F],
    [F, -3, E],
  ])('quality %s with a margin of %i becomes %s', (quality, margin, after) => {
    // Pick a skill that leaves the roll at 7.
    const base = maintenanceTarget({ quality, techSkill: 0, unpaid: false });
    const result = checkMaintenance(
      { quality, techSkill: 7 - margin - base, unpaid: false },
      dice(7),
    );
    expect(result.roll - result.targetNumber).toBe(margin);
    expect(result.quality).toBe(after);
  });
});

describe('maintenance check options', () => {
  const input = { quality: A, techSkill: 7, unpaid: false };

  it("adds the campaign's number instead of -1", () => {
    expect(maintenanceTarget({ ...input, options: {} })).toBe(9);
    expect(
      maintenanceTarget({
        ...input,
        options: { maintenanceCheckModifier: 2 },
      }),
    ).toBe(12);
  });

  it('leaves quality out when it does not change checks', () => {
    expect(
      maintenanceTarget({ ...input, options: { maintenanceByQuality: false } }),
    ).toBe(6);
  });

  // Maintenance.java:575-660 with USE_UNOFFICIAL_MAINTENANCE.
  it.each([
    [A, -6, 0],
    [A, -7, 1],
    [B, -9, 0],
    [C, -9, 0],
    [D, -9, 0],
    [E, -9, 0],
    [F, -9, 0],
  ])('gentle damage: quality %s, margin %i, %i points', (q, margin, points) => {
    expect(maintenanceDamage(q, margin, true)).toBe(points);
  });
});
