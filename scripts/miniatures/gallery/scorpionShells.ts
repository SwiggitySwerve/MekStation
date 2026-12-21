/**
 * Recover both deep bores of a rigid quad's single left-torso autocannon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IStockShellFit, IStockShellPair } from './stockShellPairs';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  boreProbe,
  roundRing,
  seatedBarrel,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree, pairedBarrel } from './barrels';
import { frontFace, supported } from './stripCandidates';
import { nestedTubes } from './stripComposite';
import { galleryBounds, stripMesh } from './stripMesh';
import { shellWitness } from './stripShellGeometry';

type Body = IStripResult['surfaces'];
const style = 'autocannon.ultra.s3.r20';

/** A single molding contains the two bores. Each must have a distinct,
 * planar circular floor, opposite front rim witnesses and a clear path
 * through the whole insert. Measure aim from the floor plane itself. */
function mouths(
  faces: readonly Face[],
  assembly: readonly Face[],
  tip: Vector3,
  width: number,
) {
  const right = new Vector3(1, 0, 0),
    forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1);
  const basis = { right, forward, up, width: 1, height: 1 };
  const sleeve = boreProbe(faces, basis, tip),
    full = boreProbe(assembly, basis, tip);
  const vertices = [...new Set(faces.flat())];
  const holes: IBarrelAxis[] = [];
  if (full(0, 0) > width * 0.05) return;
  for (const side of [-1, 1]) {
    const depth = sleeve((side * width) / 4, 0);
    if (!(depth > 0.75 * width && depth < 1.25 * width)) return;
    const floor = vertices.filter(
      (p) =>
        side * (p.x - tip.x) > 0 &&
        Math.abs(tip.y - p.y - depth) < 0.0001 * width,
    );
    if (floor.length < 4) return;
    const ring = roundRing(floor, Math.PI * 0.75);
    if (!ring) return;
    const { x, z, radius } = ring;
    const dx = x - tip.x,
      dz = z - tip.z;
    if (
      Math.abs(dx - (side * width) / 4) > 0.1 * width ||
      Math.abs(dz) > 0.05 * width ||
      radius < 0.12 * width ||
      radius > 0.2 * width ||
      Math.abs(dx) < 1.3 * radius
    )
      return;
    const lip = vertices.filter(
      (p) =>
        p.y === tip.y && Math.abs(ring.distance(p) / radius - 1.175) < 0.03,
    );
    if (!lip.some((a) => lip.some((b) => a.distanceTo(b) > 2 * radius))) return;
    const normal = Triangle.getNormal(
      floor[0],
      floor[1],
      floor[2],
      new Vector3(),
    );
    if (normal.y < 0) normal.negate();
    if (normal.y < 0.9999) return;
    for (let i = 0; i < 12; i++) {
      const angle = (i * Math.PI) / 6;
      const at = (r: number) =>
        full(
          dx + r * radius * Math.cos(angle),
          dz + r * radius * Math.sin(angle),
        );
      if (Math.abs(at(0.4) - depth) > 0.1 * radius || at(1.3) > depth / 3)
        return;
    }
    const origin = new Vector3(x, tip.y - depth, z).addScaledVector(
      normal,
      depth / normal.y,
    );
    holes.push({
      frame: {
        origin: origin.toArray(),
        forward: normal.toArray(),
        up: up.toArray(),
        scale: 1,
      },
      width: 2 * radius,
      height: 2 * radius,
      reach: depth / normal.y,
    });
  }
  return holes;
}

