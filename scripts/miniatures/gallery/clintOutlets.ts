/**
 * A cannon projects past a broad, slightly pitched sleeve on the same
 * casting as two recessed chest ports. The second port can be on the
 * opposite flank from the stock laser. Never relabel that armature.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Plane, Vector3 } from 'three';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IWellGraph, IWellPlane, IWellPatch } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { barrelAxis } from './barrelAxis';
import { pairedBarrel, pairedEnvelope } from './barrels';
import { galleryCutPlan } from './cuts';
import { pairedRemovals } from './registration';
import { seatScene } from './seatProjection';
import { distance, makeSeat, seatContact } from './seats';
import {
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
} from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { basin, plates, wellGraph } from './stripWells';
import { closePlate, traceRim } from './stripWellsPatch';

const unresolved = (location: L) =>
  removalShortfall({ location, rear: false }, 0, 1);

export function clintSleevePlate(
  graph: IWellGraph,
  height: number,
): ReturnType<typeof plates>[number] | undefined {
  const { mesh, points } = graph;
  const candidates = plates(graph, 1, height).filter(
    (p) =>
      p.normal.y > 0.995 &&
      p.d > 0.2 * height &&
      p.area > 0.002 * height ** 2 &&
      p.faces.every((f) => points[mesh.indices[3 * f]].x > 0.2 * height),
  );
  if (candidates.length === 1) return candidates[0];
}

function sleeve(graph: IWellGraph, height: number, edits: StripEdits) {
  const { mesh, points } = graph;
  const plate = clintSleevePlate(graph, height);
  if (!plate) return;
  const { normal, shell } = plate;
  const face = new Box3();
  for (const f of plate.faces)
    for (let j = 0; j < 3; j++)
      face.expandByPoint(points[mesh.indices[3 * f + j]]);
  const offset = 0.00015 * height;
  const parts = sliceHardware(
    mesh,
    face.max.y + offset,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
  const [part] = parts;
  if (
    parts.length !== 1 ||
    part.shell !== shell ||
    part.protected ||
    part.crossings < 16 ||
    part.lo[0] <= face.min.x ||
    part.hi[0] >= face.max.x ||
    part.lo[2] <= face.min.z ||
    part.hi[2] >= face.max.z
  )
    return;
  const candidate = supported(mesh, { ...part, kind: 'trim' }, 1, height);
  const shaft = candidate && barrelAxis(mesh, candidate, 1);
  if (!shaft) return;
  const { frame, width, height: diameter } = shaft;
  const dot = normal.dot(new Vector3(...frame.forward));
  if (
    dot < 0.999 ||
    Math.abs(width - diameter) > 0.05 * width ||
    width < height * 0.03 ||
    width > height * 0.08
  )
    return;
  // Measure from the detected muzzle to the actual pitched receiver. Stay
  // just clear of its front paint seam rather than cutting the casing.
  const reach =
    (normal.dot(new Vector3(...frame.origin)) - plate.d - offset) / dot;
  if (reach < width * 0.55 || reach > width * 1.2) return;
  const center = applyFrame(frame, [0, -reach, 0]);
  let cut;
  try {
    cut = trimProtrusion(mesh, {
      shell,
      plane: { point: center, normal: normal.toArray() },
      box: {
        lo: face.min.toArray(),
        hi: [face.max.x, part.hi[1] + offset, face.max.z],
      },
    });
  } catch (error) {
    if (isTrimError(error)) return;
    throw error;
  }
  const [cap] = cut.caps;
  if (
    cut.caps.length !== 1 ||
    cap.loops !== 1 ||
    cut.pieces.filter((p) => p.removed).length !== 1 ||
    Math.abs(cap.area - (Math.PI * width * diameter) / 4) >
      0.04 * width * diameter ||
    distance(cap.centre, center) > width * 0.03 ||
    cut.removed.some((f) => mesh.materialByTriangle[f] !== M.Weapon) ||
    !edits.trim(cut)
  )
    return;
  const root: IRemoval = {
    location: L.RIGHT_ARM,
    rear: false,
    kind: 'trim',
    center,
    width,
    height: diameter,
    axis: { ...shaft, reach },
    reach,
    removedTriangles: cut.removed.length + cut.clipped.length,
    capTriangles: cut.capTriangles,
  };
  return { root, plate };
}

/** Four samples of the armor immediately outside the raised square base
 * must give one plane behind the entire pocket. The port gives a size and
 * exposure, but the recessed floor alone cannot establish a firing axis. */
