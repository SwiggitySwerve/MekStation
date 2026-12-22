/**
 * A shallow, supported launcher insert leaves its casing behind. Reuse
 * that opening for a new missile plate or for an empty armor cover.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  invertFrame,
  rotateDirection,
  type IFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { loopArea } from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  forwardBoreSlope,
  isPodProfile,
  podOffset,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { IGalleryGeometry, IRemoval } from './types';

import { armPodContacts } from './armPodContact';
import { fitCarrierSeats } from './carrierSeats';
import { isNarrowLauncher, type ILauncherOutline } from './launcherOutline';
import { measurePodBay } from './podBay';
import {
  seatScene,
  type ISeatView,
  type ISeatScene,
  type ISeatSample,
} from './seatProjection';
import { HEEL_INSET, patches, seatContact } from './seats';
import { slopedShoulderDepth } from './slopedShoulder';

const distance = (a: FrameVec3, b: FrameVec3) =>
  Math.hypot(...a.map((v, i) => v - b[i]));

function profileArea(points: ILauncherOutline['outline']) {
  return loopArea(
    points.map((_, i) => i),
    (i) => points[i],
  );
}

const rimTolerance = (face: ILauncherOutline) =>
  Math.min(face.width, face.height) * 0.02;

/** On a scalloped lip both extremes can move independently. Check each
 * physical edge in the same plane before comparing corners or bores. */
function alignedRim(low: ILauncherOutline, high: ILauncherOutline) {
  const tolerance = rimTolerance(high);
  const local = invertFrame(high.frame);
  const toHigh = (x: number, z: number) =>
    applyFrame(local, applyFrame(low.frame, [x, 0, z]));
  const outline = low.outline.map(([x, z]) => toHigh(x, z));
  for (const [axis, span] of [
    [0, high.width],
    [2, high.height],
  ] as const) {
    const values = outline.map((p) => p[axis]);
    if (
      Math.abs(Math.min(...values) + span / 2) > tolerance ||
      Math.abs(Math.max(...values) - span / 2) > tolerance
    )
      return;
  }
  // Shared corners must coincide to a tenth of a percent of the short side.
  const common = high.outline.filter(([x, z]) =>
    outline.some((p) => distance(p, [x, 0, z]) <= tolerance / 20),
  );
  return { common, toHigh };
}

function sameRim(low: ILauncherOutline, high: ILauncherOutline): boolean {
  const wells = high.wells;
  if (!low.wells || !wells || !isPodProfile(low) || !isPodProfile(high))
    return false;
  const rim = alignedRim(low, high);
  if (!rim || profileArea(rim.common) <= profileArea(high.outline) / 2)
    return false;
  const { toHigh } = rim;
  // Valid, disjoint wells cannot share a center this close to both.
  return low.wells.every((w) => {
    const at = toHigh(w.x, w.z);
    return wells.some((b) => {
      const radius = Math.min(w.radius, b.radius);
      return (
        Math.abs(w.radius - b.radius) <= radius / 4 &&
        distance(at, [b.x, 0, b.z]) <= radius / 4
      );
    });
  });
}

/** A detached double row can lose a corner, pinching one bore enough to
 * shrink every replacement tube. Require all other corners, a regular
 * studio grid and a corresponding opening on the board for every cell. */
