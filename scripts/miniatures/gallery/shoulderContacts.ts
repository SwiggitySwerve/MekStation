/**
 * A launcher on top of a shoulder can project over the center torso.
 * Keep a complete, isolated casing with the flank that supports it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { splayedTriples } from './flankTriples';
import {
  backs,
  frontFace,
  sliceHardware,
  type ISlicePiece,
} from './stripCandidates';
import { stripMesh, type IStripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

/** The near edge of mirrored front hardware can fall in the shadow
 * of the head box. Extend only its front plate below the neck. Leave
 * the cockpit, back and main torso wall in their original positions. */
export function underNeckPlate(
  head: ISectionCut,
  side: ISectionCut,
  pair: readonly IRemoval[],
  inner: number,
): ISectionCut | undefined {
  const sign = side.plane.normal[0];
  if (Math.abs(sign) !== 1 || pair.length !== 2) return;
  const lenses =
    head.plane.normal[1] === 1 &&
    head.clipBounds &&
    head.bounds &&
    pair.every(
      (r) =>
        r.besideRack &&
        r.axis &&
        r.center[1] > 0 &&
        r.center[2] + 1.5 * r.height < head.bounds!.lo[2],
    );
  const neck = head.plane.point[2];
  const triples = splayedTriples(pair);
  const launchers =
    head.plane.normal[2] === 1 &&
    pair.every(
      (r) =>
        r.kind === 'shell' &&
        r.openings &&
        r.face?.wells?.length === r.openings &&
        (triples
          ? r.face.outline.every(
              ([x, z]) => applyFrame(r.face!.frame, [x, 0, z])[2] < neck,
            )
          : r.openings >= 4 && r.face.frame.forward[2] > 0) &&
        r.center[1] > 0 &&
        r.face.wells.every(
          ({ x, z }) => applyFrame(r.face!.frame, [x, 0, z])[2] < neck,
        ),
    );
  if (!lenses && !launchers) return;
  const root = pair.find((r) => sign * r.center[0] > 0);
  if (!root) return;
  return frontPlate(side, root, inner, neck, !!lenses);
}

export function frontPlate(
  side: ISectionCut,
  root: IRemoval,
  inner: number,
  neck: number,
  lenses = false,
): ISectionCut {
  const sign = side.plane.normal[0];
  const {
    center: [, y, z],
    width,
    height,
  } = root;
  const wall = side.plane.point[0] + (sign * width) / 100;
  // Keep one barrel height of flat armor above and below the round
  // collar. A cut tangent to a simplified shaft can fracture its edge.
  const reach = lenses ? 1.5 * height : height;
  return {
    ...side,
    plane: { point: [sign * inner, 0, 0], normal: side.plane.normal },
    clipBounds: true,
    bounds: {
      lo: [sign < 0 ? wall : 0, Math.max(0, y - width / 2), z - reach],
      hi: [sign < 0 ? 0 : wall, y + width, lenses ? z + reach : neck],
    },
  };
}

/** A forward cockpit can overhang a triangular group of three matching
 * barrels. Give the flank only the face below the cockpit. If the
 * head seam won't close, try a cut a quarter of the gap lower. */
export function underNoseBattery(
  head: ISectionCut,
  side: ISectionCut,
  roots: readonly IRemoval[],
  inner: number,
): readonly ISectionCut[] {
  const sign = side.plane.normal[0];
  if (
    !head.bounds ||
    !head.clipBounds ||
    head.plane.normal[1] !== 1 ||
    side.bounds ||
    Math.abs(sign) !== 1 ||
    roots.length !== 3
  )
    return [];
  const [a, b, c] = roots.slice().sort((p, q) => p.center[2] - q.center[2]);
  const w = a.width;
  const gap = head.bounds.lo[2] - c.center[2];
  if (
    gap <= 0 ||
    gap >= a.height ||
    roots.some(
      (r) =>
        r.kind !== 'trim' ||
        r.rear ||
        r.openings ||
        !r.axis ||
        !r.capTriangles ||
        r.axis.frame.forward[1] < 0.995 ||
        r.center[1] !== a.center[1] ||
        r.center[1] <= head.plane.point[1] ||
        sign * r.center[0] >= sign * side.plane.point[0] ||
        Math.abs(r.width - w) > 0.08 * w ||
        Math.abs(r.height - a.height) > 0.08 * w,
    ) ||
    Math.abs(b.center[2] - a.center[2]) > w * 0.1 ||
    Math.abs(Math.abs(a.center[0] - b.center[0]) - w) > 0.2 * w ||
    Math.abs(c.center[0] - (a.center[0] + b.center[0]) / 2) > 0.1 * w ||
    Math.abs(c.center[2] - a.center[2] - w) > 0.2 * w
  )
    return [];
  const neck = head.bounds.lo[2];
  return [
    frontPlate(side, a, inner, neck),
    frontPlate(side, a, inner, neck - gap / 4),
  ];
}

/** A single chest launcher can bridge the side wall directly above
 * a center gun. Give the flank just the front plate, keeping the gun
 * below it and the entire back of the torso on the original wall. */