function chestHousing(
  { mesh }: IWellGraph,
  { shell, normal }: IWellPlane,
  port: IWellPatch,
  edits: StripEdits,
): IRemoval | undefined {
  const [x, y, z] = port.center;
  const span = port.width * 1.2;
  const depths: number[] = [];
  for (const [dx, dz] of [
    [0, span],
    [0, -span],
    [span, 0],
    [-span, 0],
  ]) {
    const hit = frontFace(mesh, undefined, x + dx, z + dz, 1);
    if (
      hit.shell !== shell ||
      hit.triangle === undefined ||
      mesh.protectedFaces.has(hit.triangle)
    )
      return;
    depths.push(normal.dot(new Vector3(x + dx, hit.depth, z + dz)));
  }
  const base = Math.max(...depths);
  if (base - Math.min(...depths) > 0.01 * span) return;
  const origin = new Vector3(x, y, z),
    reach = normal.dot(origin) - base - 0.008 * span;
  if (reach < span || reach > span * 1.25) return;
  const center = origin.addScaledVector(normal, -reach).toArray();
  let cut;
  try {
    cut = trimProtrusion(mesh, {
      shell,
      plane: { point: center, normal: normal.toArray() },
      box: {
        lo: [x - span, center[1] - 0.1 * span, z - span],
        hi: [x + span, y + 0.1 * span, z + span],
      },
    });
  } catch (error) {
    if (isTrimError(error)) return;
    throw error;
  }
  const [cap] = cut.caps;
  if (
    cut.caps.length !== 1 ||
    cap.loops !== 1 ||
    cut.pieces.filter((p) => p.removed).length !== 1 ||
    cap.size.some((l) => Math.abs(l - 2 * port.width) > 0.06 * span) ||
    cap.area < 0.97 * cap.size[0] * cap.size[1] ||
    distance(cap.centre, center) > 0.04 * span ||
    port.removed.some((f) => !cut.removed.includes(f)) ||
    !edits.trim(cut)
  )
    return;
  return {
    location: L.CENTER_TORSO,
    rear: false,
    kind: 'trim',
    center,
    width: cap.size[0],
    height: cap.size[1],
    reach,
    removedTriangles: cut.removed.length + cut.clipped.length,
    capTriangles: cut.capTriangles,
  };
}

/** The reduced mesh retains the vertices of each rim but can lose every
 * flat triangle around them. Walk behind the shared lip from its edges. */
function chest(
  graph: IWellGraph,
  plate: IWellPlane,
  height: number,
  floor: number,
  edits: StripEdits,
) {
  const { points, mesh, incident } = graph;
  const { normal, shell } = plate;
  const torso = (p: Vector3) =>
    Math.abs(p.x) < 0.19 * height &&
    p.z > floor + 0.7 * height &&
    p.z < floor + 0.875 * height;
  const d = points.reduce(
    (max, p) => (torso(p) ? Math.max(max, normal.dot(p)) : max),
    -Infinity,
  );
  if (d < 0.06 * height || d > 0.18 * height) return;
  const plane = { normal, shell, d },
    tolerance = 0.0001 * height;
  const seen = new Set<number>(),
    ports: IWellPatch[] = [];
  for (const [i, p] of points.entries()) {
    if (!torso(p) || normal.dot(p) < d - tolerance) continue;
    for (const f of incident[i])
      for (let k = 3 * f; k < 3 * f + 3; k++) {
        const v = mesh.indices[k];
        if (seen.has(v) || normal.dot(points[v]) >= d - tolerance) continue;
        const well = basin(graph, plane, v, seen, height, tolerance);
        if (!well) continue;
        const ring = traceRim(graph, plane, well);
        if (!ring || ring.rim.length < 10 || ports.length >= 2) return;
        const bounds = new Box3().setFromPoints(ring.rim.map((j) => points[j]));
        const size = bounds.getSize(new Vector3());
        if (
          size.x < 0.012 * height ||
          size.x > 0.03 * height ||
          Math.abs(size.x - size.z) > 0.1 * size.x ||
          Math.abs(ring.area - (Math.PI * size.x * size.z) / 4) >
            0.08 * ring.area ||
          well.depth < 0.9 * size.x ||
          well.depth > 1.15 * size.x
        )
          return;
        const patch = closePlate(
          graph,
          plane,
          [{ ...well, ...ring }],
          bounds,
          1,
        );
        if (!patch) return;
        ports.push(patch);
      }
  }
  if (ports.length !== 2) return;
  const [lip, extra] = ports.sort((a, b) => a.center[0] - b.center[0]);
  if (
    Math.abs(lip.width - extra.width) > 0.05 * lip.width ||
    Math.abs(lip.height - extra.height) > 0.05 * lip.height ||
    lip.center[0] >= 0 ||
    extra.center[0] <= 0 ||
    extra.center[2] < lip.center[2] + lip.width ||
    !edits.closeWells(extra.removed, extra.patch, extra.support)
  )
    return;
  const center = chestHousing(graph, plate, lip, edits);
  if (!center) return;
  const right: IRemoval = {
    location: L.RIGHT_TORSO,
    rear: false,
    kind: 'wells',
    center: extra.center,
    width: extra.width,
    height: extra.height,
    removedTriangles: extra.removed.length,
    capTriangles: extra.patch.indices.length / 3,
  };
  return { center, right };
}