function sameDoubleRow(low: ILauncherOutline, high: ILauncherOutline): boolean {
  const wells = high.wells!;
  const rows = wells.length / 2;
  const pitch = Math.min(high.width, high.height) / 2;
  const rim = alignedRim(low, high);
  if (
    !Number.isInteger(rows) ||
    !rim ||
    high.outline.length !== 8 ||
    rim.common.length < high.outline.length - 1 ||
    Math.abs(profileArea(low.outline) / profileArea(high.outline) - 1) > 0.1 ||
    Math.abs(Math.max(high.width, high.height) - rows * pitch) >
      rimTolerance(high)
  )
    return false;
  const radius = Math.max(...wells.map((w) => w.radius));
  let pinched = 0;
  for (const bore of low.wells!) {
    const center = rim.toHigh(bore.x, bore.z);
    // Each center must be inside the other opening. Both profiles have
    // disjoint wells and equal counts, so this match is one-to-one.
    const cell = wells.find(
      ({ x, z, radius: r }) =>
        distance(center, [x, 0, z]) < Math.min(r / 2, bore.radius * 0.6),
    );
    if (
      !cell ||
      bore.radius < cell.radius * 0.4 ||
      bore.radius > cell.radius * 1.1
    )
      return false;
    if (bore.radius < cell.radius * 0.6 && ++pinched > 1) return false;
    const [u, v] =
      high.width < high.height ? [cell.x, cell.z] : [cell.z, cell.x];
    const row = Math.round(v / pitch + (rows - 1) / 2);
    if (
      row < 0 ||
      row >= rows ||
      cell.radius < 0.95 * radius ||
      Math.hypot(Math.abs(u) - pitch / 2, v - (row - (rows - 1) / 2) * pitch) >
        cell.radius * 0.05
    )
      return false;
  }
  return true;
}

/** A narrow row loses its corners to simplification. A stepped bank can
 * also lose a corner of the carrier behind the openings. Require the
 * complete three-dimensional pattern independently on both prints. */
function sameBank(
  low: ILauncherOutline,
  high: ILauncherOutline,
  detached: boolean,
): boolean {
  if (
    !low.wells ||
    !high.wells ||
    low.projected ||
    high.projected ||
    low.ramp ||
    high.ramp ||
    !isPodProfile(low) ||
    !isPodProfile(high)
  )
    return false;
  const raised = high.wells.some((w) => w.extension);
  const row = (face: ILauncherOutline) =>
    isNarrowLauncher(face.width, face.height, face.wells!.length) &&
    face.wells!.every(
      (w) => Math.abs(face.width < face.height ? w.x : w.z) <= w.radius / 4,
    );
  // On a long row the short-edge tolerance cannot describe both spans.
  // Bound each span separately, the total area and the bore-axis drift
  // over the whole housing, including the most distant opening.
  const radius = Math.min(
    ...[...low.wells, ...high.wells].map((w) => w.radius),
  );
  const direction = Math.max(
    distance(low.frame.forward, high.frame.forward),
    distance(low.frame.up, high.frame.up),
  );
  if (direction * Math.max(high.width, high.height) > radius / 4) return false;
  if (!raised && !(row(low) && row(high)))
    return (
      detached &&
      !low.wells.some((w) => w.extension) &&
      sameDoubleRow(low, high)
    );
  if (
    Math.abs(low.width / high.width - 1) > 0.04 ||
    Math.abs(low.height / high.height - 1) > 0.04 ||
    Math.abs(profileArea(low.outline) / profileArea(high.outline) - 1) > 0.05
  )
    return false;
  const inverse = invertFrame(low.frame);
  // Matching within half the smaller radius is unambiguous because
  // isPodProfile rejects overlapping apertures on either print.
  return high.wells.every((w) => {
    const [x, y, z] = applyFrame(
      inverse,
      applyFrame(high.frame, [w.x, w.extension ?? 0, w.z]),
    );
    if (rimClearance(low.outline, x, z) < w.radius * 0.75) return false;
    return low.wells!.some((b) => {
      if (!!b.extension !== !!w.extension) return false;
      const small = Math.min(w.radius, b.radius);
      const big = Math.max(w.radius, b.radius);
      const transverse = Math.hypot(x - b.x, z - b.z);
      return (
        small >= big * (w.extension ? 0.6 : 0.75) &&
        transverse < small / 3 &&
        Math.hypot(transverse, y - (b.extension ?? 0)) <
          small / (raised ? 2 : 4)
      );
    });
  });
}

/** Keep the original per-mesh measurements in the evidence. Share the
 * higher-detail well pattern only for a separately observed, matching lip.
 * A coarse bore can touch the edge and vanish from the section entirely. */
