/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * A global error tolerance can erase small details on a dense sculpture.
 * Keep attachment parts whole and simplify every other part in its own frame.
 */
import { MeshoptSimplifier } from 'meshoptimizer';

import { bounds } from './bodies/measure';
import { fromIndexed } from './bodies/mesh';

interface IBoardPart {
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

export function simplifyBoardParts(
  positions: Float32Array,
  source: readonly IBoardPart[],
  target: number,
): Uint32Array {
  let available = target;
  let totalSpan = 0;
  const parts = source.map(({ corners, fixed }) => {
    const count = corners.length / 3;
    // Give even a small fitting a three-dimensional core. Divide the rest
    // by length so a wide plate gets more faces than a rivet.
    const minimum = fixed ? count : Math.min(10, count);
    available -= minimum;
    const span = fixed
      ? 0
      : Math.max(...bounds(fromIndexed({ positions, indices: corners })).size);
    totalSpan += span;
    return { corners, minimum, span };
  });
  if (available < 0 || !(totalSpan > 0))
    throw Error('Insufficient triangle budget for board parts');

  // The simplifier stops early at the error bound. Retry with less detail
  // if that pushes the result over budget, ending at the minimum.
  for (const fraction of [1, 0.75, 0.5, 0]) {
    const scale = (fraction * available) / totalSpan;
    const pieces = parts.map(({ corners, minimum, span }) => {
      // Each collapse on a closed solid removes two triangles.
      const limit = minimum + 2 * Math.floor((span * scale) / 2);
      if (limit * 3 >= corners.length) return corners;
      const [piece] = MeshoptSimplifier.simplify(
        corners,
        positions,
        3,
        limit * 3,
        0.1,
        ['Sparse'],
      );
      if (!piece.length) throw Error('Simplification erased a board part');
      return piece;
    });
    const size = pieces.reduce((n, piece) => n + piece.length, 0);
    if (size > target * 3) continue;
    const combined = new Uint32Array(size);
    let cursor = 0;
    for (const piece of pieces) {
      combined.set(piece, cursor);
      cursor += piece.length;
    }
    return combined;
  }
  throw Error('Cannot meet board part budget within the error tolerance');
}
