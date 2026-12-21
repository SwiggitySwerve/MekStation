/**
 * Measure the short sleeve alongside a long welded blade. The casting has
 * no open bore, so the cap gives a seat and an envelope, never a removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IStripMesh } from './stripMesh';

import { barrelFaces, firstHit, section, type IBarrelAxis } from './barrelAxis';
import { uprightSlices } from './shoulderContacts';
import { frontFace, sliceHardware, type ISlicePiece } from './stripCandidates';

const width = (p: ISectionCutBounds) => p.hi[0] - p.lo[0];
const rise = (p: ISectionCutBounds) => p.hi[2] - p.lo[2];
const middle = (p: ISectionCutBounds, i: number) => (p.lo[i] + p.hi[i]) / 2;

function sampleRing(sleeve: ISlicePiece, y: number) {
  const { ring } = sleeve;
  return { sleeve, center: new Vector3(middle(ring, 0), y, middle(ring, 2)) };
}

/** Require a separate outer tube across all three sections. The thin
 * strip running past the fingers belongs to the blade. */
export function bladeSleeve(
  mesh: IStripMesh,
  height: number,
): IBarrelAxis | undefined {
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const tip = mesh.shells[0].hi[1];
  const rings = [];
  for (const t of [0.24, 0.28, 0.32]) {
    const y = tip * t;
    const parts = sliceHardware(mesh, y, 1, eligible)
      .filter((p) => p.lo[0] > height * 0.3)
      .sort((a, b) => b.ring.hi[0] - a.ring.hi[0]);
    const [sleeve, blade] = parts;
    if (
      !blade ||
      sleeve.protected ||
      blade.protected ||
      sleeve.crossings < 6 ||
      blade.hi[1] !== tip ||
      sleeve.hi[1] >= tip / 2 ||
      sleeve.hi[1] <= y + height * 0.03 ||
      blade.lo[2] >= sleeve.lo[2] ||
      rise(blade.ring) < 3 * rise(sleeve.ring)
    )
      return;
    const { ring } = sleeve;
    if (
      width(ring) < height * 0.025 ||
      width(ring) > height * 0.05 ||
      Math.abs(width(ring) - rise(ring)) > width(ring) * 0.15
    )
      return;
    rings.push(sampleRing(sleeve, y));
  }
  const axis = measureSleeve(mesh, height, rings);
  if (axis && axis.frame.forward[2] < -0.2) return axis;
}

/** The extended forearm points mostly along -X. Section it in a quarter-
 * turned copy, then put the frame back into the original model space.
 * Each cut must see a separate, connected fist below the same sealed tube. */
export function extendedSleeve(
  source: IStripMesh,
  height: number,
): IBarrelAxis | undefined {
  const positions = source.positions.slice();
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = source.positions[i + 1];
    positions[i + 1] = -source.positions[i];
  }
  const mesh = { ...source, positions };
  const tip = -source.shells[0].lo[0];
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const rings = [];
  for (const t of [0.895, 0.915, 0.935]) {
    const y = tip * t;
    const [sleeve, palm] = sliceHardware(mesh, y, 1, eligible).sort(
      (a, b) => b.ring.hi[2] - a.ring.hi[2],
    );
    if (
      !palm ||
      sleeve.protected ||
      palm.protected ||
      sleeve.hi[1] !== tip ||
      palm.hi[1] >= tip ||
      sleeve.crossings < 6 ||
      palm.crossings < 6 ||
      palm.ring.hi[2] >= sleeve.ring.lo[2] ||
      rise(palm.ring) < 2 * rise(sleeve.ring) ||
      width(sleeve.ring) < height * 0.025 ||
      width(sleeve.ring) > height * 0.05 ||
      Math.abs(width(sleeve.ring) - rise(sleeve.ring)) >
        width(sleeve.ring) * 0.3
    )
      return;
    rings.push(sampleRing(sleeve, y));
  }
  const axis = measureSleeve(mesh, height, rings);
  if (!axis || Math.abs(axis.frame.forward[2]) > 0.02) return;
  const { origin, forward, up } = axis.frame;
  const undo = ([x, y, z]: FrameVec3): FrameVec3 => [-y, x, z];
  // Only the emitter needs to project beyond this long existing tube.
  return {
    ...axis,
    frame: {
      origin: undo(origin),
      forward: undo(forward),
      up: undo(up),
      scale: 1,
    },
    reach: axis.height,
  };
}