export function pairedBoardSocket(board: IRemoval, studio: IRemoval): IRemoval {
  const low = board.face,
    high = studio.face;
  if (
    !low ||
    !high ||
    !high.wells ||
    board.location !== studio.location ||
    board.rear !== studio.rear ||
    board.openings !== studio.openings ||
    high.wells.length !== studio.openings ||
    (low.wells && low.wells.length !== board.openings)
  )
    return board;
  // A leg cassette retains its side housing. Independent cuts already
  // confirmed the lip planes and a shared clear ray through every mouth.
  if (board.legCassette && studio.legCassette && low.wells)
    return { ...board, face: high };
  const tolerance = rimTolerance(high);
  if (!(distance(low.frame.origin, high.frame.origin) <= tolerance))
    return board;
  const stepped =
    low.wells?.some((w) => w.extension) || high.wells.some((w) => w.extension);
  if (
    stepped ||
    (low.wells && isNarrowLauncher(high.width, high.height, high.wells.length))
  )
    return sameBank(
      low,
      high,
      board.kind === 'shell' && studio.kind === 'shell',
    )
      ? { ...board, face: high }
      : board;
  if (low.ramp || high.ramp) {
    if (
      !low.ramp ||
      !high.ramp ||
      !low.wells ||
      Math.abs(low.ramp.grade - high.ramp.grade) * high.height > tolerance ||
      Math.abs(
        low.frame.origin[2] +
          low.ramp.bend -
          (high.frame.origin[2] + high.ramp.bend),
      ) > tolerance
    )
      return board;
  }
  if (
    !(
      distance(low.frame.forward, high.frame.forward) <= 0.01 &&
      distance(low.frame.up, high.frame.up) <= 0.01
    )
  )
    return board;
  const difference = Math.max(
    Math.abs(low.width - high.width),
    Math.abs(low.height - high.height),
  );
  if (
    difference > tolerance &&
    (difference > 2 * tolerance || !sameRim(low, high))
  )
    return board;
  return { ...board, face: high };
}

/** A single ridge or internal stalk cannot support a broad plate. Look
 * through the actual opening along its bore and require the intended armor
 * behind most of the profile, with support on both sides of each axis. */
function casingDepth(
  view: ISeatView,
  seat: ISeatHardpoint,
  lip: ILauncherOutline,
  front: number,
  root: IRemoval,
  section?: ISeatSample['section'],
): number | undefined {
  const reach = root.reach!;
  const frame = invertFrame(lip.frame);
  const { width, height, outline } = lip;
  const inset = seat.anchor.rest.scale * HEEL_INSET;
  const limit = Math.max(front, reach) + inset;
  const depths: number[] = [];
  let sides = 0,
    low = Infinity,
    high = -Infinity;
  for (const p of view.visible.get(seat.location) ?? []) {
    if (
      p.group !== seat.group ||
      (section !== undefined && p.section !== section)
    )
      continue;
    const [x, projected, z] = applyFrame(frame, p.at);
    const y = projected - podOffset(lip.ramp, z);
    if (
      y >= 0 ||
      -y > limit ||
      Math.abs(x) > width / 2 ||
      Math.abs(z) > height / 2 ||
      !rimClearance(outline, x, z)
    )
      continue;
    depths.push(-y);
    low = Math.min(low, z);
    high = Math.max(high, z);
    if (x < -width / 4) sides |= 1;
    if (x > width / 4) sides |= 2;
    if (z < -height / 4) sides |= 4;
    if (z > height / 4) sides |= 8;
  }
  if (depths.length / view.density ** 2 <= profileArea(outline) / 2) return;
  if (sides === 7) {
    const depth = slopedShoulderDepth(view, seat, root);
    return depth && Math.max(front, depth) + inset;
  }
  // A tall, removable arm cassette can extend below the original arm.
  // Require a continuous span across the contact, full lateral backing
  // and a majority of the height on the owner's upper mounting plate.
  const hanging =
    height >= 3 * width &&
    reach > width &&
    sides === 11 &&
    low < 0 &&
    high - low > height / 2;
  if (sides !== 15 && !hanging) return;
  // A stepped housing can have a deep lower bay below a shallow lip.
  // Reach behind the measured back wall, ignoring isolated ray outliers.
  depths.sort((a, b) => a - b);
  return Math.max(front, depths[Math.floor(0.95 * depths.length)]) + inset;
}

