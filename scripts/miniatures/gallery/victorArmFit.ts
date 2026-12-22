/**
 * The 9B carries two short laser sleeves under its lowered hand and an
 * AC/20 with a broad breech. Front-only projection lands on the fingers.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IPairedPrint, pairPrint } from './pairedPrint';
import type { ISeatScene } from './seatProjection';
import type { IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  firstHit,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { printedPart } from './printedInsert';
import { distance, makeSeat } from './seats';
import { removalShortfall } from './stripCandidates';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { victorCuts } from './victorCuts';
import { victorRack } from './victorRack';

type Input = Parameters<typeof pairPrint>[0];
type Shell = IStripMesh['shells'][number];
const left = L.LEFT_ARM,
  right = L.RIGHT_ARM;
const missing = removalShortfall({ location: left, rear: false }, 0, 2);

/** This arm assembly is shared only by variants with the same front
 * sockets. An alternative fire-control layout needs its own carrier. */
function sameArms(row: Input['status']['weapons']) {
  const arm = row.filter((w) => w.location === left || w.location === right);
  return (
    arm.length === 3 &&
    arm.every((w) => w.isRearMounted === false) &&
    arm.filter((w) => w.location === left && w.style === 'laser.s2').length ===
      2 &&
    arm.some((w) => w.location === right && w.style === 'autocannon.s3.r20')
  );
}

/** Recover the orthogonal walls of the casting. The common direction of
 * the walls is independent of both paint and the number of muzzle rings. */
function walls(faces: readonly Face[], cannon: boolean) {
  const panels: { normal: Vector3; d: number; area: number; count: number }[] =
    [];
  const tri = new Triangle();
  for (const f of faces) {
    tri.set(...f);
    const n = tri.getNormal(new Vector3()),
      d = n.dot(f[0]);
    if (Math.abs(n.z) < 0.75 && Math.abs(n.x) < 0.92) continue;
    const prior = panels.find(
      (p) => Math.abs(p.d - d) < 0.005 && p.normal.distanceTo(n) < 0.001,
    );
    if (prior) {
      prior.area += tri.getArea();
      prior.count++;
    } else panels.push({ normal: n, d, area: tri.getArea(), count: 1 });
  }
  panels.sort((a, b) => b.area - a.area);
  for (const p of panels) {
    if (p.count < 3 || Math.abs(p.normal.z) < (cannon ? 0.96 : 0.75)) continue;
    const side = panels.find(
      (s) =>
        Math.abs(s.normal.x) > 0.92 &&
        s.area > 0.85 &&
        Math.abs(p.normal.dot(s.normal)) < 0.001,
    );
    if (!side) continue;
    const up = p.normal.clone().multiplyScalar(Math.sign(p.normal.z));
    const across = side.normal.clone().multiplyScalar(Math.sign(side.normal.x));
    const forward = up.clone().cross(across).normalize();
    if (cannon ? forward.y < 0.999 : forward.y < 0.75 || forward.z > -0.5)
      return;
    return { forward, up, across: forward.clone().cross(up) };
  }
}

function median(ns: number[]) {
  return ns.sort((a, b) => a - b)[Math.floor(ns.length / 2)];
}

/** The breech is wider than the projecting gun. Center the line using
 * the tip and measure the shaft separately, between the flange and lip. */
function axisOf(
  mesh: IStripMesh,
  s: Shell,
  back: number,
  cannon: boolean,
): IBarrelAxis | undefined {
  const part = (shell: number) =>
    barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const faces = part(s.id),
    frame = walls(faces, cannon);
  if (!frame) return;
  const { forward, up, across } = frame;
  const depths = faces.flat().map((p) => p.dot(forward));
  const end = Math.max(...depths),
    length = end - Math.min(...depths);
  const cut = (t: number) =>
    section(faces, forward, end - t * length, across, up);
  const nose = (
    cannon ? [0.035, 0.045, 0.06] : [0.15, 0.23, 0.37, 0.5, 0.68]
  ).map(cut);
  const barrel = cannon ? [0.15, 0.22, 0.29, 0.36].map(cut) : nose;
  if (!nose.every((s) => !!s) || !barrel.every((s) => !!s)) return;
  const x = median(nose.map((s) => s.x)),
    z = median(nose.map((s) => s.z));
  const width = median(barrel.map((s) => s.width)),
    height = median(barrel.map((s) => s.height));
  const size = Math.min(width, height);
  if (
    !(size > 0 && Math.max(width, height) < 1.1 * size) ||
    [...nose, ...barrel].some(
      (s) => Math.hypot(s.x - x, s.z - z) > size * 0.08,
    ) ||
    barrel.some(
      (s) =>
        Math.max(Math.abs(s.width - width), Math.abs(s.height - height)) >
        0.1 * size,
    )
  )
    return;
  const tip = forward
    .clone()
    .multiplyScalar(end)
    .addScaledVector(across, x)
    .addScaledVector(up, z);
  const reach = firstHit(new Ray(tip, forward.clone().negate()), part(back));
  if (
    !(
      reach < length &&
      (cannon
        ? reach > 3 * size && reach < 4.5 * size
        : reach > size && reach < 1.6 * size)
    )
  )
    return;
  return {
    width,
    height,
    reach,
    frame: {
      origin: tip.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    },
  };
}

