/**
 * Find a single bored arm cannon obscured by its pitch or its mounting gear.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelAxis,
  barrelFaces,
  barrelSupport,
  boreProbe,
  type IBarrelAxis,
} from './barrelAxis';
import {
  barrelShape,
  barrelShells,
  frontFace,
  supported,
  taperedInsert,
} from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { barrelRails } from './stripRails';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** Depth as a fraction of the measured shaft diameter, looking along
 * the bore. A closed piston has the opposite relief to an open muzzle. */
export function profile(
  mesh: IStripMesh,
  c: ICandidate,
  axis: IBarrelAxis,
): { center: number; rim: number[] } {
  const { width, height, frame } = axis;
  const forward = new Vector3().fromArray(frame.forward);
  const up = new Vector3().fromArray(frame.up);
  const right = forward.clone().cross(up);
  const probe = boreProbe(
    barrelFaces(mesh, c, 1),
    { width, height, forward, up, right },
    new Vector3().fromArray(frame.origin),
  );
  const size = Math.min(width, height);
  const center = probe(0, 0) / size;
  const rim = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4;
    return probe(0.35 * Math.cos(angle), 0.35 * Math.sin(angle)) / size;
  });
  return { center, rim };
}

interface IBore {
  readonly gun: ICandidate;
  readonly axis: IBarrelAxis;
  readonly fullRim: boolean;
}

function measuredBore(
  mesh: IStripMesh,
  p: IProtrusion,
  height: number,
  reaching = false,
): IBore | undefined {
  const part = mesh.shells[p.shell];
  if (
    p.kind !== 'shell' ||
    p.insert !== undefined ||
    p.openings ||
    p.twin ||
    span(part, 1) < 1.5 * Math.max(span(part, 0), span(part, 2))
  )
    return;
  const gun = supported(mesh, p, 1, height);
  if (gun?.support === undefined || nestedTubes(mesh, gun, 1).length) return;
  const axis = barrelAxis(mesh, gun, 1);
  if (!axis || barrelRails(mesh, gun, axis).length) return;
  const {
    width: w,
    height: h,
    frame: {
      origin: [x, y, z],
    },
  } = axis;
  const size = Math.max(w, h);
  const backing = mesh.shells[gun.support];
  // Use the measured transverse dimensions but still enforce the original
  // projected span and length limits. A long tilted box alone proves nothing.
  if (
    !barrelShape({ ...p, ring: { lo: [0, 0, 0], hi: [w, 0, h] } }, height) ||
    Math.min(w, h) < size * 0.8 ||
    span(part, 1) < 3 * size ||
    axis.reach < 1.5 * size ||
    span(backing, 0) < 1.4 * size ||
    span(backing, 2) < 1.4 * size ||
    y - backing.hi[1] < (reaching ? -0.2 : 0.4) * size ||
    frontFace(mesh, undefined, x, z, 1).shell !== gun.shell
  )
    return;
  const { center, rim } = profile(mesh, gun, axis);
  const edges = rim.filter((d) => d < center - 0.02);
  if (!(center > 0.05 && center < 0.4) || edges.length < (reaching ? 6 : 2))
    return;
  return { gun, axis, fullRim: edges.length === rim.length };
}

/** Accounting for a second forward shaft requires a full raised lip on
 * the chosen gun and a closed, convex nose on its shorter parallel ram.
 * The ram must physically meet both the gun and its surviving housing. */
function closedRam(
  mesh: IStripMesh,
  bore: IBore,
  other: ICandidate,
  contacts: ShellContacts,
) {
  const { gun, axis, fullRim } = bore;
  if (
    !fullRim ||
    other.support !== gun.support ||
    !contacts.neighbors(other.shell).includes(gun.shell)
  )
    return false;
  const ram = barrelAxis(mesh, other, 1);
  if (
    !ram ||
    ram.reach > axis.reach * 0.5 ||
    ram.width >= axis.width ||
    Math.hypot(...ram.frame.forward.map((v, i) => v - axis.frame.forward[i])) >
      0.05
  )
    return false;
  const { center, rim } = profile(mesh, other, ram);
  return (
    center < 0.025 && rim.every((d) => Number.isFinite(d) && d > center + 0.08)
  );
}

function retained(
  mesh: IStripMesh,
  bore: IBore,
  other: ICandidate,
  contacts: ShellContacts,
) {
  const { gun, axis } = bore;
  const housing = gun.support!;
  const links = contacts.neighbors(other.shell);
  if (
    other.insert !== undefined ||
    other.fittings ||
    other.twin ||
    other.openings ||
    !links.includes(housing)
  )
    return false;
  const part = mesh.shells[other.shell];
  if (part.hi[1] >= gun.center[1] - 0.25 * axis.width)
    return other.kind === 'shell' && closedRam(mesh, bore, other, contacts);
  // Rear fittings share another physical connection with the barrel.
  // A proposed trim must be a swept strut completely behind its breech.
  if (
    barrelAxis(mesh, other, 1) ||
    barrelSupport(mesh, other, 1) ||
    !links.some(
      (id) => id !== housing && contacts.neighbors(gun.shell).includes(id),
    )
  )
    return false;
  return (
    other.kind === 'shell' ||
    (part.hi[1] < gun.lo[1] &&
      span(part, 2) > 2 * span(part, 0) &&
      span(part, 2) > 0.55 * span(part, 1))
  );
}

