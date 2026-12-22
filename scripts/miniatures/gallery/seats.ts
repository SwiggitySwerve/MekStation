/**
 * Fit each weapon plug to a broad, exposed patch on its own moving section.
 * These measurements produce review candidates, never release approvals.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type {
  ISectionCut,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { rackShape } from '@/components/gameplay/miniatureAssets/weapons/racks';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing as Facing,
  HEEL_INSET,
  SectionCutMode,
  SeatRole,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import {
  getLocationAbbreviation,
  getLocationsForConfig,
  hasRearArmor,
  isLegLocation,
  isArmLocation,
} from '@/types/construction/mechConfigHelpers';

import type { IGalleryGeometry, IRemoval } from './types';

import { matchedChestPlate } from './chestSeats';
import { aheadOfRail, belowRoofFixture } from './ornamentSeats';
import { quadFlankClearance } from './quadFlankClearance';
import {
  seatScene,
  type ISeatScene,
  type ISeatSample,
  type ISeatView,
} from './seatProjection';

export interface IChoice {
  readonly score: number;
  readonly sample: ISeatSample;
  readonly scale: number;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
}

// Leave room for a full rack or several smaller weapons sharing the plug.
const RADIUS = rackShape({ variant: 'lrm', size: 2, rating: 15 }).w / 2;
export { HEEL_INSET };

export function seatContact(seat: ISeatHardpoint): FrameVec3 {
  return applyFrame(seat.anchor.rest, [0, HEEL_INSET, 0]);
}

/** Grow a patch in eight directions. A gap, visor, step in depth or a
 * different cut marks the usable limit of this piece of armor. */
function patchRadius(
  view: ISeatView,
  point: ISeatSample,
  limit: number,
): number {
  const { depth, samples, width, density } = view;
  const i = point.pixel;
  const steps = Math.ceil(limit * density);
  for (let n = 1; n <= steps; n++) {
    for (const stride of [
      1,
      -1,
      width,
      -width,
      width - 1,
      width + 1,
      1 - width,
      -width - 1,
    ]) {
      const k = i + n * stride;
      if (
        samples[k]?.section !== point.section ||
        Math.abs(depth[k] - depth[i]) > limit * 0.54
      )
        return (n - 0.5) / density;
    }
  }
  return limit;
}

/** Prefer the stock attachment footprint, provided a contact actually
 * survives there. Its diameter is useful even when a raised rim breaks
 * up a flat patch. Coordinates alone never create a seat. */
function collarAt(p: FrameVec3, roots: readonly IRemoval[], unit: number) {
  let score = 0,
    radius = 0;
  for (const root of roots) {
    const [x, y, z] = root.center;
    const d = Math.hypot(p[0] - x, p[1] - y, p[2] - z);
    const r = Math.min(root.width, root.height) * 0.5;
    const priority = 10 * (1 - d / Math.max(unit, r));
    if (priority > score) {
      score = priority;
      radius = r;
    }
  }
  return { score, radius };
}

/** Depth varies at a new mesh resolution. A shoulder that moves back a
 * few units is still preferable to a sudden jump to the wrist. */
function registrationScore(
  at: FrameVec3,
  target: FrameVec3,
  unit: number,
): number {
  const across = Math.hypot(at[0] - target[0], at[2] - target[2]);
  const depth = Math.abs(at[1] - target[1]);
  return Math.max(0, 10 - (2 * across + 0.5 * depth) / unit);
}

