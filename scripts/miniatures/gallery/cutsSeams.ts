/**
 * Keep a proposed section plane close to its joint while avoiding open
 * edges of a decimated mesh. The independent verifier still checks the
 * actual clipped surfaces after the fitter chooses a plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import {
  SectionCutMode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { IStripMesh } from './stripMesh';

/** At an open edge the cut contour cannot continue into a second face.
 * An edge on the boundary of the selected patch has the same problem.
 * Compare adjacent slices in a small interval around the anatomical fit. */
export function avoidSeams(
  mesh: IStripMesh,
  cut: ISectionCut,
  travel: number,
): ISectionCut {
  const { positions: p, indices } = mesh;
  const axis = cut.plane.normal.findIndex((n) => n !== 0);
  const start = cut.plane.point[axis];
  const count = p.length / 3;
  const inside = cut.bounds ? new Uint8Array(count) : undefined;
  if (inside && cut.bounds) {
    for (let i = 0; i < count; i++) {
      if (inBounds(p[3 * i], p[3 * i + 1], p[3 * i + 2], cut.bounds))
        inside[i] = 1;
    }
  }
  // Exact-welded vertex pairs identify topological edges across paint,
  // normals and material boundaries. Only visit edges within the search.
  const border = new Set<number>();
  const coord = (v: number) => p[3 * v + axis];
  const edge = (a: number, b: number) => {
    const x = coord(a),
      y = coord(b);
    if (Math.min(x, y) > start + travel || Math.max(x, y) < start - travel)
      return;
    const key = Math.min(a, b) * count + Math.max(a, b);
    if (!border.delete(key)) border.add(key);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    if (inside && !inside[a] && !inside[b] && !inside[c]) continue;
    edge(a, b);
    edge(b, c);
    edge(c, a);
  }
  if (!border.size) return cut;
  const intervals = Array.from(border, (key) => {
    const x = coord(Math.floor(key / count)),
      y = coord(key % count);
    return [Math.min(x, y), Math.max(x, y)] as const;
  });
  const crossings = (t: number) => {
    let n = 0;
    for (const [a, b] of intervals) if (a <= t && t <= b) n++;
    return n;
  };
  let best = start;
  let n = crossings(best);
  for (let step = 1; step <= 16 && n; step++) {
    for (const sign of [-1, 1]) {
      const trial = start + sign * ((step * travel) / 16);
      const hits = crossings(trial);
      if (hits < n) {
        n = hits;
        best = trial;
      }
    }
  }
  if (best === start) return cut;
  const point: [number, number, number] = [...cut.plane.point];
  point[axis] = best;
  return { ...cut, plane: { ...cut.plane, point } };
}

/** Preserve at least four fifths of the center hull and shoulder clearance,
 * and the entire head box. The axial extent bounds a tilted plane too. */
function torsoClearance(
  cut: ISectionCut,
  cuts: readonly ISectionCut[],
  group: ISectionCutBounds,
) {
  if (cut.section !== S.LEFT_TORSO && cut.section !== S.RIGHT_TORSO)
    return undefined;
  const side = cut.section === S.LEFT_TORSO ? -1 : 1;
  const arm = side < 0 ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM;
  const head = cuts.find((c) => c.section === S.HEAD && c.group === cut.group);
  const shoulder = cuts.find((c) => c.section === arm);
  const edge = (b: ISectionCutBounds) => (side < 0 ? -b.lo[0] : b.hi[0]);
  const width = side * cut.plane.point[0];
  const outer = shoulder ? side * shoulder.plane.point[0] : edge(group);
  return {
    inward: Math.min(
      0.2 * width,
      width - (head?.bounds ? edge(head.bounds) : 0),
    ),
    outward: 0.2 * (outer - width),
  };
}

type CheckCut = (candidate: ISectionCut) => readonly string[];

export function openSeamOnly(cut: ISectionCut, check: CheckCut): boolean {
  if (cut.mode !== SectionCutMode.CLIP_AND_CAP) return false;
  const issues = check(cut);
  return issues.length === 1 && issues[0].startsWith('cut-open:');
}

// Midpoints of eight intervals within two percent of total height.
const midpointSteps = Array.from({ length: 8 }, (_, i) => 0.125 + i * 0.25);

/** Removing a separate overhead rack changes the contour of the flank.
 * Offer inner slices only within the same head and joint margins used by
 * the original fitter. The caller checks the complete damaged assembly. */
