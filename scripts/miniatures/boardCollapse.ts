/**
 * Edge collapses for closed, independently painted fittings. Only move onto
 * an existing corner, so source paint and section ownership survive.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Box3, Ray, Vector3 } from 'three';

import type { IBoardPart } from './boardParts';

import { areaVector, dot, sub, unit, type Vec3 } from './bodies/mesh';

interface IPlane {
  readonly normal: Vec3;
  readonly distance: number;
  readonly weight: number;
}

interface IFace {
  readonly ids: number[];
  readonly plane: IPlane;
  readonly box: Box3;
}

interface IPart {
  readonly faces: Set<IFace>;
  readonly tolerance: number;
}

interface IVertex {
  readonly id: number;
  readonly part: IPart;
  readonly faces: Set<IFace>;
  /** Original incident planes, including those inherited from removed corners. */
  readonly planes: IPlane[];
}

interface ICollapse {
  readonly from: IVertex;
  readonly to: IVertex;
  readonly error: number;
  readonly fromCount: number;
  readonly toCount: number;
}

/** The cheapest move from each corner competes for the same triangle budget.
 * Drop stale moves lazily as their endpoints change. */
class CollapseQueue {
  private readonly heap: ICollapse[] = [];

  push(next: ICollapse): void {
    const heap = this.heap;
    let i = heap.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].error <= next.error) break;
      heap[i] = heap[parent];
      i = parent;
    }
    heap[i] = next;
  }

  pop(): ICollapse | undefined {
    const heap = this.heap;
    const best = heap[0];
    const last = heap.pop();
    if (last && heap.length) {
      let i = 0;
      while (2 * i + 1 < heap.length) {
        let j = 2 * i + 1;
        if (j + 1 < heap.length && heap[j + 1].error < heap[j].error) j++;
        if (heap[j].error >= last.error) break;
        heap[i] = heap[j];
        i = j;
      }
      heap[i] = last;
    }
    return best;
  }
}

function neighbors(v: IVertex): Set<number> {
  const result = new Set<number>();
  for (const { ids } of v.faces)
    for (const i of ids) if (i !== v.id) result.add(i);
  return result;
}

/** A collapse replaces two triangles with their common edge removed. Extra
 * shared neighbors would pinch a hole or double a face. For the other faces,
 * keep the winding both before this step and against the original plane. */
function preservesFaces(
  from: IVertex,
  to: IVertex,
  points: readonly Vec3[],
): boolean {
  const here = neighbors(from),
    there = neighbors(to);
  let common = 0;
  for (const i of here) if (there.has(i)) common++;
  if (common !== 2) return false;
  let shared = 0;
  for (const { ids, plane } of from.faces) {
    if (ids.includes(to.id)) {
      shared++;
      continue;
    }
    const [a, b, c] = ids;
    const moved = (i: number) => points[i === from.id ? to.id : i];
    const after = areaVector([moved(a), moved(b), moved(c)]);
    if (dot(after, plane.normal) <= 0.1 * Math.hypot(...after)) return false;
    if (dot(after, areaVector([points[a], points[b], points[c]])) <= 0)
      return false;
  }
  return shared === 2;
}

/** A wall can fold through the opposite wall of a recess even when every
 * face still points outwards. Shared endpoints are legitimate contacts. */
function intersectionCheck(world: readonly Vector3[]) {
  const ray = new Ray(),
    hit = new Vector3(),
    box = new Box3();
  function pierces(
    edgeFace: readonly number[],
    other: readonly number[],
  ): boolean {
    for (let n = 0; n < 3; n++) {
      const i = edgeFace[n],
        j = edgeFace[(n + 1) % 3];
      if (other.includes(i) || other.includes(j)) continue;
      ray.origin.copy(world[i]);
      ray.direction.subVectors(world[j], world[i]);
      if (
        ray.intersectTriangle(
          world[other[0]],
          world[other[1]],
          world[other[2]],
          false,
          hit,
        ) &&
        hit.distanceToSquared(ray.origin) < ray.direction.lengthSq()
      )
        return true;
    }
    return false;
  }
  return (from: IVertex, to: IVertex) => {
    for (const face of from.faces) {
      if (face.ids.includes(to.id)) continue;
      const ids = face.ids.map((i) => (i === from.id ? to.id : i));
      box.setFromPoints(ids.map((i) => world[i]));
      for (const other of from.part.faces) {
        if (from.faces.has(other) || !box.intersectsBox(other.box)) continue;
        if (pierces(ids, other.ids) || pierces(other.ids, ids)) return true;
      }
    }
    return false;
  };
}