function heavyGun(loadout: readonly IMiniatureMount[], location: L) {
  const styles = loadout
    .filter((m) => m.location === location && !m.isRearMounted)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  return (
    styles.length === 1 &&
    ['autocannon', 'gauss', 'ppc'].includes(parseStyle(styles[0]).family)
  );
}

/** A tapered insert may be attached to both the forearm and a buried
 * collar. Prove all three contacts before taking it with its sleeve.
 * Keep the collar, including any wholly embedded backing disk. */
function bridgedInsert(mesh: IStripMesh, gun: ICandidate) {
  const match = taperedInsert(mesh, gun, 1);
  if (!match?.offset) return;
  const { core: part } = match;
  const contacts = new ShellContacts(mesh);
  const main = mesh.shells[gun.shell],
    housing = gun.support!;
  const links = contacts.neighbors(main.id);
  const forward = links.filter(
    (id) => id !== housing && mesh.shells[id].hi[1] > gun.center[1],
  );
  if (forward.length !== 1 || forward[0] !== part.id) return;
  const peers = contacts.neighbors(part.id);
  const collar = peers.find((id) => id !== main.id && id !== housing);
  if (
    peers.length !== 3 ||
    !peers.includes(housing) ||
    collar === undefined ||
    !links.includes(collar) ||
    mesh.shells[collar].hi[1] >= gun.center[1] ||
    !contacts.neighbors(collar).includes(housing) ||
    part.lo[1] <= main.lo[1] ||
    part.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return;
  return { ...gun, fittings: [part.id] };
}

/** On a deeply crouched print both arms may be below the normal window.
 * Require a distinct outboard forearm and a visible, open bore ahead of
 * the actual cockpit on each side. Never use a lone projection as evidence. */
function reachingBores(
  mesh: IStripMesh,
  height: number,
  eye: ReturnType<typeof groupBounds>,
  location: L,
) {
  const projections = mesh.shells.flatMap(({ id, lo, hi }): IProtrusion[] => {
    if (
      hi[2] >= eye.lo[2] ||
      lo[1] <= 0 ||
      hi[1] <= eye.hi[1] + 0.2 * height ||
      (lo[0] <= eye.hi[0] && hi[0] >= eye.lo[0])
    )
      return [];
    return [{ shell: id, kind: 'shell', lo, hi }];
  });
  const pieces = projections.filter(
    (p) =>
      barrelShape(p, height) &&
      !mesh.shells[p.shell].triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  const ordinary = barrelShells(mesh, pieces, 1, height);
  // Tilt can move an extra shaft outside the ordinary shape limits.
  // Every projection must be a proven gun, its insert or its housing.
  const unresolved = new Set(projections.map((p) => p.shell));
  const arms = new Map<L, ICandidate>();
  for (const piece of pieces) {
    const found = measuredBore(mesh, piece, height, true);
    if (!found) continue;
    const { gun, axis } = found;
    const side = gun.center[0] < 0 ? L.LEFT_ARM : L.RIGHT_ARM;
    const arm = mesh.shells[gun.support!];
    if (
      arms.has(side) ||
      arm.hi[2] >= eye.lo[2] ||
      (side === L.LEFT_ARM ? arm.hi[0] >= eye.lo[0] : arm.lo[0] <= eye.hi[0]) ||
      gun.center[1] < eye.hi[1] + axis.width
    )
      return;
    const resolved = ordinary.some(
      (p) => p.shell === gun.shell && p.insert === undefined,
    )
      ? gun
      : bridgedInsert(mesh, gun);
    if (!resolved) return;
    arms.set(side, resolved);
    unresolved.delete(gun.shell);
    unresolved.delete(arm.id);
    for (const id of resolved.fittings ?? []) unresolved.delete(id);
  }
  if (arms.size === 2 && !unresolved.size) return arms.get(location);
}

/** Called only for one front-facing gun. Never rank by reach. */
export function frontArmBore(
  mesh: IStripMesh,
  candidates: readonly ICandidate[],
  separate: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  location: L,
  lowEye?: ReturnType<typeof groupBounds>,
): ICandidate | undefined {
  if (candidates.length === 1 || !heavyGun(loadout, location)) return;
  const whole = candidates.filter((c) => c.kind === 'shell');
  const options = separate.flatMap((p) => {
    const existing = whole.find((c) => c.shell === p.shell);
    if (!existing && barrelShape(p, height)) return [];
    return measuredBore(mesh, existing ?? p, height) ?? [];
  });
  if (
    !candidates.length &&
    !options.length &&
    lowEye?.has &&
    heavyGun(loadout, location === L.LEFT_ARM ? L.RIGHT_ARM : L.LEFT_ARM)
  )
    return reachingBores(mesh, height, lowEye, location);
  if (options.length !== 1) return;
  const [bore] = options;
  const contacts = new ShellContacts(mesh);
  if (
    candidates.every((c) =>
      c.shell === bore.gun.shell
        ? c.kind === 'shell'
        : retained(mesh, bore, c, contacts),
    )
  )
    return bore.gun;
}