/** Find the tightest right-angled housing around the entire lip. A
 * staggered rack can have more chamfer edges than horizontal edges.
 * Candidate axes are the measured edges modulo a quarter turn. */
export function plateRoll(outline: ILauncherOutline['outline']): number {
  const area = (a: number) => {
    const c = Math.cos(a),
      s = Math.sin(a);
    const xs = outline.map(([x, z]) => x * c + z * s),
      zs = outline.map(([x, z]) => z * c - x * s);
    return (
      (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs))
    );
  };
  let angle = 0,
    best = area(0);
  for (const [i, [x, z]] of outline.entries()) {
    const [u, v] = outline[(i + 1) % outline.length];
    const edge = Math.atan2(v - z, u - x);
    const a = edge - Math.round(edge / (Math.PI / 2)) * (Math.PI / 2);
    const score = area(a);
    if (score < best - 1e-9) {
      angle = a;
      best = score;
    }
  }
  return angle;
}

function insert(
  seat: ISeatHardpoint,
  lip: ILauncherOutline,
  view: ISeatView,
  root: IRemoval,
  sample?: ISeatSample,
  raisedStyle?: ModuleStyle,
  shellDepth?: number,
): ISeatHardpoint | undefined {
  const old = seat.anchor.rest;
  const { scale } = old;
  const { forward } = lip.frame;
  if (Math.sign(forward[1]) !== Math.sign(old.forward[1]) || !isPodProfile(lip))
    return;
  // A measured horizontal fold fixes the roll independently of the rim.
  const roll = lip.ramp ? 0 : plateRoll(lip.outline);
  const up = rotateDirection(lip.frame, [-Math.sin(roll), 0, Math.cos(roll)]);
  // Rotate the bore around the measured armor contact, not around the
  // midpoint of the launcher's tilted 3D bounding box.
  const contact = sample?.at ?? applyFrame(old, [0, HEEL_INSET, 0]);
  const rest: IFrame = {
    forward,
    up,
    scale,
    origin: applyFrame({ origin: contact, forward, up, scale }, [
      0,
      -HEEL_INSET,
      0,
    ]),
  };
  const local = invertFrame(rest);
  const [, originY, originZ] = applyFrame(local, lip.frame.origin);
  const ramp = lip.ramp && {
    grade: lip.ramp.grade,
    bend: originZ + lip.ramp.bend / scale,
  };
  const front = originY - podOffset(ramp, originZ);
  const backing =
    shellDepth ??
    casingDepth(view, seat, lip, front * scale, root, sample?.section);
  if (front <= HEEL_INSET || !backing) return;
  const depth = backing / scale;
  const point = (x: number, z: number) => {
    const [u, , v] = applyFrame(local, applyFrame(lip.frame, [x, 0, z]));
    return [u, v] as const;
  };
  const outline = lip.outline.map(([x, z]) => point(x, z));
  const span = (values: number[]) => Math.max(...values) - Math.min(...values);
  const width = span(outline.map((p) => p[0])),
    height = span(outline.map((p) => p[1]));
  const profile = {
    outline,
    ...(lip.centerSeam ? { centerSeam: true as const } : {}),
    ...(lip.shieldClearance
      ? { shieldClearance: lip.shieldClearance / scale }
      : {}),
    ...(lip.maxSleeveDepth
      ? { maxSleeveDepth: lip.maxSleeveDepth / scale }
      : {}),
    ...(lip.replacementTopInset
      ? { replacementTopInset: lip.replacementTopInset / scale }
      : {}),
    ...(ramp ? { ramp } : {}),
    ...(lip.boreSlope ? { boreSlope: forwardBoreSlope(rest) } : {}),
    ...(raisedStyle ? { raisedStyle } : {}),
    wells: lip.wells?.map(({ x, z, radius, extension }) => {
      const [u, v] = point(x, z);
      return {
        x: u,
        z: v,
        radius: radius / scale,
        ...(extension ? { extension: extension / scale } : {}),
      };
    }),
  };
  return {
    ...seat,
    anchor: { ...seat.anchor, rest },
    collarFront: front,
    podFace: { width, height, front, profile },
    emptyCover: { width, height, depth },
  };
}

