/**
 * A pair of inset laser lenses share one rectangular casting. Restore the
 * nearby tapered armor tabs when the broad search mistook them for guns.
 * No tab, pressure plate or opposite-side lens supplies a firing direction.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { rackShape } from '@/components/gameplay/miniatureAssets/weapons/racks';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IBarrelAxis } from './barrelAxis';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { barrelFaces, section } from './barrelAxis';
import { printedPart } from './printedInsert';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO];
const rack = rackShape({ variant: 'lrm', size: 2, rating: 15 });
type Shell = IStripMesh['shells'][number];

function wedge(mesh: IStripMesh, part: Shell) {
  const points = [
    ...new Set(barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1).flat()),
  ];
  const back = points.filter((p) => p.y === part.lo[1]);
  const edge = points.filter((p) => p.y === part.hi[1]);
  return (
    back.length === 4 &&
    edge.length >= 2 &&
    edge.length <= 4 &&
    points.length === edge.length + back.length &&
    back.every(
      (p) =>
        (p.x === part.lo[0] || p.x === part.hi[0]) &&
        (p.z === part.lo[2] || p.z === part.hi[2]),
    ) &&
    edge.every((p) => part.hi[2] - p.z < span(part, 2) / 4)
  );
}

function lenses(
  mesh: IStripMesh,
  bare: IStripMesh,
  part: Shell,
  block: IRemoval,
  studio: boolean,
) {
  const [x, y, z] = block.center;
  const pitch = block.width / 2;
  const end = part.hi[1];
  if (
    Math.abs(pitch - block.height) > 0.02 * pitch ||
    span(part, 1) < 3 * pitch ||
    end - y > 0.5 * pitch ||
    end - y < 0.25 * pitch
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1);
  const points = [...new Set(faces.flat())];
  const up = new Vector3(0, 0, 1),
    forward = new Vector3(0, 1, 0),
    right = new Vector3(1, 0, 0);
  for (const t of [0.2, 0.5, 0.8]) {
    const cut = section(
      faces,
      forward,
      part.lo[1] + t * span(part, 1),
      right,
      up,
    );
    if (
      !cut ||
      Math.hypot(cut.x - x, cut.z - z) > 0.1 * pitch ||
      Math.abs(cut.width - block.width) > 0.15 * pitch ||
      Math.abs(cut.height - pitch) > 0.2 * pitch
    )
      return;
  }
  const roots: IRemoval[] = [];
  // The strip removes the entire casting once. Attribute each source face
  // once to the nearest lens, including triangles across the reduced seam.
  const left = faces.filter((f) => f[0].x + f[1].x + f[2].x < 3 * x).length;
  const backing = frontFace(bare, undefined, x, z, 1);
  if (
    backing.shell === undefined ||
    Math.abs(backing.depth - y) > 0.001 * pitch
  )
    return;
  for (const sign of [-1, 1]) {
    const cx = x + (sign * pitch) / 2;
    const hit = frontFace(mesh, undefined, cx, z, 1);
    const root = frontFace(bare, undefined, cx, z, 1);
    if (
      hit.shell !== part.id ||
      hit.depth <= y ||
      end - hit.depth > 0.13 * pitch ||
      root.shell !== backing.shell ||
      Math.abs(root.depth - y) > 0.001 * pitch
    )
      return;
    // Each dome supplies its own curved face on studio. Require surviving
    // points on the same round shoulder of each simplified lens.
    const middle = points.filter(
      (p) =>
        end - p.y < pitch * 0.18 &&
        Math.hypot(p.x - cx, p.z - z) < 0.33 * pitch,
    );
    if (middle.length < 2) return;
    let axis: IBarrelAxis | undefined;
    if (studio) {
      for (const [dx, dz] of [
        [0, 0.26],
        [0.26, 0],
        [0, -0.26],
        [-0.26, 0],
      ]) {
        const rim = frontFace(
          mesh,
          undefined,
          cx + dx * pitch,
          z + dz * pitch,
          1,
        );
        if (
          rim.shell !== part.id ||
          hit.depth - rim.depth < 0.035 * pitch ||
          hit.depth - rim.depth > 0.2 * pitch
        )
          return;
      }
      const frame = points.filter(
        (p) => sign * (p.x - x) > 0 && end - p.y < pitch * 0.005,
      );
      const width =
        Math.max(...frame.map((p) => p.x)) - Math.min(...frame.map((p) => p.x));
      const height =
        Math.max(...frame.map((p) => p.z)) - Math.min(...frame.map((p) => p.z));
      if (
        Math.min(width, height) < 0.8 * pitch ||
        Math.max(width, height) > 0.95 * pitch
      )
        return;
      axis = {
        frame: {
          origin: [cx, end, z],
          forward: forward.toArray(),
          up: up.toArray(),
          scale: 1,
        },
        width,
        height,
        reach: end - y,
      };
    }
    // A replacement box rack must stay within this lens's rim. Changing
    // plug scale does not change a measured gun's tip, depth or diameter.
    roots.push({
      location: block.location,
      kind: 'shell',
      rear: false,
      center: [cx, y, z],
      width: pitch,
      height: pitch,
      reach: end - y,
      removedTriangles: sign < 0 ? left : faces.length - left,
      capTriangles: 0,
      ...(axis ? { axis, maxPlugScale: axis.width / rack.w } : {}),
    });
  }
  return roots;
}

function inspect(
  original: IStripResult['surfaces'],
  strip: IStripResult,
  studio: boolean,
): IStripResult | undefined {
  const mesh = stripMesh(original, G.Upper),
    bare = stripMesh(strip.surfaces, G.Upper);
  const missing = mesh.shells.filter(
    (s) => !witnessedShell(bare, shellWitness(s)),
  );
  const restored = new Set<Shell>();
  const roots = strip.removals.filter((r) => !sides.includes(r.location));
  for (const location of sides) {
    const side = strip.removals
      .filter((r) => r.location === location)
      .sort((a, b) => a.width - b.width);
    if (
      side.length !== 2 ||
      side.some((r) => r.openings || r.stockPiece || r.twin)
    )
      return;
    const [tab, block] = side;
    const piece = printedPart(mesh, tab),
      bank = printedPart(mesh, block);
    if (
      !piece ||
      !bank ||
      !missing.includes(piece) ||
      !missing.includes(bank) ||
      Math.abs(tab.center[0]) <= Math.abs(block.center[0]) + block.width ||
      tab.width >= block.height ||
      !wedge(mesh, piece)
    )
      return;
    const cells = lenses(mesh, bare, bank, block, studio);
    if (!cells) return;
    restored.add(piece);
    roots.push(...cells);
  }
  // Reproduce the previous strip exactly before retaining either tab. This
  // excludes trims and repairs which cannot be reconstructed from shell IDs.
  const before = new StripEdits(mesh);
  if (
    !before.remove(missing.flatMap((s) => s.triangles)) ||
    surfaceDigest(before.apply(original)) !== surfaceDigest(strip.surfaces)
  )
    return;
  const edits = new StripEdits(mesh);
  if (
    !edits.remove(
      missing.filter((s) => !restored.has(s)).flatMap((s) => s.triangles),
    )
  )
    return;
  return {
    surfaces: edits.apply(original),
    removals: roots,
    warnings: strip.warnings,
  };
}

export function pairedChestPairs(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  base: { high: IStripResult; low: IStripResult },
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | {
      high: IStripResult;
      low: IStripResult;
      boardAxes: ReadonlyMap<IRemoval, IBarrelAxis>;
    }
  | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  for (const location of sides) {
    const guns = status.weapons.filter((w) => w.location === location);
    if (
      guns.length !== 2 ||
      guns.some((w) => w.isRearMounted !== false) ||
      !guns.some((w) => w.style === 'pulse.s2') ||
      !guns.some((w) => w.style === 'laser.er.s2')
    )
      return;
  }
  const high = inspect(studio, base.high, true);
  const low = high && inspect(board, base.low, false);
  if (!high || !low) return;
  const flanks = (r: IRemoval) => sides.includes(r.location);
  const pairs = pairedRemovals(
    high.removals.filter(flanks),
    low.removals.filter(flanks),
  );
  if (pairs.size !== 4) return;
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  for (const [b, a] of pairs) {
    if (
      !a.axis ||
      !b.reach ||
      b.center[1] < a.center[1] ||
      Math.abs(a.width - b.width) > 0.02 * a.width ||
      distance(a.axis.frame.origin, [
        b.center[0],
        b.center[1] + b.reach,
        b.center[2],
      ]) >
        0.05 * a.width ||
      b.reach < a.axis.reach * 0.6
    )
      return;
    boardAxes.set(b, a.axis);
  }
  return { high, low, boardAxes };
}