function edge(cuts: readonly ISectionCut[], section: S, sign: number) {
  return cuts.find(
    (c) =>
      c.group === G.Upper &&
      c.section === section &&
      !c.bounds &&
      c.plane.normal[0] === sign,
  )?.plane.point[0];
}

function inspect(strip: IStripResult, geometry: IGalleryGeometry) {
  const { surfaces } = strip;
  const { height, floor } = galleryBounds(surfaces);
  const mesh = stripMesh(surfaces, G.Upper),
    graph = wellGraph(mesh),
    edits = new StripEdits(mesh);
  const gun = sleeve(graph, height, edits);
  const ports = gun && chest(graph, gun.plate, height, floor, edits);
  if (!gun || !ports) return;
  const { center, right } = ports;
  const body = edits.apply(surfaces);
  const bare = stripMesh(body, G.Upper);
  if (bare.shells.length !== mesh.shells.length) return;
  for (const root of [gun.root, center, right]) {
    const [x, y, z] = root.center;
    if (
      Math.abs(frontFace(bare, undefined, x, z, 1).depth - y) >
      root.width * 0.005
    )
      return;
  }
  const { refined } = galleryCutPlan(body, geometry);
  const left = edge(refined, S.LEFT_TORSO, -1),
    flank = edge(refined, S.RIGHT_TORSO, 1),
    arm = edge(refined, S.RIGHT_UPPER_ARM, 1);
  if (
    left === undefined ||
    flank === undefined ||
    arm === undefined ||
    center.center[0] - center.width / 2 <= left ||
    center.center[0] + center.width / 2 >= flank ||
    right.center[0] - right.width / 2 <= flank ||
    right.center[0] + right.width / 2 >= arm ||
    gun.root.center[0] - gun.root.width / 2 <= arm
  )
    return;
  return {
    gun: gun.root,
    center,
    right,
    strip: {
      surfaces: body,
      removals: [gun.root, center],
      warnings: [
        unresolved(L.LEFT_TORSO),
        'source-outlet:Right Torso:unmatched',
      ],
    },
  };
}

export function pairedClintOutlets(
  { high, low }: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    status.weapons.length !== 3
  )
    return;
  const expected = [L.RIGHT_ARM, L.CENTER_TORSO, L.LEFT_TORSO];
  if (
    expected.some(
      (location) =>
        !status.weapons.some(
          (w) =>
            w.location === location &&
            w.isRearMounted === false &&
            w.style ===
              (location === L.RIGHT_ARM ? 'autocannon.s1.r5' : 'laser.s2'),
        ),
    ) ||
    [high, low].some(
      (s) =>
        s.removals.length ||
        s.warnings.length !== 3 ||
        expected.some((l) => !s.warnings.includes(unresolved(l))),
    )
  )
    return;
  const studio = inspect(high, geometry),
    board = studio && inspect(low, geometry);
  if (!studio || !board) return;
  const estimatedLeftLaserSize = pairedEnvelope(board.center, studio.center);
  if (
    !estimatedLeftLaserSize ||
    !pairedBarrel(board.gun, studio.gun) ||
    pairedRemovals(
      [...studio.strip.removals, studio.right],
      [...board.strip.removals, board.right],
    ).size !== 3
  )
    return;
  return {
    high: { ...studio.strip, estimatedLeftLaserSize },
    low: { ...board.strip, estimatedLeftLaserSize },
  };
}