/** Sample the four corners inside the lip and insist on real backing at
 * the measured depth. A removed box or a surviving central stalk alone
 * cannot support a plate the size of a whole arm. */
function backed(
  view: ISeatView,
  seat: ISeatHardpoint,
  root: IRemoval,
): boolean {
  const {
    center: [x, y, z],
    width,
    height,
  } = root;
  const pitch = 1 / view.density;
  const corners = [-1, 1].flatMap((i) =>
    [-1, 1].map((j) => [x + i * width * 0.36, z + j * height * 0.36]),
  );
  return corners.every(([u, v]) =>
    view.samples.some(
      (p) =>
        p &&
        p.group === seat.group &&
        Math.abs(p.at[0] - u) <= pitch &&
        Math.abs(p.at[2] - v) <= pitch &&
        Math.abs(p.at[1] - y) <=
          Math.max(pitch, Math.min(width, height) * 0.15),
    ),
  );
}

/** A coarse projection can prefer a neighboring patch of armor. Retry
 * only an unambiguous, already nearby socket. Reuse the seat fitter's
 * clearance rules and remeasure the backing on this exact section. */
function sampledContact(
  scene: ISeatScene,
  view: ISeatView,
  seat: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
  paired: readonly IRemoval[],
  contact: FrameVec3,
) {
  if (
    seat.podFace ||
    seat.emptyCover ||
    seat.saddle ||
    seat.barrelFit ||
    seats.some(
      (s) =>
        s !== seat && s.location === seat.location && s.facing === seat.facing,
    )
  )
    return;
  const rear = seat.facing === HardpointFacing.REAR;
  const matching = paired.filter(
    (r) => r.location === seat.location && r.rear === rear,
  );
  if (matching.length !== 1) return;
  const root = matching[0];
  const { scale } = seat.anchor.rest;
  if (
    !root.face ||
    !root.reach ||
    !root.openings ||
    root.face.wells?.length !== root.openings ||
    distance(root.center, contact) >
      Math.min(scale, root.width / 2, root.height / 2)
  )
    return;
  const fine = scene.along(view, true);
  const peers = seats.filter((s) => s !== seat);
  let best: ISeatSample | undefined,
    nearest = 1 / fine.density;
  for (const { sample, scale: room } of patches(
    fine,
    scene,
    seat.location,
    [root],
    peers,
  )) {
    if (
      sample.group !== seat.group ||
      sample.section !== seat.section ||
      room < scale ||
      distance(sample.at, contact) > scale
    )
      continue;
    const d = distance(sample.at, root.center);
    if (d < nearest) {
      best = sample;
      nearest = d;
    }
  }
  if (best) return { root, sample: best };
}

/** Decimation can turn a flat seat into two sloping triangles. For a
 * narrow insert, try the nearest real contacts on that armor without
 * moving the measured outline, the bore centers or their directions. */