export function* patches(
  view: ISeatView,
  scene: ISeatScene,
  location: L,
  removals: readonly IRemoval[],
  placed: readonly ISeatHardpoint[],
  reference?: ISeatHardpoint,
): Generator<IChoice> {
  const points = view.visible.get(location);
  if (!points?.length) return;
  const { geometry, bottom, height } = scene;
  const arm = isArmLocation(location);
  const leg = legChainsForConfiguration(geometry.configuration).find(
    (l) => l.location === location,
  );
  const head = location === L.HEAD;
  const hull = scene.hull && hasRearArmor(location) ? scene.hull : undefined;
  const waist = hull ? (hull.hip - bottom) / height : geometry.waist / 100;
  const target = head
    ? geometry.cockpit[2] / 100
    : leg
      ? waist * 0.41
      : waist +
        (1 - waist) * (arm ? 0.2 : location === L.CENTER_TORSO ? 0.35 : 0.57);
  const center = points.reduce((n, s) => n + s.at[0], 0) / points.length;
  const unit = height / 50;
  const radius = RADIUS * unit * (head ? 0.54 : leg ? 0.78 : arm ? 1.16 : 1.08);
  // The rear plug on a box launcher is narrower than its front. A
  // narrow contact lip should not shrink the whole rack to lip width.
  const minimum = radius * (leg ? 0.5 : head ? 0.68 : arm ? 0.72 : 0.8);
  const rear = view.forward[1] < 0;
  const roots = removals.filter(
    (r) => r.location === location && r.rear === rear,
  );
  // Looking straight ahead can expose the face of a tall rear turret
  // over a low hull. Prefer armor on the requested end of the body,
  // unless a printed socket or a studio contact identifies the mount.
  const preferFacing = hull && !roots.length && !reference;
  // The neck plane can move within its bounds to miss a mesh seam at
  // either detail level. Aim an unmarked rear plug one unit below that
  // band so its center can still move within the registration tolerance.
  // Keep a measured collar or previous contact as the stronger guide.
  const neck =
    rear && location === L.CENTER_TORSO && !roots.length && !reference
      ? scene.cuts.find(
          (c) =>
            c.section === S.HEAD &&
            c.group === points[0].group &&
            c.plane.normal[2] > 0,
        )?.bounds
      : undefined;
  const targetHeight =
    neck && points.some((p) => inBounds(...p.at, neck))
      ? Math.min(height * target, neck.lo[2] - bottom - unit)
      : height * target;
  const neighbors = placed.filter((s) => (s.facing === Facing.REAR) === rear);
  // The coarse mesh may move a plate slightly in depth. Keep the same
  // footprint when possible, but always remeasure contact on this mesh.
  const ref = reference?.anchor.rest;
  const contact = reference && seatContact(reference);
  for (const point of points) {
    const { section, at } = point;
    const collar = collarAt(at, roots, unit);
    const match =
      contact && reference?.section === section
        ? registrationScore(at, contact, unit)
        : 0;
    if (
      at[0] * view.forward[0] < 0 ||
      ((section === S.LEFT_HAND || section === S.RIGHT_HAND) &&
        !collar.score &&
        !match) ||
      section === leg?.foot
    )
      continue;
    const x = at[0],
      z = at[2];
    let room = radius;
    for (const seat of neighbors) {
      const { origin, scale } = seat.anchor.rest;
      room = Math.min(
        room,
        Math.hypot(origin[0] - x, origin[2] - z) - RADIUS * scale - unit * 0.18,
      );
    }
    if (room < radius * 0.35) continue;
    const patch = patchRadius(view, point, room);
    const scale = Math.min(
      room / RADIUS,
      match && ref
        ? ref.scale
        : Math.max(patch, minimum, collar.radius / 0.7) / RADIUS,
    );
    const preferred =
      section === leg?.shin ||
      section === S.LEFT_FOREARM ||
      section === S.RIGHT_FOREARM;
    const setback = preferFacing ? Math.max(0, -at[1] * view.forward[1]) : 0;
    const score =
      (3 * patch) / radius +
      point.incidence +
      Number(preferred) * 1.7 -
      Math.abs(z - bottom - targetHeight) / (height * 0.082) -
      (Math.abs(x - center) + setback) / (height * 0.061) +
      // A verified studio offset can already have moved a blocked bore
      // off the socket center. Use the print as a tie-breaker on board.
      collar.score * (ref ? 0.15 : 1) +
      match;
    yield { score, sample: point, scale, forward: view.forward, up: view.up };
  }
}

function primarySeatId(location: L, facing: Facing) {
  return getLocationAbbreviation(location).toLowerCase() + '-' + facing;
}