function measureSleeve(
  mesh: IStripMesh,
  height: number,
  rings: readonly ReturnType<typeof sampleRing>[],
): IBarrelAxis | undefined {
  const [{ sleeve, center }, mid, end] = rings;
  if (
    rings.some((r) => r.sleeve.hi[1] !== sleeve.hi[1]) ||
    center.clone().lerp(end.center, 0.5).distanceTo(mid.center) > height / 1000
  )
    return;
  const forward = end.center.clone().sub(center).normalize();
  if (forward.x < 0.2 || forward.y < 0.75) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const candidate = {
    ...sleeve,
    kind: 'trim' as const,
    center: center.toArray(),
    width: width(sleeve.ring),
    height: rise(sleeve.ring),
    reach: sleeve.hi[1] - center.y,
  };
  const faces = barrelFaces(mesh, candidate, 1);
  const slices = rings.map((r) =>
    section(faces, forward, r.center.dot(forward), right, up),
  );
  const sample = slices[1];
  if (
    !sample ||
    slices.some(
      (s) =>
        !s ||
        Math.max(
          Math.abs(s.width - sample.width),
          Math.abs(s.height - sample.height),
          Math.hypot(s.x - sample.x, s.z - sample.z),
        ) >
          sample.width * 0.035,
    )
  )
    return;
  const distance = firstHit(new Ray(center, forward), faces);
  const at = center.clone().addScaledVector(forward, distance);
  if (
    !Number.isFinite(distance) ||
    distance < 2 * sample.width ||
    distance > 4 * sample.width ||
    at.y > sleeve.hi[1] ||
    at.y < sleeve.hi[1] - sample.width * 0.3
  )
    return;
  return {
    frame: {
      origin: at.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
    width: sample.width,
    height: sample.height,
    reach: distance,
  };
}

export interface IBladeTower {
  readonly rim: ISlicePiece;
  readonly inner: number;
  readonly at: readonly [number, number, number];
  readonly width: number;
  readonly height: number;
  readonly relief: number;
}

/** A recessed four-port casting cannot establish a stock twenty-tube
 * match. Measure the whole inset and its surrounding lip for a cover. */
export function bladeTower(
  mesh: IStripMesh,
  eye: ISectionCutBounds,
  height: number,
): IBladeTower | undefined {
  const caps = uprightSlices(mesh)(middle(eye, 2)).filter(
    (p) => p.hi[0] < eye.lo[0],
  );
  const [tower] = caps;
  if (
    caps.length !== 1 ||
    tower.protected ||
    tower.crossings < 4 ||
    width(tower) < height * 0.06 ||
    width(tower) > height * 0.11
  )
    return;
  const x = middle(tower, 0);
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const behind = (y: number) =>
    sliceHardware(mesh, -y, -1, eligible).filter(
      (p) =>
        p.lo[0] > tower.lo[0] &&
        p.hi[0] < tower.hi[0] &&
        p.lo[2] > tower.hi[1] - 3 * width(tower) &&
        p.hi[2] < tower.hi[1],
    );
  const mouths = behind(eye.hi[1] / 2).sort((a, b) => a.lo[2] - b.lo[2]);
  if (mouths.length !== 4) return;
  const pitch = middle(mouths[1], 2) - middle(mouths[0], 2);
  if (
    mouths.some(
      (p, i) =>
        p.protected ||
        p.crossings < 6 ||
        Math.abs(middle(p, 0) - x) > width(tower) * 0.02 ||
        Math.abs(middle(p, 2) - middle(mouths[0], 2) - i * pitch) >
          pitch * 0.05 ||
        Math.abs(p.lo[1] - mouths[0].lo[1]) > pitch * 0.05 ||
        width(p) < pitch * 0.65 ||
        width(p) > pitch * 0.9 ||
        rise(p) < pitch * 0.65 ||
        rise(p) > pitch * 0.9,
    )
  )
    return;
  const rims = behind(eye.hi[1] * 0.85);
  const [rim] = rims;
  if (
    rims.length !== 1 ||
    rim.protected ||
    rim.crossings < 4 ||
    Math.abs(middle(rim, 0) - x) > width(tower) * 0.02 ||
    rise(rim) < width(rim) * 2.5 ||
    rise(rim) > width(rim) * 3.5 ||
    mouths.some((p) => p.lo[2] <= rim.lo[2] || p.hi[2] >= rim.hi[2])
  )
    return;
  const z = middle(rim, 2);
  const base = frontFace(mesh, undefined, x, z, 1);
  if (
    base.triangle === undefined ||
    mesh.protectedFaces.has(base.triangle) ||
    base.depth >= rim.hi[1] ||
    base.depth <= mouths[0].hi[1]
  )
    return;
  const crest = frontFace(mesh, undefined, (tower.lo[0] + rim.lo[0]) / 2, z, 1);
  if (
    crest.triangle === undefined ||
    mesh.protectedFaces.has(crest.triangle) ||
    crest.depth <= rim.hi[1] ||
    crest.depth - base.depth >= width(rim)
  )
    return;
  return {
    rim,
    inner: tower.hi[0],
    at: [x, base.depth, z],
    width: width(rim),
    height: rise(rim),
    relief: crest.depth - base.depth + width(rim) / 20,
  };
}
