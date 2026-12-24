/**
 * The one count of how triangles share their edges. Callers judge it: what
 * makes a shell open, reversed or connected is theirs to say.
 */

export interface IEdgeUse {
  /** The two vertices, lowest first. They are equal where a triangle repeats
   * a corner. */
  readonly ends: readonly [number, number];
  /** The triangle of every use, so a triangle can be listed twice. */
  readonly faces: number[];
  /** Uses from the lowest vertex up less those from the highest down. */
  balance: number;
}

/** Vertices must be welded: two of the same place are two vertices here. */
export function tallyEdges(
  indices: ArrayLike<number>,
  triangles: Iterable<number>,
  vertexCount: number,
): IEdgeUse[] {
  const edges = new Map<number, IEdgeUse>();
  for (const face of triangles)
    for (let j = 0; j < 3; j++) {
      const u = indices[3 * face + j],
        v = indices[3 * face + ((j + 1) % 3)];
      const lo = Math.min(u, v),
        hi = Math.max(u, v);
      const key = lo * vertexCount + hi;
      let edge = edges.get(key);
      if (!edge)
        edges.set(key, (edge = { ends: [lo, hi], faces: [], balance: 0 }));
      edge.faces.push(face);
      edge.balance += u < v ? 1 : -1;
    }
  return [...edges.values()];
}
