/**
 * A pair of printed barrels can have distinct contact patches on one arm.
 * Keep those plugs independent so a twin fit needn't halve both weapons.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IGalleryGeometry, IRemoval } from './types';

import { fitBarrels, matchesBarrel } from './barrels';
import { seatBeltGuns } from './beltSeats';
import { addRackNeighbors } from './deepRacks';
import { seatDiagonalBank } from './diagonalBank';
import { seatTorsoArray } from './diamondSeats';
import { seatFlankBattery } from './flankBattery';
import { sharesCasting } from './gunCluster';
import { seatQuadArrays } from './quadArrays';
import { crownMounts } from './quadCrownFit';
import { measuredSeat } from './registration';
import { seatScene, type ISeatScene } from './seatProjection';
import { patches, makeSeat, seatContact, type IChoice } from './seats';
import { seatTurnedBays } from './turnedBaySeats';
import { seatVictorLasers } from './victorArmFit';

const distance = (point: FrameVec3, root: IRemoval) =>
  Math.hypot(...point.map((v, i) => v - root.center[i]));

/** A compact two-by-two battery may lose its recesses on the board mesh.
 * Require four distinct, equally sized shell envelopes on the same facing.
 * Depth can step between rows, but not within a row. This proves spacing
 * only. No neighboring barrel supplies another one's firing direction. */
function rectangularBank(root: IRemoval, paired: readonly IRemoval[]) {
  const shape = root.envelope;
  if (
    !shape ||
    shape.twin ||
    shape.reach < 2 * Math.max(shape.width, shape.height)
  )
    return false;
  const bank = paired.filter(
    (r) => r.location === root.location && r.rear === root.rear,
  );
  const { width, height, reach } = shape;
  const tolerance = 0.01 * Math.min(width, height);
  if (
    bank.length !== 4 ||
    bank.some(
      (r) =>
        r.kind !== 'shell' ||
        r.openings ||
        r.axis ||
        !r.envelope ||
        r.envelope.twin ||
        Math.abs(r.envelope.width - width) > tolerance ||
        Math.abs(r.envelope.height - height) > tolerance ||
        Math.abs(r.envelope.reach - reach) > reach * 0.02,
    )
  )
    return false;
  bank.sort((a, b) => a.center[2] - b.center[2]);
  const row = (i: number) =>
    bank
      .slice(i, i + 2)
      .sort((a, b) => a.center[0] - b.center[0])
      .map((r) => r.center);
  const [a, b] = row(0),
    [c, d] = row(2);
  return (
    [
      [a, b],
      [c, d],
    ].every(
      ([left, right]) =>
        right[0] - left[0] > width + tolerance &&
        right[0] - left[0] <= width * 2 &&
        Math.abs(right[2] - left[2]) <= tolerance &&
        Math.abs(right[1] - left[1]) <= tolerance,
    ) &&
    [
      [a, c],
      [b, d],
    ].every(
      ([low, high]) =>
        high[2] - low[2] > height + tolerance &&
        high[2] - low[2] <= height * 2 &&
        Math.abs(low[0] - high[0]) <= tolerance &&
        Math.abs(low[1] - high[1]) <= height,
    )
  );
}

/** Two levels can corroborate a shallow plug or regular bank without
 * revealing a bore. Use the footprint for spacing only. */
function narrowProfile(root: IRemoval, bank: boolean) {
  if (root.openings) return;
  if (root.axis) return root.axis;
  const e = root.envelope;
  if (
    root.kind === 'shell' &&
    e &&
    (bank || e.reach <= Math.min(e.width, e.height) / 2)
  )
    return e;
}

/** A second narrow gun need not have room for a second full-size rack.
 * Require exposed backing and room for both independent housings. */
function narrowBore(
  scene: ISeatScene,
  root: IRemoval,
  occupied: readonly ISeatHardpoint[],
  paired: readonly IRemoval[],
  id: string,
): IChoice | undefined {
  const bank =
    rectangularBank(root, paired) ||
    !!crownMounts(paired)?.lower.includes(root);
  const profile = narrowProfile(root, bank);
  if (!profile) return;
  const radius = Math.min(profile.width, profile.height) / 2;
  const neighbors = occupied.filter(
    (s) =>
      s.location === root.location &&
      (s.facing === HardpointFacing.REAR) === root.rear,
  );
  if (!neighbors.length) return;
  const shared: ISeatHardpoint[] = [];
  for (const seat of neighbors) {
    const point = seatContact(seat);
    const other = paired.find(
      (p) =>
        p !== root &&
        narrowProfile(p, bank) &&
        p.location === root.location &&
        p.rear === root.rear &&
        distance(point, p) <= Math.min(p.width, p.height) / 2,
    );
    if (!other) return;
    const size = narrowProfile(other, bank)!;
    const gap = Math.hypot(
      other.center[0] - root.center[0],
      other.center[2] - root.center[2],
    );
    if (gap <= radius + Math.min(size.width, size.height) / 2) {
      if (!root.axis || !other.axis) return;
      shared.push(seat);
    }
  }
  const frame = root.axis?.frame ?? scene.view(root.rear);
  const at = root.axis
    ? applyFrame(root.axis.frame, [0, -profile.reach, 0])
    : root.center;
  const view = scene.along(frame, true);
  let best: IChoice | undefined;
  for (const sample of view.visible.get(root.location) ?? []) {
    if (
      sample.group !== neighbors[0].group ||
      distance(sample.at, root) > Math.min(root.width, root.height) / 2
    )
      continue;
    const shift = Math.hypot(...sample.at.map((v, i) => v - at[i]));
    if (shift > radius / 2 || (best && -shift <= best.score)) continue;
    best = {
      sample,
      score: -shift,
      scale: Math.min(neighbors[0].anchor.rest.scale, radius),
      forward: frame.forward,
      up: frame.up,
    };
  }
  if (best && shared.length) {
    // Only a pair of independently measured parallel bores can share a
    // casting. Use the same physical limit as the subsequent clearance fit.
    const [placed, ...peers] = fitBarrels(paired, [
      makeSeat(best, id),
      ...shared,
    ]);
    if (!peers.every((s) => sharesCasting(placed, s))) return;
  }
  return best;
}

