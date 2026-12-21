/**
 * Measure two bent legs in front of a welded jump plume. The ground
 * belongs to the support, so it cannot be used as either foot's sole.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box2, Vector2 } from 'three';

import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IStripMesh } from './stripMesh';

interface IContour {
  readonly edges: Set<number>;
  readonly box: Box2;
}

/** Join triangle crossings through their actual welded edges. Nearby
 * paint vertices alone cannot distinguish a shin from the support. */
export function jumpContours(
  { positions: p, indices }: IStripMesh,
  z: number,
): Box2[] {
  const parts = new Map<number, IContour>();
  for (let t = 0; t < indices.length; t += 3) {
    let part: IContour | undefined;
    for (let j = 0; j < 3; j++) {
      const a = indices[t + j],
        b = indices[t + ((j + 1) % 3)];
      const from = p[3 * a + 2],
        to = p[3 * b + 2];
      if (Math.min(from, to) > z || Math.max(from, to) <= z) continue;
      const key = Math.min(a, b) * p.length + Math.max(a, b);
      const prior = parts.get(key);
      part ??= prior ?? { edges: new Set<number>(), box: new Box2() };
      if (prior && prior !== part) {
        part.box.union(prior.box);
        for (const k of prior.edges) {
          parts.set(k, part);
          part.edges.add(k);
        }
      } else if (!prior) {
        const f = (z - from) / (to - from);
        const at = (d: number) =>
          p[3 * a + d] + f * (p[3 * b + d] - p[3 * a + d]);
        part.box.expandByPoint(new Vector2(at(0), at(1)));
        part.edges.add(key);
        parts.set(key, part);
      }
    }
  }
  return Array.from(new Set(parts.values()), (s) => s.box);
}

function profile(mesh: IStripMesh, z: number, unit: number) {
  const boxes = jumpContours(mesh, z);
  const back = boxes.filter((b) => b.min.y < -10 * unit);
  const legs = boxes
    .filter(
      (b) =>
        b.max.y > 6 * unit && b.min.y > -8 * unit && b.max.x - b.min.x > unit,
    )
    .sort((a, b) => a.min.x - b.min.x);
  if (
    back.length !== 1 ||
    back[0].min.x >= 0 ||
    back[0].max.x <= 0 ||
    legs.length !== 2 ||
    legs[0].max.x >= legs[1].min.x ||
    legs[0].min.x + legs[0].max.x >= 0 ||
    legs[1].min.x + legs[1].max.x <= 0 ||
    legs.some((b) => b.max.y <= back[0].max.y)
  )
    return;
  return { z, legs, plume: back[0] };
}

type Profile = NonNullable<ReturnType<typeof profile>>;
const midX = (b: Box2) => (b.min.x + b.max.x) / 2;
const center = (p: Profile) => (midX(p.legs[0]) + midX(p.legs[1])) / 2;

/** Sample the toe tips, rising heel, widest sole, ankle, knee guard,
 * knee and thigh. Only accept this pose if both complete footprints
 * are present in front of the same broad support at every height. */
export function jumpCuts(
  mesh: IStripMesh,
  rows: readonly (readonly ISectionCut[])[],
): ReadonlyMap<ISectionCut, ISectionCut> | undefined {
  const [{ lo, hi }] = mesh.shells;
  const unit = hi[2] / 100;
  const levels = [9.5, 16, 19.5, 24, 35, 38, 48].map((percent) =>
    profile(mesh, percent * unit, unit),
  );
  if (!levels.every((p) => p !== undefined)) return;
  const [toe, heel, sole, ankle, guard, knee, thigh] = levels;
  const wall = (thigh.legs[0].max.x + thigh.legs[1].min.x) / 2;
  const front = Math.max(thigh.plume.max.y, knee.plume.max.y) + unit / 2;
  const drift = (center(thigh) - center(heel)) / (thigh.z - heel.z);
  const rise = (i: number) => knee.legs[i].min.y - ankle.legs[i].min.y;
  // Follow the shared calf incline with a fifth of its clearance for
  // knee armor. Adjacent bands overlap so no thin slice survives a cascade.
  const slope = (0.8 * (rise(0) + rise(1))) / (2 * (knee.z - ankle.z));
  if (
    slope <= 0 ||
    thigh.legs.some((b) => b.min.y <= front) ||
    guard.legs.some((b) => b.min.y <= guard.plume.max.y)
  )
    return;
  const proposed = new Map<ISectionCut, ISectionCut>();
  for (const [i, [hip, shin, foot]] of rows.entries()) {
    const inner = (samples: Profile[]) =>
      i
        ? Math.min(...samples.map((p) => p.legs[i].min.x)) - 0.75 * unit
        : Math.max(...samples.map((p) => p.legs[i].max.x)) + 0.75 * unit;
    const shoe = (toe.legs[i].min.y - heel.legs[i].min.y) / (heel.z - toe.z);
    if (shoe <= 0 || rise(i) <= 0) return;
    const edge =
      Math.min(
        ...[toe, heel].map(
          (p) => p.legs[i].min.y + shoe * p.z + drift * midX(p.legs[i]),
        ),
      ) -
      4 * unit;
    const rear = ankle.legs[i].min.y;
    const band = (x: number, y: number, bottom: number, top: number) => ({
      lo: [i ? x : lo[0], y, bottom] as const,
      hi: [i ? hi[0] : x, hi[1], top] as const,
    });
    const angled = (offset: number, k: number, b = 0) => {
      const d = Math.hypot(1, k, b);
      return {
        normal: [b / d, 1 / d, k / d] as const,
        point: [0, offset, 0] as const,
      };
    };
    const leg: ISectionCut = {
      ...hip,
      plane: { point: [0, 0, knee.z - unit], normal: [0, 0, 1] },
      bounds: band(wall, front, 0, thigh.z),
    };
    const calf: ISectionCut = {
      ...shin,
      plane: angled(rear - slope * ankle.z - 1.5 * unit, -slope),
      bounds: band(
        inner([ankle, guard, knee]),
        -4 * unit,
        ankle.z - 1.5 * unit,
        knee.z,
      ),
    };
    const boot: ISectionCut = {
      ...foot,
      plane: angled(edge, shoe, drift),
      bounds: band(
        inner([toe, heel, sole, ankle]),
        rear - 3.25 * unit,
        toe.z - 2 * unit,
        ankle.z,
      ),
    };
    proposed.set(hip, leg);
    proposed.set(shin, calf);
    proposed.set(foot, boot);
  }
  return proposed;
}