export function* inwardTorsoSlices(
  cut: ISectionCut,
  cuts: readonly ISectionCut[],
  group: ISectionCutBounds,
): Generator<ISectionCut> {
  const clearance = torsoClearance(cut, cuts, group);
  if (!clearance || cut.bounds || Math.abs(cut.plane.normal[0]) !== 1) return;
  const room = Math.min(clearance.inward, clearance.outward);
  if (room <= 0) return;
  const {
    point: [x, y, z],
    normal,
  } = cut.plane;
  for (const step of midpointSteps) {
    const edge = x - (normal[0] * room * step) / 2;
    yield {
      ...cut,
      plane: { normal, point: [edge, y, z] },
      bounds: { lo: group.lo, hi: group.hi },
      clipBounds: true,
    };
  }
}

/** A visor can sit behind an open edge of the helmet. Moving the neck
 * plane cannot fix a lateral wall. Keep the visor centered and the full
 * box inside both torso planes, including any tilt from an earlier retry. */
export function retryHeadWidth(
  head: ISectionCut,
  cuts: readonly ISectionCut[],
  unit: number,
  check: CheckCut,
): ISectionCut {
  if (!head.clipBounds || !head.bounds || !openSeamOnly(head, check))
    return head;
  const torso = (section: S) =>
    cuts.find((c) => c.section === section && c.group === head.group);
  const left = torso(S.LEFT_TORSO),
    right = torso(S.RIGHT_TORSO);
  if (!left || !right) return head;
  const { lo, hi } = head.bounds;
  // Never increase the original width by more than 25%.
  for (const step of midpointSteps) {
    const shift = step * unit;
    if (shift > (hi[0] - lo[0]) / 8) break;
    const bounds: ISectionCutBounds = {
      lo: [lo[0] - shift, lo[1], lo[2]],
      hi: [hi[0] + shift, hi[1], hi[2]],
    };
    if (reachesCut(bounds, left.plane) || reachesCut(bounds, right.plane))
      break;
    const candidate = { ...head, bounds };
    if (!check(candidate).length) return candidate;
  }
  return head;
}

/** A lower slice can miss an open panel behind the helmet. Try only
 * after width and detached-helmet fitting, keeping the original sides
 * and one percent of body height above the bottom of the head box. */
export function retryNeckSeam(
  head: ISectionCut,
  unit: number,
  check: CheckCut,
): ISectionCut {
  if (
    head.section !== S.HEAD ||
    !head.clipBounds ||
    !head.bounds ||
    head.plane.normal[2] !== 1 ||
    !openSeamOnly(head, check)
  )
    return head;
  const [x, y, z] = head.plane.point;
  for (const step of midpointSteps) {
    const lower = z - step * unit;
    if (lower < head.bounds.lo[2] + unit) break;
    const candidate: ISectionCut = {
      ...head,
      plane: { ...head.plane, point: [x, y, lower] },
    };
    if (!check(candidate).length) return candidate;
  }
  return head;
}

/** Moving the primary plane cannot fix a contour that crosses a second
 * wall. Raise the waist or narrow the forearm away from its shoulder.
 * Keep at least 90% of the span and never introduce a new box wall. */
function retryInnerWall(
  cut: ISectionCut,
  unit: number,
  group: ISectionCutBounds,
  check: CheckCut,
): ISectionCut {
  if (!cut.clipBounds || !cut.bounds) return cut;
  const { lo, hi } = cut.bounds;
  const left = cut.section === S.LEFT_FOREARM;
  const torso = cut.section === S.LEFT_TORSO || cut.section === S.RIGHT_TORSO;
  if (torso) {
    if (cut.plane.normal[2] !== 0 || lo[2] <= group.lo[2]) return cut;
  } else if (
    (!left && cut.section !== S.RIGHT_FOREARM) ||
    cut.plane.normal[0] !== 0 ||
    (left ? hi[0] >= group.hi[0] : lo[0] <= group.lo[0])
  )
    return cut;
  const axis = torso ? 2 : 0;
  for (const step of [0.125, 0.5, 1]) {
    const shift = step * unit;
    if (shift > (hi[axis] - lo[axis]) / 10) break;
    const edge: [number, number, number] = [...(left ? hi : lo)];
    edge[axis] += left ? -shift : shift;
    const bounds = left ? { lo, hi: edge } : { lo: edge, hi };
    const candidate = { ...cut, bounds };
    if (!check(candidate).length) return candidate;
  }
  return cut;
}

/** Center a small slope on a parallel slice. Preserve the full travel
 * budget and both joint margins, including the ends of the tilted plane. */