function loweredPair(first: IBarrelAxis, second: IBarrelAxis) {
  const size = first.width;
  const delta = new Vector3(...first.frame.origin).sub(
    new Vector3(...second.frame.origin),
  );
  const expected = new Vector3(...first.frame.forward).cross(
    new Vector3(...first.frame.up),
  );
  return (
    [first, second].every(
      (a) =>
        a.frame.forward[1] > 0.75 &&
        a.frame.forward[2] < -0.5 &&
        a.frame.forward[0] < 0 &&
        a.frame.up[2] > 0.75 &&
        a.width > 0 &&
        a.reach > a.width &&
        a.reach < 1.6 * a.width,
    ) &&
    Math.abs(delta.length() / size - 1.5) <= 0.06 &&
    delta.normalize().distanceTo(expected) <= 0.04 &&
    distance(first.frame.forward, second.frame.forward) <= 0.01 &&
    distance(first.frame.up, second.frame.up) <= 0.01 &&
    Math.abs(first.width - second.width) <= size * 0.03 &&
    Math.abs(first.reach - second.reach) <= size * 0.04
  );
}

function inspect(original: Input['studio'], base: IStripResult) {
  if (
    base.warnings.length !== 1 ||
    base.warnings[0] !== missing ||
    base.removals.length !== 2
  )
    return;
  const ac = base.removals.find((r) => r.location === right);
  const rack = base.removals.find(
    (r) =>
      r.location === L.LEFT_TORSO &&
      r.kind === 'wells' &&
      r.openings === 4 &&
      !r.rear,
  );
  if (!rack || !ac?.reach || ac.axis || ac.openings) return;
  const raw = stripMesh(original, G.Upper),
    gun = printedPart(raw, ac);
  if (!gun) return;
  const supports = new ShellContacts(raw).neighbors(gun.id);
  if (supports.length !== 1) return;
  const cannon = axisOf(raw, gun, supports[0], true);
  if (!cannon || Math.abs(cannon.reach - ac.reach) > 0.05 * cannon.width)
    return;
  const mesh = stripMesh(base.surfaces, G.Upper),
    links = new ShellContacts(mesh);
  const { height } = galleryBounds(original);
  const sleeves = mesh.shells
    .filter(
      (s) =>
        s.hi[0] < -0.2 * height &&
        s.lo[1] > 0 &&
        s.hi[2] < 0.5 * height &&
        span(s, 1) > 0.09 * height &&
        span(s, 2) > 0.07 * height &&
        span(s, 0) < 0.065 * height,
    )
    .sort((a, b) => b.hi[0] - a.hi[0]);
  if (sleeves.length !== 2) return;
  const [a, b] = sleeves.map((s) => links.neighbors(s.id));
  if (a.length !== 1 || b.length !== 1 || a[0] !== b[0]) return;
  const lasers = sleeves.map((s) => axisOf(mesh, s, a[0], false));
  if (!lasers.every((s) => !!s)) return;
  if (!loweredPair(lasers[0], lasers[1])) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(sleeves.flatMap((s) => s.triangles))) return;
  const roots = lasers.map(
    (axis, i): IRemoval => ({
      location: left,
      rear: false,
      kind: 'shell',
      center: applyFrame(axis.frame, [0, -axis.reach, 0]),
      width: axis.width,
      height: axis.height,
      reach: axis.reach,
      axis,
      removedTriangles: sleeves[i].triangles.length,
      capTriangles: 0,
    }),
  );
  const strip: IStripResult = {
    surfaces: edits.apply(base.surfaces),
    warnings: [],
    removals: [...base.removals, ...roots],
  };
  return {
    original,
    strip,
    ac,
    rack,
    roots,
    axes: [cannon, ...lasers],
    cuff: mesh.shells[a[0]],
    receiver: raw.shells[supports[0]],
  };
}