export function makeSeat(choice: IChoice, seatId?: string): ISeatHardpoint {
  const {
    sample: { section, location, at, group },
    forward,
    up,
    scale,
  } = choice;
  const facing = forward[1] > 0 ? Facing.FRONT : Facing.REAR;
  const id = seatId ?? primarySeatId(location, facing);
  // Bury the heel in the armor, while the front of a shared bracket
  // stands proud. All of this hardware follows the contacted pose group.
  const inset = HEEL_INSET * scale;
  const origin: FrameVec3 = [
    at[0] - forward[0] * inset,
    at[1] - forward[1] * inset,
    at[2] - forward[2] * inset,
  ];
  return {
    id,
    location,
    section,
    facing,
    group,
    role: SeatRole.PRIMARY,
    customOnly: true,
    collarFront: 1,
    anchor: {
      kind: HardpointAnchorKind.SEAT,
      seatId: id,
      rest: { origin, forward, up, scale },
    },
  };
}

/** One front seat per location plus conventional or recorded rear mounts. */
export function galleryFacings(
  location: L,
  rearLocations?: readonly L[],
): readonly boolean[] {
  return hasRearArmor(location) || rearLocations?.includes(location)
    ? [false, true]
    : [false];
}

function withinFootprint(reference: ISeatHardpoint, margin = 0) {
  const prior = reference.anchor.rest;
  const contact = seatContact(reference);
  return (choice: IChoice) =>
    choice.sample.section === reference.section &&
    choice.sample.group === reference.group &&
    choice.scale === prior.scale &&
    distance(choice.sample.at, contact) <= prior.scale + margin;
}