interface IChestPlate {
  readonly surfaces: IStripResult['surfaces'];
  readonly geometry: IGalleryGeometry;
  readonly cuts: readonly ISectionCut[];
  readonly level: MountLevel;
  readonly sizing: IGunSizing;
}

/** How far a longer heel ends behind the deepest armor under it. */
const HEEL_SINK = 0.05;

/** The outer bevel can leave corners of the laser heel in the air. Try only
 * the next inboard sample on this same row of left torso armor. Take it when
 * the heel hangs less there and the drawn gun ends before the center torso
 * seam. What still hangs at the chosen place gets a longer heel. */
function seatOnPlate(
  seat: ISeatHardpoint,
  { surfaces, geometry, cuts, level, sizing }: IChestPlate,
): ISeatHardpoint {
  const { forward, up, scale } = seat.anchor.rest;
  if (forward[1] !== 1 || up[2] !== 1) return seat;
  const mesh = stripMesh(surfaces, G.Upper);
  const contact = seatContact(seat);
  const [x, y, z] = contact;
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (hit.shell === undefined || Math.abs(hit.depth - y) > 1e-4) return seat;
  const drawn = (s: ISeatHardpoint) =>
    seatHardware(s, ['laser.s2'], level, sizing).weapons[0];
  /** How far the worst heel corner stands in front of the plate. It is below
   * zero when the armor holds every corner. A heel off the plate has no
   * measure. */
  const heelGap = (s: ISeatHardpoint) => {
    const { positions: p } = stripMesh(drawn(s), G.Upper);
    let points = 0,
      gap = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 1] - s.anchor.rest.origin[1]) > 1e-5) continue;
      const h = frontFace(mesh, undefined, p[i], p[i + 2], 1);
      if (
        h.shell !== hit.shell ||
        h.triangle === undefined ||
        mesh.protectedFaces.has(h.triangle)
      )
        return Infinity;
      gap = Math.max(gap, p[i + 1] - h.depth);
      points++;
    }
    return points >= 3 ? gap : Infinity;
  };
  const gap = heelGap(seat);
  if (gap < 0) return seat;
  const backed = (s: ISeatHardpoint, hang: number) =>
    hang >= 0 && hang < Infinity ? { ...s, heelDepth: hang + HEEL_SINK } : s;
  const kept = backed(seat, gap);
  const view = seatScene(surfaces, geometry, cuts)?.along(seat.anchor.rest);
  const point = view?.visible
    .get(seat.location)
    ?.find((p) => distance(p.at, contact) < 1e-4);
  if (!view || !point) return kept;
  const next = view.samples[point.pixel + 1];
  const seam = edge(cuts, S.LEFT_TORSO, -1);
  if (
    !next ||
    next.section !== seat.section ||
    next.group !== seat.group ||
    next.at[0] <= x ||
    next.at[2] !== z ||
    seam === undefined
  )
    return kept;
  const { anchor } = makeSeat(
    { sample: next, score: 0, forward, up, scale },
    seat.id,
  );
  const shifted = { ...seat, anchor };
  const less = heelGap(shifted);
  return less < gap && groupBounds(drawn(shifted), G.Upper).hi[0] < seam
    ? backed(shifted, less)
    : kept;
}

/** How far the cover reaches past the trimmed cap on every side, so that its
 * beveled edge falls beside the cap, and the clearance of its face in front
 * of the cap's highest corner. Both in seat units. */
const CAP_OVERHANG = 0.06;
const CAP_LIFT = 0.01;

/** The cap leans with the chest plate, but the seat faces straight ahead.
 * Return how far the cap's highest corner stands in front of its center.
 * Read the corners of the flat face itself: a point sampled near its edge
 * can already miss it and land on the lower armor around it. The face must
 * match the measured size within 2%, tighter than the barrel pairing between
 * detail levels, and lean less than about 3 degrees. */
