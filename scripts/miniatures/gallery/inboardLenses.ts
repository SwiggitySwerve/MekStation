/**
 * A third barrel can sit in the forearm behind the two-lens casting. On
 * a reduced mesh the armor can close over its mouth. Require an exposed
 * studio bore AND a matching independent shaft in the same board housing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IBarrelAxis } from './barrelAxis';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { axialCounterpart } from './axialShell';
import { barrelAxis, barrelFaces, firstHit } from './barrelAxis';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { matchesLensShaft } from './stripPairedLenses';
import { StripSupports } from './stripSupports';

type Shell = IStripMesh['shells'][number];
export function inboardFit(
  board: IRemoval,
  studio: IRemoval,
): { studio: IRemoval; board: IRemoval } | undefined {
  const { axis } = studio;
  if (board.coverShift === undefined || !axis) return;
  const { frame } = axis;
  const origin = applyFrame(frame, [0, board.coverShift, 0]);
  return {
    studio,
    board: { ...board, axis: { ...axis, frame: { ...frame, origin } } },
  };
}
const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const shortfall = (arm: L, count: number) =>
  removalShortfall({ location: arm, rear: false }, count - 1, count);

function inspect(strip: IStripResult) {
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const contacts = new StripSupports(mesh);
  return {
    mesh,
    contacts,
    strip,
    height: galleryBounds(strip.surfaces).height,
  };
}
export type InboardLevel = ReturnType<typeof inspect>;

/** The two outboard plugs share a casting. Their only remaining neighbor
 * must be the containing arm. Require its support at both collar centers. */
function holdingArm({ mesh, contacts, strip }: InboardLevel, arm: L) {
  const pair = strip.removals.filter(
    (r) => r.location === arm && r.stackedLens,
  );
  if (pair.length !== 2) return;
  const faces = pair.map(({ center: [x, y, z] }) => {
    const hit = frontFace(mesh, undefined, x, z, 1);
    return Math.abs(hit.depth - y) < 1e-4 ? hit.shell : undefined;
  });
  const [id, other] = faces;
  if (id === undefined || id !== other) return;
  const peers = contacts.neighbors(id);
  if (peers.length !== 1) return;
  return { shell: mesh.shells[peers[0]], pair };
}

function inside(s: Shell, arm: Shell) {
  return arm.lo.every((v, i) => s.lo[i] > v && s.hi[i] < arm.hi[i]);
}

function measured(level: InboardLevel, arm: L) {
  const holding = holdingArm(level, arm);
  if (!holding) return;
  const { shell, pair } = holding;
  const { mesh, contacts } = level;
  const [a, b] = pair;
  if (!a.axis || !b.axis) return;
  const diameter = a.axis.width;
  const possible = contacts.neighbors(shell.id).flatMap((id) => {
    const lens = mesh.shells[id];
    if (
      !inside(lens, shell) ||
      contacts.neighbors(id).length !== 1 ||
      lens.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return [];
    const { lo, hi } = lens;
    const p = supported(
      mesh,
      { shell: id, kind: 'shell', lo, hi },
      1,
      level.height,
      true,
    );
    if (
      !p ||
      p.support !== shell.id ||
      p.reach > diameter * 0.25 ||
      Math.abs(p.center[0]) >= Math.abs(a.center[0]) - diameter ||
      Math.abs(p.center[2] - Math.min(a.center[2], b.center[2])) > diameter ||
      frontFace(mesh, undefined, p.center[0], p.center[2], 1).shell !== id
    )
      return [];
    const axis = barrelAxis(mesh, p, 1);
    if (
      !axis ||
      Math.abs(axis.width - diameter) > diameter * 0.2 ||
      !pair.every(
        (s) =>
          Math.hypot(
            ...s.axis!.frame.forward.map((v, i) => v - axis.frame.forward[i]),
          ) < 0.02,
      ) ||
      !matchesLensShaft(mesh, p, axis)
    )
      return [];
    return [{ lens, axis }];
  });
  if (possible.length === 1) return possible[0];
}

/** Independently locate the shaft, armor and depth along the observed
 * muzzle ray. Preserve exposure relative to the local armor, not world Y. */
function covered(
  level: InboardLevel,
  shell: Shell,
  original: Shell,
  axis: IBarrelAxis,
  source?: IStripMesh,
) {
  const { mesh, contacts } = level;
  const { frame, width } = axis;
  const tolerance = width * 0.1;
  const matches = mesh.shells.filter(
    (s) =>
      inside(s, shell) &&
      s.lo.every(
        (v, i) =>
          Math.abs(v - original.lo[i]) < tolerance &&
          Math.abs(s.hi[i] - original.hi[i]) < tolerance,
      ),
  );
  if (matches.length !== 1) return;
  const [lens] = matches;
  // Beside an outboard rifle a simplified plate can intersect the shaft
  // with a sliver of the tip still visible. Require the same vertices and
  // both ends of the original shaft before accepting that shallow overlap.
  if (
    source &&
    axialCounterpart(source, mesh, original, frame, width, 0.8) !== lens
  )
    return;
  const { lo, hi, id } = lens;
  const middle = ((lo[1] + hi[1]) / 2 - frame.origin[1]) / frame.forward[1];
  const center = applyFrame(frame, [0, middle, 0]);
  const neighbors = contacts.neighbors(id);
  // A low-poly chord can be shorter than the original diameter. Match
  // three independent shaft sections to the actual board span, while
  // checking the center of every section against the studio bore line.
  const span = hi[0] - lo[0];
  if (
    lens.triangles.some((t) => mesh.protectedFaces.has(t)) ||
    Math.abs(span - width) > tolerance ||
    neighbors.some((n) => n !== shell.id) ||
    (!neighbors.length && !contacts.embedded(id, shell.id)) ||
    !matchesLensShaft(
      mesh,
      { lo, hi, shell: id, center },
      { ...axis, width: span },
    )
  )
    return;
  const forward = new Vector3(...frame.forward);
  const ray = new Ray(
    new Vector3(...frame.origin).addScaledVector(forward, width),
    forward.negate(),
  );
  const depth = (s: Shell) =>
    width - firstHit(ray, barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1));
  const cover = depth(shell),
    tip = depth(lens);
  const shift = cover + axis.reach;
  if (
    Math.abs(tip) > (source ? width * 0.15 : tolerance) ||
    cover < tip - (source ? width * 0.03 : 0) ||
    cover - tip > width * 0.15 ||
    shift <= 0 ||
    shift > width * 0.16
  )
    return;
  const anchor = applyFrame(frame, [0, cover, 0]);
  const hit = frontFace(
    mesh,
    { shell: id, lo, hi, kind: 'shell' },
    anchor[0],
    anchor[2],
    1,
  );
  if (hit.shell !== shell.id || Math.abs(hit.depth - anchor[1]) > 1e-4) return;
  return { lens, shift };
}

