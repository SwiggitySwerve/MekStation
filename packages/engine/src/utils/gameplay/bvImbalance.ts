/** Above this share of the stronger side the setup warns of uneven sides. */
export const BV_IMBALANCE_WARNING_THRESHOLD = 0.2;

/** How much Battle Value the weaker side lacks, as a share of the stronger. */
export function bvImbalance(first: number, second: number): number {
  const stronger = Math.max(first, second);
  return stronger === 0 ? 0 : Math.abs(first - second) / stronger;
}