function capRise(
  surfaces: IStripResult['surfaces'],
  [x, y, z]: readonly [number, number, number],
  { width, height }: { readonly width: number; readonly height: number },
): number | undefined {
  const { points, mesh } = wellGraph(stripMesh(surfaces, G.Upper));
  const { shell, triangle, depth } = frontFace(mesh, undefined, x, z, 1);
  if (shell === undefined || triangle === undefined) return;
  if (Math.abs(depth - y) > 1e-3) return;
  const face = [0, 1, 2].map((k) => points[mesh.indices[3 * triangle + k]]);
  const plane = new Plane().setFromCoplanarPoints(face[0], face[1], face[2]);
  const cap = new Box3();
  for (const [i, v] of mesh.indices.entries()) {
    const p = points[v];
    if (
      mesh.shellByTriangle[Math.floor(i / 3)] === shell &&
      Math.abs(p.x - x) <= 0.51 * width &&
      Math.abs(p.z - z) <= 0.51 * height &&
      Math.abs(plane.distanceToPoint(p)) < 1e-3
    )
      cap.expandByPoint(p);
  }
  const size = cap.getSize(new Vector3());
  const rise = cap.max.y - y;
  if (size.x < 0.98 * width || size.z < 0.98 * height || rise > 0.03 * height)
    return;
  return rise;
}

/** Every Clint body loses its centre-torso laser housing, and the CLNT-6S
 * carries no centre-torso weapon. Close the trimmed cap with a flush armour
 * cover whenever that seat is empty. On a recognised chest seat, a cap that
 * cannot be measured or a cover that would cross a torso seam is an error:
 * skipping it would leave the bare cap showing on a body that still counts
 * as clear. A covered seat is no longer moved by the socket contact retry. */
function coverChestCap(
  seat: ISeatHardpoint,
  size: NonNullable<IStripResult['estimatedLeftLaserSize']>,
  { surfaces, cuts }: IChestPlate,
): ISeatHardpoint {
  const { origin, forward, up, scale } = seat.anchor.rest;
  if (
    seat.location !== L.CENTER_TORSO ||
    seat.section !== S.CENTER_TORSO ||
    seat.facing !== HardpointFacing.FRONT ||
    seat.group !== G.Upper ||
    !seat.barrelFit?.estimated ||
    seat.podFace ||
    seat.emptyCover ||
    seat.saddle ||
    seat.weaponLayouts ||
    forward[1] !== 1 ||
    up[2] !== 1
  )
    return seat;
  const width = size.width / scale + 2 * CAP_OVERHANG,
    height = size.height / scale + 2 * CAP_OVERHANG;
  const rise = capRise(surfaces, seatContact(seat), size);
  const left = edge(cuts, S.LEFT_TORSO, -1),
    right = edge(cuts, S.RIGHT_TORSO, 1);
  if (
    rise === undefined ||
    left === undefined ||
    right === undefined ||
    origin[0] - (width * scale) / 2 <= left ||
    origin[0] + (width * scale) / 2 >= right
  )
    throw Error('Clint chest cover does not fit the trimmed cap: ' + seat.id);
  return {
    ...seat,
    emptyCover: {
      width,
      height,
      depth: HEEL_INSET + rise / scale + CAP_LIFT,
      material: M.Armor,
    },
  };
}

/** Estimate the left laser's size from its center-torso twin. Keep its own
 * aim and section. Mirroring the right port would cross the torso seam. */
export function fitClintLaser(
  original: readonly ISeatHardpoint[],
  size: IStripResult['estimatedLeftLaserSize'],
  plate: IChestPlate,
): readonly ISeatHardpoint[] {
  if (!size) return original;
  const seats = original.map((s) => coverChestCap(s, size, plate));
  const left = seats.filter(
    (s) => s.location === L.LEFT_TORSO && s.facing === HardpointFacing.FRONT,
  );
  const [seat] = left;
  if (
    left.length !== 1 ||
    seat.section !== S.LEFT_TORSO ||
    seat.group !== G.Upper ||
    seat.barrelFit ||
    seat.podFace ||
    seat.emptyCover ||
    seat.saddle ||
    seat.weaponLayouts
  )
    return seats;
  const { scale } = seat.anchor.rest;
  const barrelFit = {
    estimated: true as const,
    width: size.width / scale,
    height: size.height / scale,
    front: HEEL_INSET + size.reach / scale,
  };
  const fitted = seatOnPlate({ ...seat, barrelFit }, plate);
  return seats.map((s) => (s === seat ? fitted : s));
}
