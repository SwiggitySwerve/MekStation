/**
 * What each skill level from 0 to 10 costs in experience: MekHQ's prices for
 * Leadership and for every gunnery and piloting skill
 * (`SkillType.java:1628-1935`, `:2327-2340` at e7adc2c).
 */
const LEVEL_COSTS: readonly number[] = [
  20, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100,
];

/** The price of `level` alone, or undefined past the highest. */
export const skillLevelCost = (level: number): number | undefined =>
  LEVEL_COSTS[level];

/** The price of a skill nobody taught yet, from nothing to `level`. */
export const newSkillCost = (level: number): number =>
  LEVEL_COSTS.slice(0, Math.max(0, level) + 1).reduce((a, b) => a + b, 0);