export function podContactAlternatives(
  scene: ISeatScene | undefined,
  seat: ISeatHardpoint,
  root: IRemoval,
  prior: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
): ISeatHardpoint[] {
  const lip = root.face;
  if (
    !scene ||
    !lip?.wells ||
    !isNarrowLauncher(lip.width, lip.height, lip.wells.length) ||
    lip.projected ||
    lip.ramp ||
    lip.wells.some((w) => w.extension) ||
    seat.podFace?.profile?.bayHeight ||
    prior.anchor.rest.scale !== seat.anchor.rest.scale
  )
    return [];
  const view = scene.along(lip.frame, true);
  const target = seatContact(prior);
  const radius = Math.min(root.width / 2, root.height / 2, 2 / view.density);
  const peers = seats.filter((s) => s !== seat);
  const options = [...patches(view, scene, seat.location, [root], peers, prior)]
    .filter(
      ({ sample, scale }) =>
        sample.section === seat.section &&
        sample.group === seat.group &&
        scale === prior.anchor.rest.scale &&
        distance(sample.at, root.center) <= radius,
    )
    .sort(
      (a, b) => distance(a.sample.at, target) - distance(b.sample.at, target),
    );
  return options.slice(0, 6).flatMap(({ sample }) => {
    const fit = insert(seat, lip, view, root, sample);
    return fit ? [fit] : [];
  });
}

export function fitPodFaces(
  body: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  seats: readonly ISeatHardpoint[],
  stock: readonly IMiniatureMount[] = [],
  original?: readonly IMiniatureSurface[],
): ISeatHardpoint[] {
  const plates = paired.filter(
    (r) =>
      r.openings &&
      r.reach &&
      (r.face || r.reach <= Math.min(r.width, r.height)),
  );
  if (!plates.length) return seats.slice();
  const scene = seatScene(body, geometry, cuts);
  if (!scene) return seats.slice();
  const armPods = original && armPodContacts(original, scene, paired, seats);
  const fitted = seats.map((seat) => {
    const { origin, scale, forward } = seat.anchor.rest;
    const contact = applyFrame(seat.anchor.rest, [0, HEEL_INSET, 0]);
    const rear = seat.facing === HardpointFacing.REAR;
    const view = scene.view(rear);
    const matches = plates.filter(
      (r) =>
        r.location === seat.location &&
        r.rear === rear &&
        Math.hypot(r.center[0] - contact[0], r.center[2] - contact[2]) <=
          1 / view.density &&
        Math.abs(r.center[1] - contact[1]) <= scale,
    );
    if (matches.length > 1) return seat;
    const retry = matches.length
      ? undefined
      : sampledContact(scene, view, seat, seats, paired, contact);
    const hanging = armPods?.get(seat);
    const root = hanging?.root ?? retry?.root ?? matches[0];
    if (!root) return seat;
    if (root.face) {
      if (root.face.wells?.length !== root.openings) return seat;
      let raisedStyle: ModuleStyle | undefined;
      if (root.face.wells?.some((w) => w.extension)) {
        const styles = stock
          .filter(
            (m) => m.location === root.location && !!m.isRearMounted === rear,
          )
          .map(weaponModuleStyle)
          .filter(isLauncherStyle)
          .filter((style) => launcherOpenings(style) === root.openings);
        if (new Set(styles).size !== 1) return seat;
        raisedStyle = styles[0];
      }
      const fit = insert(
        seat,
        root.face,
        scene.along(root.face.frame, true),
        root,
        retry?.sample,
        raisedStyle,
        hanging?.depth,
      );
      if (!fit) return seat;
      plates.splice(plates.indexOf(root), 1);
      return measurePodBay(fit, seats, scene);
    }
    if (forward[0] || forward[2]) return seat;
    const inset = forward[1] * (root.center[1] - origin[1]);
    if (inset <= 0 || !backed(view, seat, root)) return seat;
    plates.splice(plates.indexOf(root), 1);
    const width = root.width / scale,
      height = root.height / scale;
    const front = (inset + root.reach!) / scale;
    return {
      ...seat,
      podFace: {
        width,
        height,
        front,
        ...(root.kind === 'trim' && root.capTriangles > 0 && root.reach! > 0
          ? { cutCap: true as const }
          : {}),
      },
      emptyCover: { width, height, depth: front + inset / scale },
    };
  });
  return fitCarrierSeats(scene, fitted, stock);
}
