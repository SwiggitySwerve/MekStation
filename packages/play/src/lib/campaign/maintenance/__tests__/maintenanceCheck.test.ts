import { PartQuality } from '@/types/campaign/quality/PartQuality';

import { checkMaintenance, maintenanceTarget } from '../maintenanceCheck';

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
