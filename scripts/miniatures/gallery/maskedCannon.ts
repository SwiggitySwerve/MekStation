/**
 * Match a projecting chest cannon with a separate, inset floor disk.
 * Retain the supporting armor and take the contiguous barrel trim with it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IWellGraph } from './stripWellsPatch';
import type { IRemoval, IStripResult } from './types';

import { barrelFaces, roundRing, section } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { panelTopology } from './chestWells';
import { roundFloor } from './maskedBores';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';

type Shell = IStripMesh['shells'][number];

function tube(graph: IWellGraph, part: Shell, height: number) {
  const { points, mesh } = graph;
  const disk = roundFloor(graph, part, height);
  if (
    !disk ||
    disk.shell === part ||
    disk.floor.size !== disk.shell.triangles.length
  )
    return;
  const { center, forward, up, right, d, radius } = disk;
  const { corners } = panelTopology(graph);
  const barrel = [...new Set(part.triangles.flatMap(corners))].map(
    (i) => points[i],
  );
  const end = Math.max(...barrel.map((p) => p.dot(forward)));
  const depth = end - d;
  if (depth < 1.9 * radius || depth > 2.3 * radius) return;
  const foot = roundRing(
    barrel.filter((p) => Math.abs(p.dot(forward) - d) < 0.04 * radius),
    Math.PI * 0.85,
  );
  if (
    !foot ||
    Math.abs(foot.radius - radius) > radius * 0.05 ||
    Math.hypot(foot.x - center.x, foot.z - center.z) > 0.02 * radius
  )
    return;
  const faces = barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1);
  const samples = [];
  for (const fraction of [0.2, 0.6]) {
    const contour: [number, number][] = [];
    const cross = section(
      faces,
      forward,
      d + depth * fraction,
      right,
      up,
      contour,
    );
    if (!cross) return;
    const x = center.dot(right),
      z = center.dot(up);
    const distances = contour.map(([u, v]) => Math.hypot(u - x, v - z));
    const inner = Math.min(...distances),
      outer = Math.max(...distances);
    if (
      inner < 0.8 * radius ||
      inner > 1.08 * radius ||
      outer < 2 * radius ||
      outer > 2.3 * radius ||
      Math.hypot(cross.x - x, cross.z - z) > 0.16 * radius ||
      Math.min(cross.width, cross.height) < 3.7 * radius ||
      Math.max(cross.width, cross.height) > 4.5 * radius
    )
      return;
    samples.push(cross);
  }
  return {
    ...disk,
    tip: center.clone().addScaledVector(forward, depth),
    ...samples[0],
  };
}

function cannon(source: IStripResult, chest: IRemoval, location: L) {
  const warning = removalShortfall({ location, rear: false }, 0, 1);
  if (
    !source.warnings.includes(warning) ||
    source.removals.some((r) => r.location === location)
  )
    return;
  const mesh = stripMesh(source.surfaces, G.Upper),
    graph = wellGraph(mesh);
  const { height } = galleryBounds(source.surfaces);
  const choices = mesh.shells.flatMap((part) => {
    const { lo, hi } = part;
    if (
      lo[1] <= 0 ||
      hi[1] < height * 0.2 ||
      (location === L.RIGHT_TORSO ? lo[0] <= 0 : hi[0] >= 0) ||
      lo[2] > chest.center[2] ||
      hi[2] < chest.center[2] ||
      Math.abs((lo[0] + hi[0]) / 2 + chest.center[0]) > chest.width
    )
      return [];
    const fit = tube(graph, part, height);
    return fit ? [{ part, fit }] : [];
  });
  if (choices.length !== 1) return;
  const [{ part, fit }] = choices;
  const { tip, forward, up, radius, width, height: diameter } = fit;
  const contacts = new ShellContacts(mesh);
  const adjacent = contacts.neighbors(part.id).map((i) => mesh.shells[i]);
  const base = adjacent.filter((s) => s.lo[1] < 0);
  if (
    base.length !== 1 ||
    !adjacent.includes(fit.shell) ||
    contacts.neighbors(fit.shell.id).length !== 1
  )
    return;
  const [wall] = base;
  const pieces = [part, ...adjacent.filter((s) => s !== wall)];
  if (
    pieces.some(
      (s) =>
        s.lo[1] <= 0 ||
        s.hi[1] > part.hi[1] ||
        [0, 2].some(
          (i) =>
            s.lo[i] < tip.getComponent(i) - radius * 3.5 ||
            s.hi[i] > tip.getComponent(i) + radius * 3.5,
        ) ||
        contacts
          .neighbors(s.id)
          .some((i) => i !== wall.id && !pieces.includes(mesh.shells[i])),
    )
  )
    return;
  const edits = new StripEdits(mesh),
    faces = pieces.flatMap((s) => s.triangles);
  if (!edits.remove(faces)) return;
  const surfaces = edits.apply(source.surfaces);
  const bare = stripMesh(surfaces, G.Upper);
  const hit = frontFace(bare, undefined, tip.x, tip.z, 1);
  if (
    hit.shell === undefined ||
    bare.shells.length !== mesh.shells.length - pieces.length
  )
    return;
  const backing = bare.shells[hit.shell];
  if (
    backing.triangles.length !== wall.triangles.length ||
    !wall.lo.every(
      (v, i) => backing.lo[i] === v && backing.hi[i] === wall.hi[i],
    )
  )
    return;
  const reach = (tip.y - hit.depth) / forward.y;
  const contact = tip.clone().addScaledVector(forward, -reach);
  const heel = frontFace(bare, undefined, contact.x, contact.z, 1);
  if (
    reach < 2 * width ||
    reach > 3 * width ||
    heel.shell !== hit.shell ||
    Math.abs(heel.depth - contact.y) > radius * 0.01
  )
    return;
  const root: IRemoval = {
    kind: 'shell',
    location,
    rear: false,
    center: contact.toArray(),
    width,
    height: diameter,
    reach,
    removedTriangles: faces.length,
    capTriangles: 0,
    axis: {
      width,
      height: diameter,
      reach,
      frame: {
        origin: tip.toArray(),
        forward: forward.toArray(),
        up: up.toArray(),
        scale: 1,
      },
    },
  };
  return {
    root,
    strip: {
      surfaces,
      removals: [...source.removals, root],
      warnings: source.warnings.filter((w) => w !== warning),
    },
  };
}

export function maskedCannon(
  high: IStripResult,
  low: IStripResult,
  chest: IRemoval,
  location: L,
): { high: IStripResult; low: IStripResult } | undefined {
  const studio = cannon(high, chest, location);
  const board = studio && cannon(low, chest, location);
  if (studio && board && pairedBarrel(board.root, studio.root))
    return { high: studio.strip, low: board.strip };
}
