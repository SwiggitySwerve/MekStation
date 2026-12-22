/**
 * On a stepped flank battery the lower guns slope down through the waist.
 * Board simplification leaves enough of each shaft to guide a preview,
 * without reliably preserving the lip or the exact studio support depth.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { ISeatScene, ISeatView } from './seatProjection';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { sleeve } from './lightCannons';
import { distance, HEEL_INSET, makeSeat, patches, type IChoice } from './seats';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];

function order(roots: readonly IRemoval[]) {
  const sorted = roots.toSorted((a, b) => b.center[2] - a.center[2]);
  // Always lead with the two upper sockets, then the next two, then the
  // waist row. Shell order changes during decimation.
  const rows = [sorted.slice(0, 2), sorted.slice(2, 4), sorted.slice(4)];
  return rows.flatMap((row) =>
    row.sort((a, b) => Math.abs(b.center[0]) - Math.abs(a.center[0])),
  );
}

function steppedRows(roots: readonly IRemoval[]) {
  if (
    roots.length !== 8 ||
    roots.some(
      (r) =>
        r.rear ||
        r.kind !== 'shell' ||
        r.openings ||
        r.capTriangles ||
        r.stockPiece ||
        r.sleeveWells,
    )
  )
    return false;
  const ranked = order(roots);
  const unit = Math.min(...roots.map((r) => r.width));
  if (
    !(unit > 0) ||
    ranked[1].center[2] - ranked[2].center[2] < unit ||
    ranked[3].center[2] - ranked[4].center[2] < 2 * unit ||
    ranked.slice(0, 4).some((r) => r.waistTriangles) ||
    ranked.slice(4).filter((r) => r.waistTriangles).length !== 3
  )
    return false;
  return ranked.every((r, i) => {
    if (i === 0 || i === 2 || i === 4) return true;
    const previous = ranked[i - 1].center;
    const step = Math.abs(previous[0] - r.center[0]);
    return (
      step > 0.8 * unit &&
      step < 1.25 * unit &&
      Math.abs(previous[2] - r.center[2]) < unit / 5
    );
  });
}

/** Sample the original board triangles in the proposed studio frame.
 * A single surviving lip vertex cannot establish a bore. Require the cap
 * depth, two full shaft sections, the center near the heel and a separate
 * support ray against this mesh's own armor. */
function boardFit(
  mesh: IStripMesh,
  height: number,
  root: IRemoval,
  axis: IBarrelAxis,
) {
  const body = sleeve(
    mesh,
    {
      ...root,
      // The cut receipt includes a separate, already verified lower tip.
      removedTriangles: root.removedTriangles - (root.waistTriangles ?? 0),
    },
    height,
  );
  if (!body) return;
  const faces = barrelFaces(mesh, body, 1);
  const { frame, width, height: rise, reach } = axis;
  const forward = new Vector3(...frame.forward);
  const up = new Vector3(...frame.up);
  const right = forward.clone().cross(up);
  const middle = new Vector3(...frame.origin);
  const front = middle.dot(forward);
  const span = Math.min(width, rise);
  const end = faces
    .flat()
    .reduce((best, p) => Math.max(best, p.dot(forward)), -Infinity);
  if (
    !(
      span > 0 &&
      reach > span &&
      forward.y > 0 &&
      Math.abs(front - end) < span * 0.1
    )
  )
    return;
  for (const fraction of [0.25, 0.4, 0.75]) {
    const cut = section(faces, forward, front - fraction * reach, right, up);
    if (
      !cut ||
      Math.hypot(cut.x - middle.dot(right), cut.z - middle.dot(up)) >
        span * 0.18
    )
      return;
    // A coarse rear section can taper into the backing plate. Only
    // the full-width forward sections establish the diameter.
    if (
      fraction < 0.5 &&
      (Math.abs(cut.width - width) > width * 0.2 ||
        Math.abs(cut.height - rise) > rise * 0.2)
    )
      return;
  }
  const fit = seatedBarrel(
    mesh,
    body,
    faces,
    { middle, forward, right, up, width, height: rise },
    middle,
  );
  if (fit && Math.abs(fit.reach - reach) < span * 0.3) return fit;
}

interface IFlankPair {
  readonly studio: IRemoval;
  readonly board: IRemoval;
}

/** This unlabeled print has two more stock guns per side than sleeves.
 * Do not count the extra guns, or any estimated axis, as new evidence. */
