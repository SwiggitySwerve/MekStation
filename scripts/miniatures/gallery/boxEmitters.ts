/**
 * A pair of armored boxes can enclose separate square emitter cartridges.
 * Only the cartridges and their captive rear fittings leave the print.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { barrelFaces, section, type Face } from './barrelAxis';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
const missing = removalShortfall({ location: L.RIGHT_ARM, rear: false }, 0, 2);

/** The side rails project beyond the firing face. Use the square rim
 * between them, allowing the coarse print to lose one inner corner only
 * when the outer corner on that same plane still confirms the quadrant. */
function squareRim(faces: readonly Face[], x: number, z: number, size: number) {
  const points = [...new Set(faces.flat())].filter(
    (p) => Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < 0.32 * size,
  );
  if (!points.length) return;
  const y = Math.max(...points.map((p) => p.y));
  const half = points.filter((p) => y - p.y < 0.001 * size);
  const corners = new Map<number, number>();
  for (const p of half) {
    const dx = p.x - x,
      dz = p.z - z;
    if (
      Math.abs(Math.abs(dx) - Math.abs(dz)) > 0.01 * size ||
      Math.abs(dx) < 0.2 * size
    )
      return;
    const q = 2 * Number(dx > 0) + Number(dz > 0);
    corners.set(
      q,
      Math.min(corners.get(q) ?? Infinity, Math.abs(dx), Math.abs(dz)),
    );
  }
  const lengths = [...corners.values()];
  const radius = Math.min(...lengths);
  if (
    corners.size !== 4 ||
    lengths.filter((t) => t - radius < 0.01 * size).length < 3
  )
    return;
  return { y, width: radius * 2 };
}

function emitter(
  mesh: IStripMesh,
  contacts: ShellContacts,
  shell: Shell,
  bodyHeight: number,
) {
  const { lo, hi, id } = shell;
  const width = span(shell, 0),
    height = span(shell, 2);
  if (
    lo[0] < 0.2 * bodyHeight ||
    lo[1] < 0.2 * bodyHeight ||
    height < 0.025 * bodyHeight ||
    height > 0.07 * bodyHeight ||
    width < 1.1 * height ||
    width > 1.5 * height ||
    span(shell, 1) < 2 * height ||
    shell.triangles.some((f) => mesh.materialByTriangle[f] !== M.Weapon)
  )
    return;
  const x = (lo[0] + hi[0]) / 2,
    z = (lo[2] + hi[2]) / 2;
  const part = { kind: 'shell' as const, shell: id, lo, hi };
  const faces = barrelFaces(mesh, part, 1);
  const rim = squareRim(faces, x, z, height);
  if (!rim) return;
  const right = new Vector3(1, 0, 0),
    forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1);
  // Confirm a straight shaft with a constant cross section running into
  // the centered rim. A shifted or rolled bezel cannot establish an axis.
  for (const t of [0.15, 0.35, 0.55]) {
    const cut = section(faces, forward, lo[1] + t * span(shell, 1), right, up);
    if (
      !cut ||
      Math.hypot(cut.x - x, cut.z - z, cut.width - width, cut.height - height) >
        0.01 * height
    )
      return;
  }
  const support = frontFace(mesh, part, x, z, 1);
  const hit = frontFace(mesh, undefined, x, z, 1);
  const reach = rim.y - support.depth;
  if (
    support.shell === undefined ||
    hit.shell !== id ||
    hit.depth <= support.depth ||
    Math.abs(hit.depth - rim.y) > 0.2 * rim.width ||
    reach < 0.5 * rim.width ||
    reach > 1.2 * rim.width
  )
    return;
  const housing = mesh.shells[support.shell];
  if (
    hi[1] >= housing.hi[1] ||
    !housing.triangles.some((f) => mesh.materialByTriangle[f] === M.Armor)
  )
    return;
  const neighbors = contacts.neighbors(id);
  if (neighbors.length !== 2 || !neighbors.includes(housing.id)) return;
  const back = mesh.shells[neighbors.find((n) => n !== housing.id)!];
  if (
    back.lo[1] >= lo[1] ||
    back.hi[1] >= support.depth ||
    contacts.neighbors(back.id).length !== 1 ||
    back.triangles.some((f) => mesh.materialByTriangle[f] !== M.Weapon)
  )
    return;
  const triangles = [...shell.triangles, ...back.triangles];
  const root: IRemoval = {
    location: L.RIGHT_ARM,
    rear: false,
    kind: 'shell',
    center: [x, support.depth, z],
    width: rim.width,
    height: rim.width,
    reach,
    axis: {
      frame: {
        origin: [x, rim.y, z],
        forward: forward.toArray(),
        up: up.toArray(),
        scale: 1,
      },
      width: rim.width,
      height: rim.width,
      reach,
    },
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return { root, triangles, housing };
}

function measure({
  surfaces,
  removals,
  warnings,
}: IStripResult): IStripResult | undefined {
  if (
    !warnings.includes(missing) ||
    removals.some((r) => batteryArms.includes(r.location))
  )
    return;
  const mesh = stripMesh(surfaces, G.Upper),
    contacts = new ShellContacts(mesh);
  const { height } = galleryBounds(surfaces);
  const found = mesh.shells.flatMap((s) => {
    const observed = emitter(mesh, contacts, s, height);
    return observed ? [observed] : [];
  });
  if (found.length !== 2) return;
  const [a, b] = found;
  const one = a.root,
    two = b.root;
  if (
    a.housing === b.housing ||
    !contacts.neighbors(a.housing.id).includes(b.housing.id) ||
    Math.abs(one.center[2] - two.center[2]) < 2 * one.width ||
    Math.hypot(
      one.center[0] - two.center[0],
      one.center[1] - two.center[1],
      one.width - two.width,
      one.axis!.reach - two.axis!.reach,
    ) >
      0.02 * one.width
  )
    return;
  const edits = new StripEdits(mesh);
  if (!edits.remove([...a.triangles, ...b.triangles])) return;
  return {
    surfaces: edits.apply(surfaces),
    removals: [...removals, one, two],
    warnings: warnings.filter((w) => w !== missing),
  };
}

export function pairedBoxEmitters(
  base: IArmStrips,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (status.issues) return;
  const guns = status.weapons.filter(
    (w) => w.location === L.RIGHT_ARM || w.location === L.LEFT_ARM,
  );
  if (
    guns.length !== 2 ||
    guns.some(
      (w) =>
        w.location !== L.RIGHT_ARM ||
        w.isRearMounted !== false ||
        w.style !== 'laser.re-engineered.s3',
    )
  )
    return;
  const high = measure(base.high);
  const low = high && measure(base.low);
  if (high && low) return confirmedArmStrips(high, low, [0, 2]);
}