function remove(
  level: InboardLevel,
  items: readonly { arm: L; lens: Shell; axis: IBarrelAxis; shift?: number }[],
  count: number,
): IStripResult | undefined {
  const { mesh, strip } = level;
  const edits = new StripEdits(mesh);
  if (!edits.remove(items.flatMap((i) => i.lens.triangles))) return;
  const extra = items.map(({ arm, lens, axis, shift }): IRemoval => {
    const { frame, reach, width, height } = axis;
    return {
      location: arm,
      rear: false,
      kind: 'shell',
      center: applyFrame(frame, [0, (shift ?? 0) - reach, 0]),
      width,
      height,
      reach,
      ...(shift === undefined ? { axis } : { coverShift: shift }),
      removedTriangles: lens.triangles.length,
      capTriangles: 0,
    };
  });
  return {
    surfaces: edits.apply(strip.surfaces),
    removals: [...strip.removals, ...extra],
    warnings: strip.warnings.filter(
      (w) => !items.some((i) => shortfall(i.arm, count) === w),
    ),
  };
}

/** Leave both strips untouched unless both arms corroborate one another.
 * The board contact is a fit against armor, never a second observed bore. */
export function inboardLenses(
  high: IStripResult,
  low: IStripResult,
): { high: IStripResult; low: IStripResult } | undefined {
  if (![high, low].every((strip) => strip.removals.some((r) => r.stackedLens)))
    return;
  return fitInboardPair(
    high,
    low,
    3,
    measured,
    (level, arm) => holdingArm(level, arm)?.shell,
  );
}

export function fitInboardPair(
  high: IStripResult,
  low: IStripResult,
  count: 2 | 3,
  observe: (
    level: InboardLevel,
    arm: L,
  ) => { lens: Shell; axis: IBarrelAxis } | undefined,
  housing: (level: InboardLevel, arm: L) => Shell | undefined,
): { high: IStripResult; low: IStripResult } | undefined {
  if (
    ![high, low].every((strip) =>
      arms.every((arm) => strip.warnings.includes(shortfall(arm, count))),
    )
  )
    return;
  const studio = inspect(high),
    board = inspect(low);
  const items = [];
  for (const arm of arms) {
    const p = observe(studio, arm),
      shell = housing(board, arm);
    if (!p || !shell) return;
    const q = covered(
      board,
      shell,
      p.lens,
      p.axis,
      count === 2 ? studio.mesh : undefined,
    );
    if (!q) return;
    items.push({ arm, ...p, board: q });
  }
  const [a, b] = items.map((p) => p.axis);
  const [x, y, z] = a.frame.origin,
    right = b.frame.origin;
  if (
    Math.abs(x + right[0]) > a.width * 0.2 ||
    Math.abs(y - right[1]) > a.width * 0.1 ||
    Math.abs(z - right[2]) > a.width * 0.65 ||
    Math.abs(a.width - b.width) > a.width * 0.1
  )
    return;
  const upper = remove(studio, items, count);
  const lower = remove(
    board,
    items.map(({ arm, axis, board }) => ({ arm, axis, ...board })),
    count,
  );
  if (upper && lower) return { high: upper, low: lower };
}