export function fitGallerySeats(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  removals: readonly IRemoval[],
  referenceSeats: readonly ISeatHardpoint[] = [],
): ISeatHardpoint[] {
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return [];
  const seats: ISeatHardpoint[] = [];
  for (const location of getLocationsForConfig(geometry.configuration)) {
    for (const rear of galleryFacings(location, geometry.rearLocations)) {
      // Stock order may put a secondary socket first in the studio table.
      // Match the physical ID before placing the other sockets around it.
      const id = primarySeatId(location, rear ? Facing.REAR : Facing.FRONT);
      const reference = referenceSeats.find((s) => s.id === id);
      let winner: IChoice | undefined;
      const inspect = (view: ISeatView, collar?: IRemoval) => {
        const candidates = patches(
          view,
          scene,
          location,
          removals,
          seats,
          reference,
        );
        for (const candidate of candidates) {
          if (collar && !collarAt(candidate.sample.at, [collar], 0).score)
            continue;
          if (!winner || candidate.score > winner.score) winner = candidate;
        }
      };
      const prior = reference?.anchor.rest;
      // A hanging forearm can hide its own collar in the front view.
      // Only aim down its bore if armor survives within the actual rim.
      const roots =
        !prior && !rear && isArmLocation(location)
          ? removals.filter((r) => r.location === location && !r.rear)
          : [];
      const axis = roots.length === 1 ? roots[0].axis?.frame : undefined;
      if (axis && axis.forward[1] > 0 && -axis.forward[2] > axis.forward[1])
        inspect(scene.along(axis), roots[0]);
      const elevation = scene.hull?.elevation(location, rear);
      const unmarked =
        elevation &&
        !removals.some((r) => r.location === location && r.rear === rear);
      const flank =
        unmarked && !rear
          ? quadFlankClearance(surfaces, elevation, prior)
          : undefined;
      const projection = flank?.projection ?? prior;
      if (!winner)
        inspect(projection ? scene.along(projection) : scene.view(rear));
      if (!prior && unmarked) inspect(scene.view(rear, 0, elevation));
      if (reference && prior) {
        // The coarser neck, limb or socket boundary can fall between
        // projection samples. Look for real backing inside the original
        // footprint before letting the weapon drift to a larger patch.
        const fits = withinFootprint(reference);
        if (!winner || !fits(winner)) {
          let aligned: IChoice | undefined;
          const fine = scene.along(projection ?? prior, true);
          const near = withinFootprint(reference, 1 / fine.density);
          let nearby = false;
          const align = (view: ISeatView) => {
            for (const candidate of patches(
              view,
              scene,
              location,
              removals,
              seats,
              reference,
            )) {
              if (!nearby && near(candidate)) nearby = true;
              if (
                fits(candidate) &&
                (!aligned || candidate.score > aligned.score)
              )
                aligned = candidate;
            }
          };
          align(fine);
          // A neck cut can leave less than one fine pixel of common
          // armor. Search it more closely without enlarging the footprint.
          if (
            !aligned &&
            nearby &&
            location === L.HEAD &&
            !removals.some((r) => r.location === location && r.rear === rear)
          )
            align(scene.resample(fine));
          if (aligned) winner = aligned;
          else if (prior.forward[0] || prior.forward[2])
            inspect(scene.view(rear));
        }
      }
      // If a front leg hides the hind leg, try a shallow outward bore.
      // If even that is hidden, leave the missing mount for review.
      if (!winner && isLegLocation(location)) {
        inspect(scene.view(rear, -Math.PI / 6));
        inspect(scene.view(rear, Math.PI / 6));
      } else if (!winner && rear && location === L.HEAD) {
        // A low cockpit can be shielded by the taller center torso.
        // A diagonal bore still points aft and must pass the same checks.
        inspect(scene.view(rear, -Math.PI / 4));
        inspect(scene.view(rear, Math.PI / 4));
        // Broad shoulders can block both corners. Check over the top
        // while retaining at least as much rearward as upward travel.
        if (!winner) inspect(scene.view(rear, 0, Math.PI / 4));
      }
      if (winner && !rear && !reference)
        winner = belowRoofFixture(winner, scene, removals, () =>
          patches(scene.view(false), scene, location, removals, seats),
        );
      if (winner && !rear && !reference && !removals.length)
        winner = aheadOfRail(winner, scene, RADIUS, (view) =>
          patches(view, scene, location, removals, seats),
        );
      if (winner) seats.push(makeSeat(flank?.aim(winner) ?? winner));
    }
  }
  if (!geometry.rigid && !referenceSeats.length) {
    const front = (side: L) =>
      seats.find((s) => s.location === side && s.facing === Facing.FRONT);
    const left = front(L.LEFT_TORSO),
      right = front(L.RIGHT_TORSO);
    if (left && right) {
      const plate = matchedChestPlate(
        surfaces,
        removals,
        seatContact(left),
        seatContact(right),
        (side) =>
          patches(
            scene.view(false),
            scene,
            side,
            removals,
            seats.filter((s) => s !== front(side)),
          ),
      );
      if (plate)
        seats[seats.indexOf(front(plate.sample.location)!)] = makeSeat(plate);
    }
  }
  return seats;
}

