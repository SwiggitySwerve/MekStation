/**
 * The words for a co-op company's unit count (owner's rule, 24 Dec 2026):
 * `total` is every unit, and `destroyed` of them are named apart when there
 * are any. `labelled` is for a value already under a "Units" label, which
 * leaves the word out.
 */
export function unitCountText(
  total: number,
  destroyed: number,
  labelled = false,
): string {
  const count = labelled
    ? `${total}`
    : `${total} ${total === 1 ? 'unit' : 'units'}`;
  return destroyed > 0 ? `${count}, ${destroyed} destroyed` : count;
}