export function addSocketSeats(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  primary: readonly ISeatHardpoint[],
  reference: readonly ISeatHardpoint[] = [],
): ISeatHardpoint[] {
  const result = primary.slice();
  if (paired.length < 2) return result;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return result;
  for (const seat of primary) {
    const rear = seat.facing === HardpointFacing.REAR;
    const roots = paired.filter(
      (r) => r.location === seat.location && r.rear === rear,
    );
    if (roots.length < 2) continue;
    if (seatVictorLasers(scene, roots, seat, result)) continue;
    if (seatBeltGuns(scene, roots, seat, result)) continue;
    if (seatDiagonalBank(scene, roots, seat, result)) continue;
    if (seatQuadArrays(scene, roots, seat, result, reference)) continue;
    if (seatTorsoArray(scene, roots, seat, result, reference)) continue;
    if (seatFlankBattery(scene, roots, seat, result, reference)) continue;
    if (seatTurnedBays(scene, roots, seat, result)) continue;
    // Retain the primary seat for the nearest collar. The same reference
    // order carries across LODs even if their shell indices differ.
    const at = seatContact(seat);
    roots.sort((a, b) => distance(at, a) - distance(at, b));
    roots.shift();
    const view = scene.view(rear);
    let slot = 2;
    while (roots.length) {
      const id = seat.id + '-' + slot;
      // Match the printed shaft before applying its offset saddle on either mesh.
      const prior = reference.find((s) => s.id === id);
      const previous = prior && measuredSeat(prior);
      if (previous) {
        const anchor = seatContact(previous);
        roots.sort((a, b) => distance(anchor, a) - distance(anchor, b));
      }
      const root = roots.shift()!;
      let best: IChoice | undefined;
      for (const p of patches(
        view,
        scene,
        seat.location,
        [root],
        result,
        previous,
      )) {
        if (distance(p.sample.at, root) > Math.min(root.width, root.height) / 2)
          continue;
        if (!best || p.score > best.score) best = p;
      }
      best ??= narrowBore(scene, root, result, paired, id);
      if (!best) continue;
      // A compact battery can leave a shoulder column just outside the
      // coarse pixel that identifies its lip. Keep the same armor section
      // and plug size, sampling the visible backing along its measured bore.
      if (
        root.face &&
        root.openings === 4 &&
        root.face.height > 3 * root.face.width &&
        distance(best.sample.at, root) > 1 / view.density &&
        paired.some(
          (r) =>
            r !== root &&
            r.location === root.location &&
            r.rear === root.rear &&
            r.openings === root.openings &&
            r.face &&
            r.face.height > 3 * r.face.width,
        )
      ) {
        const fine = scene.along(root.face.frame, true);
        for (const sample of fine.visible.get(root.location) ?? []) {
          if (
            sample.group === best.sample.group &&
            sample.section === best.sample.section &&
            distance(sample.at, root) <
              Math.min(1 / fine.density, distance(best.sample.at, root))
          )
            best = { ...best, sample };
        }
      }
      // Both levels measured the same shaft and support. Use the same
      // heel depth even if decimation changed the neighboring patch.
      if (
        previous &&
        root.axis &&
        matchesBarrel(previous, root.axis) &&
        previous.section === best.sample.section &&
        previous.group === best.sample.group
      )
        best = { ...best, scale: previous.anchor.rest.scale };
      result.push(makeSeat(best, id));
      slot++;
    }
  }
  addRackNeighbors(scene, paired, result, reference);
  // Assignment breaks ties in table order. Preserve the IDs, contacts and
  // relative order of other seats. A second corner needs a verified first.
  const ranked = paired
    .filter((r) => r.stockSocketOrder && r.axis && !r.rear)
    .sort((a, b) => a.stockSocketOrder! - b.stockSocketOrder!);
  const placed = new Set<IRemoval['location']>();
  for (const root of ranked) {
    const target = root.stockSocketOrder! - 1;
    if (target && !placed.has(root.location)) continue;
    const slots = result.flatMap((s, i) =>
      s.location === root.location && s.facing === HardpointFacing.FRONT
        ? [i]
        : [],
    );
    const matches = slots.filter(
      (i) =>
        distance(seatContact(result[i]), root) <=
        Math.min(root.width, root.height) / 2,
    );
    if (matches.length !== 1) continue;
    const from = slots.indexOf(matches[0]);
    if (from < target) continue;
    const lead = result[matches[0]];
    for (let i = from; i > target; i--) result[slots[i]] = result[slots[i - 1]];
    result[slots[target]] = lead;
    placed.add(root.location);
  }
  return result;
}