export function distance(a: FrameVec3, b: FrameVec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Offer distinct contact patches to the independent clearance check.
 * The first fit can miss a neighboring limb along an off-axis muzzle ray.
 * A low arm can have several plausible contacts in the same leg's sweep.
 * Search beyond those neighbors. The verifier stops at the first clear
 * placement after checking each affected loadout and torso twist. */
export function alternativeGallerySeats(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  removals: readonly IRemoval[],
  placed: readonly ISeatHardpoint[],
  seatId: string,
  limit = 16,
  referenceSeats: readonly ISeatHardpoint[] = [],
): ISeatHardpoint[] {
  const seat = placed.find((s) => s.id === seatId);
  if (!seat || !(limit > 0)) return [];
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return [];
  const {
    location,
    anchor: { rest },
  } = seat;
  const neighbors = placed.filter((s) => s.id !== seatId);
  const rear = seat.facing === Facing.REAR;
  const unit = scene.height / 50;
  const alternatives: ISeatHardpoint[] = [];
  // A secondary gun beside a launcher can clip a nearby lip even on the
  // first mesh. Try adjacent contacts inside the same trimmed socket before
  // a broad search can carry it up onto the launcher's shoulder.
  const priorSeat = referenceSeats.find((s) => s.id === seatId);
  const socket =
    !priorSeat &&
    neighbors.some((s) => s.location === location && s.facing === seat.facing)
      ? removals.find(
          (r) =>
            r.kind === 'trim' &&
            r.location === location &&
            r.rear === rear &&
            collarAt(seatContact(seat), [r], 0).score > 0,
        )
      : undefined;
  const reference = priorSeat ?? (socket && seat);
  if (reference) {
    const prior = reference.anchor.rest;
    const local = patches(
      scene.along(prior),
      scene,
      location,
      removals,
      neighbors,
      reference,
    );
    const nearby = Array.from(local)
      .filter(withinFootprint(reference))
      .filter((c) => !socket || collarAt(c.sample.at, [socket], 0).score > 0)
      .map((c) => makeSeat(c, seatId))
      .filter((s) => distance(s.anchor.rest.origin, rest.origin) > 0);
    const offset = (s: ISeatHardpoint) =>
      distance(s.anchor.rest.origin, prior.origin);
    nearby.sort((a, b) => offset(a) - offset(b));
    alternatives.push(...nearby.slice(0, Math.min(4, limit)));
    if (alternatives.length >= limit) return alternatives;
  }
  const views = [scene.view(rear)];
  const elevation = scene.hull?.elevation(location, rear);
  if (elevation) views.push(scene.view(rear, 0, elevation));
  if (isLegLocation(location) || isArmLocation(location))
    views.push(
      scene.view(rear, ((Math.sign(rest.origin[0]) || 1) * Math.PI) / 6),
    );
  else if (rear && location === L.HEAD)
    views.push(
      scene.view(true, -Math.PI / 4),
      scene.view(true, Math.PI / 4),
      scene.view(true, 0, Math.PI / 4),
    );
  const choices = views.flatMap((view) =>
    Array.from(patches(view, scene, location, removals, neighbors), (p) => ({
      ...p,
      score:
        p.score -
        (0.12 * distance(p.sample.at, rest.origin)) / unit -
        Math.abs(p.forward[0] - rest.forward[0]),
    })),
  );
  // With a separate hand on a folded weapon arm, a broad side patch can
  // outrank a usable forward cuff. Test those front contacts for clearance
  // before yawing an unmarked gun away from its target.
  const cuff = () => {
    if (
      reference ||
      rear ||
      (seat.section !== S.RIGHT_FOREARM && seat.section !== S.LEFT_FOREARM) ||
      removals.some((r) => r.location === location && !r.rear)
    )
      return false;
    const hand = seat.section === S.RIGHT_FOREARM ? S.RIGHT_HAND : S.LEFT_HAND;
    const box = (id: S) =>
      cuts.find(
        (c) => c.section === id && c.mode === SectionCutMode.REMOVE_SHELLS,
      )?.bounds;
    const wrist = box(hand);
    return wrist && wrist.lo[1] === box(seat.section)?.hi[1];
  };
  const folded = cuff();
  const straight = (p: IChoice) =>
    Number(p.sample.section === seat.section && p.forward[1] === 1);
  choices.sort(
    (a, b) => (folded ? straight(b) - straight(a) : 0) || b.score - a.score,
  );
  // Adjacent retries exclude only duplicate positions. Keep the spacing
  // of the wider search independent so it still covers the same armor.
  const adjacent = alternatives.map((s) => s.anchor.rest.origin);
  const tried = [rest.origin];
  // Try separate armor patches first. On a tiny lip there may be only
  // two contacts, where shifting a small plug by one pixel clears a bore.
  for (const separation of [unit * 0.9, rest.scale * 0.75]) {
    for (const choice of choices) {
      const replacement = makeSeat(choice, seat.id);
      const p = replacement.anchor.rest.origin;
      if (tried.some((old) => distance(old, p) < separation)) continue;
      tried.push(p);
      if (adjacent.some((old) => distance(old, p) === 0)) continue;
      alternatives.push(replacement);
      if (alternatives.length >= limit) return alternatives;
    }
  }
  return alternatives;
}