function tiltedSlice(
  cut: ISectionCut,
  unit: number,
  group: ISectionCutBounds,
  clearance: ReturnType<typeof torsoClearance>,
  check: CheckCut,
  offset = 0,
): ISectionCut | undefined {
  const { point, normal } = cut.plane;
  const box = cut.bounds ?? group;
  for (const axis of [0, 1, 2]) {
    if (normal[axis] !== 0) continue;
    const drift = ((box.hi[axis] - box.lo[axis]) * 0.003) / 2;
    if (
      Math.abs(offset) + drift > unit ||
      (clearance &&
        (offset - drift < -clearance.inward ||
          offset + drift > clearance.outward))
    )
      continue;
    const pivot: [number, number, number] = [...point];
    pivot[axis] = (box.lo[axis] + box.hi[axis]) / 2;
    for (const slope of [0.003, -0.003]) {
      const n: [number, number, number] = [...normal];
      n[axis] = slope;
      const length = Math.hypot(...n);
      const candidate: ISectionCut = {
        ...cut,
        plane: {
          point: pivot,
          normal: [n[0] / length, n[1] / length, n[2] / length],
        },
      };
      if (!check(candidate).length) return candidate;
    }
  }
  return undefined;
}

/** A contour can cross itself even when the source edges pair up. Preserve
 * section ownership and clip mode. A successful retry must pass every
 * independent geometry check. */
export function retryOpenCut(
  cut: ISectionCut,
  unit: number,
  group: ISectionCutBounds,
  cuts: readonly ISectionCut[],
  check: CheckCut,
  eyeBottom?: number,
): ISectionCut {
  if (!openSeamOnly(cut, check)) return cut;
  // Try the bounded clipper's contour alignment before moving the plane.
  // The whole pose group fits inside this box, so no extra wall is cut.
  if (!cut.bounds) {
    const candidate = {
      ...cut,
      bounds: { lo: group.lo, hi: group.hi },
      clipBounds: true,
    };
    if (!check(candidate).length) return candidate;
  }
  const { point, normal } = cut.plane;
  const clearance = torsoClearance(cut, cuts, group);
  const shift = (offset: number): ISectionCut => ({
    ...cut,
    plane: {
      normal,
      point: [
        point[0] + normal[0] * offset,
        point[1] + normal[1] * offset,
        point[2] + normal[2] * offset,
      ],
    },
  });
  // Six parallel planes, nearest first, within one percent of body height.
  for (const step of [0.125, -0.125, 0.5, -0.5, 1, -1]) {
    const offset = step * unit;
    if (clearance && (offset < -clearance.inward || offset > clearance.outward))
      continue;
    const candidate = shift(offset);
    if (!check(candidate).length) return candidate;
  }
  const tilted = tiltedSlice(cut, unit, group, clearance, check);
  if (tilted) return tilted;
  // One last inward trial is safe on a wide torso with ample headroom.
  if (clearance && clearance.inward >= 2 * unit) {
    const candidate = shift(-2 * unit);
    if (!check(candidate).length) return candidate;
  }
  // Extend an unbounded side plane toward the shoulder only when both
  // the central hull and the shoulder have room for the extra travel.
  if (clearance && !cut.bounds) {
    const room = Math.min(clearance.inward, clearance.outward);
    for (const step of midpointSteps) {
      if (step <= 1) continue;
      if (step * unit > room) break;
      const candidate = shift(step * unit);
      if (!check(candidate).length) return candidate;
    }
    // Overlapping panels can obstruct every parallel slice. Combine a
    // short move with the bounded clipper's matching of shared contours.
    for (const offset of [0.5 * unit, -0.5 * unit]) {
      const candidate = {
        ...shift(offset),
        bounds: { lo: group.lo, hi: group.hi },
        clipBounds: true,
      };
      const fit = tiltedSlice(candidate, unit, group, clearance, check, offset);
      if (fit) return fit;
    }
  }
  // An upright neck plane or the lower wall of a forward nose can cross
  // an opening below the cockpit. Keep at least two percent of body
  // height below the glass, and at least half the measured neck.
  if (
    cut.section === S.HEAD &&
    cut.clipBounds &&
    cut.bounds &&
    eyeBottom !== undefined
  ) {
    if (normal[2] === 1) {
      const travel = Math.min((eyeBottom - point[2]) / 2, 4 * unit);
      if (travel >= 2 * unit) {
        const candidate = shift(travel);
        if (!check(candidate).length) return candidate;
      }
    } else if (normal[1] === 1) {
      const { lo, hi } = cut.bounds;
      const z = lo[2] + 2 * unit;
      if (z <= eyeBottom - 2 * unit) {
        const candidate: ISectionCut = {
          ...cut,
          bounds: { lo: [lo[0], lo[1], z], hi },
        };
        if (!check(candidate).length) return candidate;
      }
    }
  }
  return retryInnerWall(cut, unit, group, check);
}
