/**
 * Award Interfaces Tests
 */

import {
  AwardRarity,
  calculateProgress,
  getRarityColor,
  getRarityBackground,
} from '../AwardInterfaces';

describe('calculateProgress', () => {
  it('should calculate correct percentage', () => {
    const progress = calculateProgress(5, 10);
    expect(progress.current).toBe(5);
    expect(progress.target).toBe(10);
    expect(progress.percentage).toBe(50);
  });

  it('should cap percentage at 100', () => {
    const progress = calculateProgress(15, 10);
    expect(progress.percentage).toBe(100);
  });

  it('should round percentage', () => {
    const progress = calculateProgress(1, 3);
    expect(progress.percentage).toBe(33);
  });

  it('should handle zero target gracefully', () => {
    // This would cause division by zero, but should handle gracefully
    const progress = calculateProgress(5, 0);
    expect(progress.percentage).toBe(100); // Infinity capped to 100
  });
});

describe('rarity classes', () => {
  it('gives every rarity its own text and background colour', () => {
    expect(
      Object.values(AwardRarity).map((rarity) => [
        rarity,
        getRarityColor(rarity),
        getRarityBackground(rarity),
      ]),
    ).toEqual([
      ['common', 'text-slate-400', 'bg-slate-500/20'],
      ['uncommon', 'text-emerald-400', 'bg-emerald-500/20'],
      ['rare', 'text-blue-400', 'bg-blue-500/20'],
      ['legendary', 'text-amber-400', 'bg-amber-500/20'],
    ]);
  });
});