/** Mean squared departure from the original planes. Weight by linear face
 * size and mildly prefer a short edge when a flat has many ways to shrink. */
function cost(from: IVertex, to: IVertex, points: readonly Vec3[]): number {
  let sum = 0,
    weight = 0;
  for (const p of from.planes) {
    sum += p.weight * (dot(p.normal, points[to.id]) - p.distance) ** 2;
    weight += p.weight;
  }
  const edge = sub(points[to.id], points[from.id]);
  return sum / weight + dot(edge, edge) * 0.0002;
}

export function simplifyBoardParts(
  positions: Float32Array,
  source: readonly IBoardPart[],
  target: number,
): Uint32Array {
  const points = Array.from(
    { length: positions.length / 3 },
    (_, i): Vec3 => [
      positions[3 * i],
      positions[3 * i + 1],
      positions[3 * i + 2],
    ],
  );
  const world = points.map((p) => new Vector3(...p));
  const intersects = intersectionCheck(world);
  const vertices: IVertex[] = [];
  let count = 0;
  const parts = source.map(({ corners, fixed }) => {
    count += corners.length / 3;
    if (fixed) return corners;
    const box = new Box3();
    for (const i of corners) box.expandByPoint(world[i]);
    const span = Math.max(...box.getSize(new Vector3()).toArray());
    const part: IPart = { faces: new Set(), tolerance: (0.1 * span) ** 2 };
    for (let t = 0; t < corners.length; t += 3) {
      const ids = [corners[t], corners[t + 1], corners[t + 2]];
      const vector = areaVector([
        points[ids[0]],
        points[ids[1]],
        points[ids[2]],
      ]);
      const size = Math.hypot(...vector);
      if (!(size > 0)) throw Error('Degenerate board part triangle');
      const normal = unit(vector);
      const plane = {
        normal,
        distance: dot(normal, points[ids[0]]),
        weight: Math.sqrt(size),
      };
      const face = {
        ids,
        plane,
        box: new Box3().setFromPoints(ids.map((i) => world[i])),
      };
      part.faces.add(face);
      for (const id of ids) {
        const vertex: IVertex = (vertices[id] ??= {
          id,
          faces: new Set<IFace>(),
          planes: [],
          part,
        });
        if (vertex.part !== part)
          throw Error('Board parts must have independent corners');
        vertex.faces.add(face);
        vertex.planes.push(plane);
      }
    }
    return part;
  });

  const queue = new CollapseQueue();
  // Leave each fitting a three-dimensional core. Stop earlier if preserving
  // its opening or contact surface takes more faces.
  const finished = (v: IVertex) => v.part.faces.size <= 10 || !v.faces.size;
  const offer = (from: IVertex, checkIntersections = false) => {
    if (finished(from)) return;
    const options: ICollapse[] = [];
    for (const id of neighbors(from)) {
      const to = vertices[id],
        error = cost(from, to, points);
      if (error <= from.part.tolerance)
        options.push({
          from,
          to,
          error,
          fromCount: from.planes.length,
          toCount: to.planes.length,
        });
    }
    options.sort((a, b) => a.error - b.error);
    const move = options.find(
      ({ to }) =>
        preservesFaces(from, to, points) &&
        (!checkIntersections || !intersects(from, to)),
    );
    if (move) queue.push(move);
  };
  for (const vertex of vertices) if (vertex) offer(vertex);

  while (count > target) {
    const move = queue.pop();
    if (!move)
      throw Error(
        'Cannot meet board part budget without losing solid fittings',
      );
    const { from, to, fromCount, toCount } = move;
    if (finished(from)) continue;
    if (
      from.planes.length !== fromCount ||
      to.planes.length !== toCount ||
      !to.faces.size ||
      !preservesFaces(from, to, points)
    ) {
      offer(from);
      continue;
    }
    if (intersects(from, to)) {
      offer(from, true);
      continue;
    }
    for (const face of from.faces) {
      if (face.ids.includes(to.id)) {
        for (const i of face.ids) vertices[i].faces.delete(face);
        from.part.faces.delete(face);
        count--;
      } else {
        face.ids[face.ids.indexOf(from.id)] = to.id;
        face.box.setFromPoints(face.ids.map((i) => world[i]));
        to.faces.add(face);
      }
    }
    from.faces.clear();
    to.planes.push(...from.planes);
  }
  const out = new Uint32Array(count * 3);
  let offset = 0;
  for (const part of parts) {
    if (part instanceof Uint32Array) {
      out.set(part, offset);
      offset += part.length;
    } else
      for (const face of part.faces) {
        out.set(face.ids, offset);
        offset += 3;
      }
  }
  return out;
}