function measure(source: Body, root: IRemoval) {
  if (
    root.kind !== 'shell' ||
    root.rear ||
    root.capTriangles ||
    root.axis ||
    root.openings ||
    root.stockPiece ||
    !root.reach
  )
    return;
  const mesh = stripMesh(source, G.Lower);
  const [x, y, z] = root.center;
  const shells = mesh.shells.filter(
    (s) =>
      (s.lo[0] + s.hi[0]) / 2 === x &&
      (s.lo[2] + s.hi[2]) / 2 === z &&
      s.hi[1] === y + root.reach! &&
      s.hi[0] - s.lo[0] === root.width &&
      s.hi[2] - s.lo[2] === root.height,
  );
  if (shells.length !== 1) return;
  const [shell] = shells;
  const part = {
    kind: 'shell' as const,
    shell: shell.id,
    lo: shell.lo,
    hi: shell.hi,
  };
  const insert = frontFace(mesh, part, x, z, 1).shell;
  if (insert === undefined) return;
  const core = mesh.shells[insert];
  if (!core.lo.every((v, i) => v > shell.lo[i] && core.hi[i] < shell.hi[i]))
    return;
  const gun = supported(
    mesh,
    { ...part, insert },
    1,
    galleryBounds(source).height,
  );
  if (!gun || gun.reach !== root.reach) return;
  const tubes = nestedTubes(mesh, gun, 1);
  if (tubes.length + shell.triangles.length !== root.removedTriangles) return;
  const ids = new Set([shell.id, ...tubes.map((t) => mesh.shellByTriangle[t])]);
  const members = [...ids].map((i) => mesh.shells[i]);
  if (members.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))))
    return;
  const faces = barrelFaces(mesh, part, 1);
  const all = members.flatMap((s) =>
    s === shell ? faces : barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1),
  );
  const bores = mouths(faces, all, new Vector3(x, shell.hi[1], z), root.width);
  if (!bores) return;
  const [left, right] = bores;
  const a = new Vector3(...left.frame.origin),
    b = new Vector3(...right.frame.origin);
  const forward = new Vector3(...left.frame.forward),
    across = b.clone().sub(a).normalize();
  if (
    forward.distanceTo(new Vector3(...right.frame.forward)) > 0.001 ||
    Math.abs(left.width - right.width) > 0.01 * left.width ||
    Math.abs(left.reach - right.reach) > 0.01 * left.width
  )
    return;
  const up = across.clone().cross(forward).normalize();
  const end = a.clone().lerp(b, 0.5);
  const middle = end.clone().addScaledVector(forward, -0.3 * gun.reach);
  const cut = section(faces, forward, middle.dot(forward), across, up);
  if (
    !cut ||
    Math.hypot(cut.x - middle.dot(across), cut.z - middle.dot(up)) >
      0.02 * root.width
  )
    return;
  const axis = seatedBarrel(
    mesh,
    gun,
    faces,
    {
      middle,
      forward,
      right: across,
      up,
      width: cut.width,
      height: cut.height,
    },
    end,
  );
  if (!axis) return;
  const fitted: IStockShellFit = {
    ...root,
    axis,
    center: applyFrame(axis.frame, [0, -axis.reach, 0]),
    stockPiece: { style, shells: members.map(shellWitness) },
    sleeveWells: 2,
    measuredMouths: bores.map(({ frame, width }) => ({
      origin: frame.origin,
      direction: frame.forward,
      radius: width / 2,
    })),
  };
  return { fitted, bores };
}

export function pairedScorpionShells(
  studio: Body,
  board: Body,
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: Pick<IGalleryGeometry, 'configuration' | 'rigid'>,
  status: Pick<ReturnType<typeof rosterStatus>, 'weapons' | 'issues'>,
): ReadonlyMap<IRemoval, IStockShellPair> | undefined {
  if (!geometry.rigid || geometry.configuration !== C.QUAD || status.issues)
    return;
  const weapons = status.weapons.filter((w) => w.location === L.LEFT_TORSO);
  const left = [...pairs].filter(([b]) => b.location === L.LEFT_TORSO);
  if (
    weapons.length !== 1 ||
    weapons[0].style !== style ||
    weapons[0].isRearMounted !== false ||
    left.length !== 1
  )
    return;
  const [[lo, hi]] = left;
  const a = measure(studio, hi),
    b = a && measure(board, lo);
  if (!a || !b || !a.bores.every((r, i) => barrelAxesAgree(r, b.bores[i])))
    return;
  const axis = pairedBarrel(b.fitted, a.fitted);
  // The common seat uses the agreed studio frame. Each stock piece keeps
  // its own original mouth positions and the actual triangles at that level.
  if (axis)
    return new Map([[lo, { studio: a.fitted, board: { ...b.fitted, axis } }]]);
}
