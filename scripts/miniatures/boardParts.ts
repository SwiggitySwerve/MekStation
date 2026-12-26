/**
 * @spec docs/miniature-weapon-mounts.md
 * A global error tolerance can erase small details on a dense sculpture.
 * Keep attachment parts whole and simplify each remaining solid independently.
 */
export { simplifyBoardParts } from './boardCollapse';

export interface IBoardPart {
  readonly corners: Uint32Array;
  readonly fixed: boolean;
}

/** Check the source list before choosing a display size. A fitting is either
 * kept whole or simplified as one solid. */
export function splitBoardParts(
  indices: Uint32Array,
  counts: readonly number[],
  keepFaces: ReadonlySet<number> | undefined,
): IBoardPart[] {
  if (
    !counts.length ||
    counts.some((n) => !Number.isSafeInteger(n) || n <= 0) ||
    counts.reduce((s, n) => s + n, 0) * 3 !== indices.length
  )
    throw Error('Invalid board part sizes');

  let offset = 0;
  return counts.map((count) => {
    const start = offset;
    const corners = indices.subarray(3 * start, 3 * (start + count));
    const fixed = keepFaces?.has(start) ?? false;
    for (; offset < start + count; offset++) {
      if ((keepFaces?.has(offset) ?? false) !== fixed)
        throw Error('Cannot preserve a partial attachment on a board part');
    }
    return { corners, fixed };
  });
}