export function pairedFlankBattery(
  board: IStripResult['surfaces'],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReadonlyMap<IRemoval, IFlankPair> | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    pairs.size < 16
  )
    return;
  const linked = [...pairs].filter(([lo]) => sides.includes(lo.location));
  for (const location of sides) {
    const guns = status.weapons.filter((w) => w.location === location);
    if (
      guns.length !== 10 ||
      guns.some(
        (w, i) =>
          w.isRearMounted !== false ||
          w.style !== (i < 2 ? 'pulse.s1' : 'machine-gun.s1'),
      )
    )
      return;
    const local = linked.filter(([lo]) => lo.location === location);
    if (
      !steppedRows(local.map(([lo]) => lo)) ||
      !steppedRows(local.map(([, hi]) => hi))
    )
      return;
  }
  const height = galleryBounds(board).height;
  const mesh = stripMesh(board, G.Upper);
  const result = new Map<IRemoval, IFlankPair>();
  for (const [lo, hi] of linked) {
    if (!hi.axis || lo.location !== hi.location || pairedBarrel(lo, hi)) return;
    const fit = boardFit(mesh, height, lo, hi.axis);
    if (!fit) return;
    result.set(lo, {
      studio: { ...hi, axis: undefined, flankEstimate: hi.axis },
      board: { ...lo, axis: undefined, flankEstimate: fit },
    });
  }
  return result;
}

/** Measure the local shoulder normal without borrowing the bore of a gun
 * underneath it. Both meshes must support the same slope across the plug.
 * Keep half the buried heel in reserve for coarse or uneven triangles. */
function shoulderGrade(
  view: ISeatView,
  { sample, scale }: IChoice,
  reference?: ISeatHardpoint,
) {
  const { pixel, at, section, group } = sample;
  const lower = view.samples[pixel + view.width];
  const upper = view.samples[pixel - view.width];
  if (!lower || !upper) return;
  const measured = ((lower.at[1] - upper.at[1]) * view.density) / 2;
  const grade = reference ? reference.launcherGrade : measured;
  if (!(measured > 0 && measured <= 1) || !grade) return;
  const radius = Math.max(1, Math.floor(scale * view.density));
  for (let j = -radius; j <= radius; j++) {
    for (let i = -radius; i <= radius; i++) {
      const p = view.samples[pixel + i + j * view.width];
      if (!p || p.section !== section || p.group !== group) return;
      const depth = p.at[1] - at[1] + grade * (p.at[2] - at[2]);
      if (Math.abs(depth) > (HEEL_INSET * scale) / 2) return;
    }
  }
  return grade;
}

export function seatFlankBattery(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): boolean {
  if (roots.length !== 8 || roots.some((r) => !r.flankEstimate)) return false;
  const fitted: ISeatHardpoint[] = [];
  const nextId = () =>
    seat.id + (fitted.length ? '-' + (fitted.length + 1) : '');
  for (const root of order(roots)) {
    const { frame, reach, width, height } = root.flankEstimate!;
    const at = applyFrame(frame, [0, -reach, 0]);
    const view = scene.along(frame, true);
    const span = Math.min(width, height);
    const sample = view.visible
      .get(seat.location)
      ?.find(
        (p) =>
          p.group === seat.group &&
          p.section === seat.section &&
          p.incidence > 0.5 &&
          distance(p.at, at) < span / 4,
      );
    if (
      !sample ||
      distance(root.center, at) > Math.min(root.width, root.height) / 2
    )
      return false;
    const scale = Math.min(scene.height / 50, span / 2);
    const own = makeSeat(
      {
        sample: { ...sample, at },
        score: 0,
        forward: frame.forward,
        up: frame.up,
        scale,
      },
      nextId(),
    );
    fitted.push({
      ...own,
      barrelFit: {
        width: width / scale,
        height: height / scale,
        front: HEEL_INSET + reach / scale,
        estimated: true,
      },
    });
  }
  // The two unaccounted stock weapons need independent visible patches
  // above the bank. Never borrow a printed bore for these spare mounts.
  const width = Math.min(...roots.map((r) => r.width));
  const top = Math.max(...roots.map((r) => r.center[2]));
  const mean = roots.reduce((sum, r) => sum + r.center[0], 0) / roots.length;
  const view = scene.along(scene.view(false), true);
  for (const side of [1, -1]) {
    const id = nextId();
    const prior = reference.find((s) => s.id === id);
    const x = mean + Math.sign(mean) * side * width * 0.65;
    const z = top + width * 1.25;
    let best: IChoice | undefined;
    for (const p of patches(
      view,
      scene,
      seat.location,
      [],
      [...result.filter((s) => s !== seat), ...fitted],
      prior,
    )) {
      const { at, section, group } = p.sample;
      const gap = Math.hypot(at[0] - x, at[2] - z);
      if (gap > width / 2 || section !== seat.section || group !== seat.group)
        continue;
      const score = p.score - (10 * gap) / width;
      if (!best || score > best.score)
        best = { ...p, score, scale: Math.min(p.scale, width * 0.4) };
    }
    if (!best) return false;
    const own = makeSeat(best, id);
    const launcherGrade = shoulderGrade(view, best, prior);
    fitted.push(launcherGrade ? { ...own, launcherGrade } : own);
  }
  result[result.indexOf(seat)] = fitted[0];
  result.push(...fitted.slice(1));
  return true;
}
