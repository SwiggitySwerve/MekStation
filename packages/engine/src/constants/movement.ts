/** The bracket of the highest TMM; lookups fall back to it. */
const FINAL_TMM_BRACKET = { min: 25, max: Infinity, tmm: 6 };

/** Standard movement brackets shared by construction and combat.
 * See packages/engine/src/utils/construction/battleValueMovement.RULES.md for caller contracts.
 */
export const TMM_BRACKETS: readonly {
  min: number;
  max: number;
  tmm: number;
}[] = [
  { min: 0, max: 2, tmm: 0 },
  { min: 3, max: 4, tmm: 1 },
  { min: 5, max: 6, tmm: 2 },
  { min: 7, max: 9, tmm: 3 },
  { min: 10, max: 17, tmm: 4 },
  { min: 18, max: 24, tmm: 5 },
  FINAL_TMM_BRACKET,
];

/** Minimum MP for a standard TMM; unmatched values use the final bracket. */
export function getMinimumMPForTMM(tmm: number): number {
  return (
    TMM_BRACKETS.find((bracket) => bracket.tmm === tmm)?.min ??
    FINAL_TMM_BRACKET.min
  );
}

/** Upper-bound BV lookup; NaN retains the historical final-bracket fallback. */
export function getTMMByUpperBound(mp: number): number {
  return (
    TMM_BRACKETS.find((bracket) => mp <= bracket.max)?.tmm ??
    FINAL_TMM_BRACKET.tmm
  );
}
