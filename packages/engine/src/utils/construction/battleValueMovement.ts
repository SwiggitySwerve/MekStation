import { getTMMByUpperBound } from '@/constants/movement';

export function calculateTMM(
  runMP: number,
  jumpMP: number = 0,
  runningBonus: number = 0,
  umuMP: number = 0,
): number {
  const runTMM = getTMMByUpperBound(runMP) + runningBonus;
  // Preserve the existing invalid secondary-movement fallback.
  if (Number.isNaN(jumpMP) || Number.isNaN(umuMP)) return Math.max(runTMM, 0);
  // MegaMek 48fcb2f64, BVCalculator.java:651-687. Only a jump gets +1.
  const jumpTMM = jumpMP > 0 ? getTMMByUpperBound(jumpMP) + 1 : 0;
  return Math.max(runTMM, jumpTMM, getTMMByUpperBound(umuMP));
}

export function calculateOffensiveSpeedFactor(
  runMP: number,
  jumpMP: number = 0,
  umuMP: number = 0,
): number {
  const mp = runMP + Math.round(Math.max(jumpMP, umuMP) / 2.0);
  return calculateOffensiveSpeedFactorForMP(mp);
}

/** Apply the shared exponent and rounding after the caller selects effective MP. */
export function calculateOffensiveSpeedFactorForMP(mp: number): number {
  return Math.round(Math.pow(1 + (mp - 5) / 10.0, 1.2) * 100.0) / 100.0;
}