export function stackedChestPlate(
  body: readonly IMiniatureSurface[],
  head: ISectionCut,
  side: ISectionCut,
  paired: readonly IRemoval[],
  inner: number,
): ISectionCut | undefined {
  const flanks = paired.filter(
    (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
  );
  const central = paired.filter((r) => r.location === L.CENTER_TORSO);
  if (flanks.length !== 1 || central.length !== 1) return;
  const [rack] = flanks,
    [gun] = central;
  const {
    face,
    openings,
    center: [x, y, z],
    width,
    height,
  } = rack;
  const sign = rack.location === L.LEFT_TORSO ? -1 : 1;
  const neck = head.plane.point[2];
  const gap = sign * (side.plane.point[0] - x);
  if (
    side.bounds ||
    side.plane.normal[0] !== sign ||
    head.plane.normal[2] !== 1 ||
    !head.bounds ||
    rack.kind !== 'shell' ||
    rack.rear ||
    !rack.reach ||
    !openings ||
    openings < 4 ||
    face?.wells?.length !== openings ||
    face.projected ||
    face.ramp ||
    face.wells.some((w) => w.extension) ||
    face.frame.forward[1] <= 0 ||
    face.frame.forward[2] <= 0 ||
    y <= 0 ||
    gap <= 0 ||
    gap >= width / 2 ||
    face.outline.some(
      ([u, v]) => applyFrame(face.frame, [u, 0, v])[2] >= head.bounds!.lo[2],
    ) ||
    gun.kind !== 'shell' ||
    gun.rear ||
    gun.openings ||
    !gun.reach ||
    Math.abs(gun.center[0] - x) + gun.width / 2 >= width / 2 ||
    gun.center[2] + gun.height / 2 >= z - height
  )
    return;
  const mesh = stripMesh(body, side.group);
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.triangle === undefined ||
    hit.shell === undefined ||
    mesh.protectedFaces.has(hit.triangle) ||
    !backs(mesh, mesh.shells[hit.shell], rack)
  )
    return;
  return frontPlate(side, rack, inner, neck);
}

/** Reuse the muzzle slicer for welded projections above a horizontal
 * plane. In the returned slices the coordinates are [x, z, -y]. */
export function uprightSlices(
  mesh: IStripMesh,
): (height: number) => ISlicePiece[] {
  const positions = new Float32Array(mesh.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = mesh.positions[i];
    positions[i + 1] = mesh.positions[i + 2];
    positions[i + 2] = -mesh.positions[i + 1];
  }
  const rotated = { ...mesh, positions };
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  return (height: number) => sliceHardware(rotated, height, 1, eligible);
}

/** Never widen a vertical torso wall through the cockpit to pick up a
 * raised receiver. Instead, require a single welded projection wholly
 * above the head, with a bearing that overlaps the original shoulder. */
export function registerRaisedPod(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  configuration?: MechConfiguration,
): readonly ISectionCut[] {
  const roots = paired.filter(
    (r) =>
      r.kind === 'wells' &&
      !r.rear &&
      r.openings &&
      (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO),
  );
  if (roots.length !== 1) return cuts;
  const [root] = roots;
  const {
    center: [x, , z],
    width,
    height,
  } = root;
  const sign = root.location === L.LEFT_TORSO ? -1 : 1;
  const section = sign < 0 ? S.LEFT_TORSO : S.RIGHT_TORSO;
  const side = cuts.find((c) => c.section === section);
  const head = cuts.find((c) => c.section === S.HEAD);
  if (
    !head?.bounds ||
    !head.clipBounds ||
    head.group !== G.Upper ||
    !side ||
    side.group !== G.Upper ||
    side.mode !== SectionCutMode.CLIP_AND_CAP ||
    side.plane.normal[0] !== sign ||
    sign * x <= width / 2 ||
    sign * (x - side.plane.point[0]) >= 0 ||
    z - height <= head.bounds.hi[2]
  )
    return cuts;
  const mesh = stripMesh(body, G.Upper);
  // Stay above the rest of the shoulders and below the whole bank.
  let roof = Math.max(head.bounds.hi[2], z - 1.5 * height);
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const px = mesh.positions[i],
      pz = mesh.positions[i + 2];
    if (Math.abs(px - x) > 1.5 * width) roof = Math.max(roof, pz);
  }
  const base = roof + width / 20;
  if (
    base >= z - height ||
    paired.some((r) => r !== root && r.center[2] + r.height / 2 >= base)
  )
    return cuts;
  const parts = uprightSlices(mesh)(base);
  if (parts.length !== 1) return cuts;
  const [part] = parts;
  const hull = mesh.shells[part.shell];
  const wall = side.plane.point[0];
  if (
    part.protected ||
    part.crossings < 3 ||
    hull.lo[2] >= head.bounds.hi[2] ||
    part.ring.lo[0] >= wall ||
    part.ring.hi[0] <= wall ||
    Math.abs((part.lo[0] + part.hi[0]) / 2 - x) > width / 4 ||
    part.hi[0] - part.lo[0] > 3 * width ||
    !backs(mesh, hull, root)
  )
    return cuts;
  const raised: ISectionCut = {
    section,
    group: G.Upper,
    mode: SectionCutMode.CLIP_AND_CAP,
    plane: { point: [0, 0, base], normal: [0, 0, 1] },
  };
  const result = [...cuts, raised];
  return !createSectionGeometryCheck(body)(raised).length &&
    closedCascade(body, result, side, configuration)
    ? result
    : cuts;
}