export function pairedVictor(
  input: Input,
  high: IStripResult,
  low: IStripResult,
): IPairedPrint | undefined {
  const { geometry, status, identified, stockId, variants } = input;
  if (
    stockId !== 'victor-vtr-9b' ||
    !identified ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !geometry.sections.includes(S.LEFT_FOREARM) ||
    !geometry.sections.includes(S.LEFT_HAND) ||
    status.issues ||
    status.requested !== 4 ||
    !sameArms(status.weapons) ||
    !status.weapons.some(
      (w) =>
        w.location === L.LEFT_TORSO &&
        w.style === 'missile.srm.s1.r4' &&
        w.isRearMounted === false,
    ) ||
    !variants.every(sameArms)
  )
    return;
  const studio = inspect(input.studio, high),
    board = studio && inspect(input.board, low);
  if (
    !studio ||
    !board ||
    studio.axes.some((a, i) => !barrelAxesAgree(a, board.axes[i]))
  )
    return;
  const bank = victorRack(studio.rack, board.rack, high, low);
  if (!bank) return;
  const [axis, ...lasers] = studio.axes;
  const build = (level: typeof studio) => {
    // The flank owns the entire projected plate, including the half-pitch
    // around the outer cells. Keep the raw cap width in the removal record.
    const width =
      2 *
      Math.max(
        ...bank.face.outline.map(([x, z]) =>
          Math.abs(
            applyFrame(bank.face.frame, [x, -bank.reach, z])[0] -
              level.rack.center[0],
          ),
        ),
      );
    const rack = { ...level.rack, ...bank, width };
    const cutPlan = victorCuts(level, geometry, rack);
    if (!cutPlan) return;
    return {
      original: level.original,
      strip: level.strip,
      cutPlan,
      paired: [
        { ...level.ac, axis },
        rack,
        ...level.roots.map(
          (r, i): IRemoval => ({
            ...r,
            axis: lasers[i],
            stockSocketOrder: i === 0 ? 1 : 2,
          }),
        ),
      ],
    };
  };
  const first = build(studio),
    second = first && build(board);
  if (first && second) return { studio: first, board: second };
}

/** The hand hides the cuff from the front. Require the ordered pair
 * measured on both prints and a fresh armor sample down each bore.
 * Never move just one seat if its neighbor cannot be corroborated. */
export function seatVictorLasers(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
): boolean {
  if (
    seat.location !== left ||
    seat.facing !== HardpointFacing.FRONT ||
    roots.length !== 2 ||
    roots.some(
      (r, i) =>
        r.location !== left ||
        r.rear ||
        r.kind !== 'shell' ||
        r.openings ||
        r.stockSocketOrder !== i + 1,
    )
  )
    return false;
  const [a, b] = roots;
  if (!a.axis || !b.axis || !loweredPair(a.axis, b.axis)) return false;
  const placed: ISeatHardpoint[] = [];
  for (const [i, axis] of [a.axis, b.axis].entries()) {
    const { frame } = axis,
      { forward, up } = frame;
    const at = applyFrame(frame, [0, -axis.reach, 0]),
      view = scene.along(frame, true);
    const radius = Math.min(axis.width, axis.height) / 2;
    const sample = view.visible
      .get(left)
      ?.find(
        (p) =>
          p.group === seat.group &&
          p.section === S.LEFT_FOREARM &&
          p.incidence > 0.9 &&
          distance(p.at, at) < Math.min(1 / view.density, radius / 2) &&
          distance(p.at, roots[i].center) < radius,
      );
    if (!sample) return false;
    const scale = Math.min(radius, seat.anchor.rest.scale);
    placed.push(
      makeSeat(
        { sample, score: 0, scale, forward, up },
        seat.id + (i ? '-2' : ''),
      ),
    );
  }
  result[result.indexOf(seat)] = placed[0];
  result.push(placed[1]);
  return true;
}
