/**
 * A pair of blind, vertical sockets can hold separate rounded inserts or
 * be bored into the projecting sleeves of an integral forearm. The two
 * rims determine the roll on that arm, independently of the opposite arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IWellGraph, IWell, IWellPlane } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { isTrimError } from '../mounts/trimTypes';
import {
  batteryArms as arms,
  frontArmPair,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { removeCandidate } from './strip';
import {
  clearTrimBox,
  frontFace,
  removalShortfall,
  sliceHardware,
} from './stripCandidates';
import { stripMesh, StripEdits, galleryBounds } from './stripMesh';
import { attachedOnlyTo } from './stripShellGeometry';
import { plates, wellGraph, wellsOnPlane } from './stripWells';
import { closePlate } from './stripWellsPatch';

const missing = arms.map((location) =>
  removalShortfall({ location, rear: false }, 0, 2),
);

interface IMouth {
  readonly location: L;
  readonly plane: IWellPlane;
  readonly well: IWell;
  readonly box: Box3;
  readonly center: Vector3;
  readonly radius: number;
  readonly hit: ReturnType<typeof frontFace>;
}

function stacks(data: IWellGraph, height: number) {
  const { mesh, points } = data;
  const panels = plates(data, 1, height);
  const result: IMouth[][] = [];
  for (const [i, location] of arms.entries()) {
    const sign = i === 0 ? -1 : 1;
    let stack: IMouth[] | undefined;
    for (const plane of panels) {
      if (plane.d <= 0 || plane.normal.y < 0.999999) continue;
      // A fused upper hull can put both sets of barrels in the same plane.
      const faces = plane.faces.filter((f) =>
        [0, 1, 2].every(
          (j) => sign * points[mesh.indices[3 * f + j]].x > 0.2 * height,
        ),
      );
      if (faces.length < 4) continue;
      const wells = wellsOnPlane(data, { ...plane, faces }, height, 2);
      if (!wells) continue;
      const pair = wells
        .map((well) => {
          const rim = well.rim.map((k) => points[k]);
          const box = new Box3().setFromPoints(rim);
          const center = box.getCenter(new Vector3());
          const radius = Math.sqrt(well.area / Math.PI);
          const hit = frontFace(mesh, undefined, center.x, center.z, 1);
          return { location, plane, well, box, center, radius, hit };
        })
        .sort((a, b) => b.center.z - a.center.z);
      const [a, b] = pair;
      const gap = a.center.z - b.center.z;
      const sum = a.radius + b.radius;
      if (
        a.center.z > 0.8 * height ||
        gap <= sum ||
        gap > 2.2 * sum ||
        Math.abs(a.center.x - b.center.x) > 0.35 * gap ||
        Math.min(a.radius, b.radius) < 0.7 * Math.max(a.radius, b.radius)
      )
        continue;
      if (stack) return;
      stack = pair;
    }
    if (!stack) return;
    result.push(stack);
  }
  for (const [i, a] of result[0].entries()) {
    const b = result[1][i];
    if (
      Math.abs(a.radius - b.radius) > 0.1 * a.radius ||
      Math.abs(a.well.depth - b.well.depth) > 0.02 * a.well.depth ||
      Math.hypot(
        a.center.x + b.center.x,
        a.center.y - b.center.y,
        a.center.z - b.center.z,
      ) >
        0.4 * a.radius
    )
      return;
  }
  return result;
}

function root(
  m: IMouth,
  up: Vector3,
  depth: number,
  tip: number,
  diameter: number,
) {
  const { x, z } = m.center;
  const reach = tip - depth;
  const axis = {
    width: diameter,
    height: diameter,
    reach,
    frame: {
      origin: [x, tip, z] as const,
      forward: [0, 1, 0] as const,
      up: up.toArray(),
      scale: 1,
    },
  };
  return {
    location: m.location,
    rear: false,
    center: [x, depth, z] as const,
    width: diameter,
    height: diameter,
    axis,
    reach,
  };
}

/** A spherical insert must touch just its twin and the common casting.
 * Check the entire shell, including the hidden hemisphere, before removal. */
function lens(data: IWellGraph, m: IMouth, other: IMouth, up: Vector3) {
  const { mesh, points } = data;
  const { hit, center, well, plane, radius } = m;
  if (
    hit.shell === undefined ||
    other.hit.shell === undefined ||
    other.hit.shell === hit.shell
  )
    return;
  const shell = mesh.shells[hit.shell];
  const { lo, hi, triangles } = shell;
  const origin = new Vector3(...lo).lerp(new Vector3(...hi), 0.5);
  let size = 0,
    smallest = Infinity;
  for (const f of triangles) {
    if (mesh.materialByTriangle[f] !== M.Weapon) return;
    for (let j = 0; j < 3; j++) {
      const radial = points[mesh.indices[3 * f + j]].distanceTo(origin);
      size = Math.max(size, radial);
      smallest = Math.min(smallest, radial);
    }
  }
  if (
    size < radius ||
    size > radius * 1.5 ||
    smallest < 0.95 * size ||
    Math.hypot(origin.x - center.x, origin.z - center.z) > 0.1 * radius ||
    !attachedOnlyTo(mesh, shell, [plane.shell, other.hit.shell])
  )
    return;
  const back = frontFace(
    mesh,
    { kind: 'shell', shell: shell.id, lo, hi },
    center.x,
    center.z,
    1,
  );
  if (
    back.shell !== plane.shell ||
    back.triangle === undefined ||
    !well.faces.has(back.triangle) ||
    Math.abs(back.depth + well.depth - center.y) > 0.01 * radius ||
    hit.depth <= back.depth + radius / 2 ||
    hit.depth > center.y + 0.05 * radius
  )
    return;
  const bore = rimClearance(
    well.rim.map((i) => [points[i].x, points[i].z]),
    center.x,
    center.z,
  );
  if (bore < 0.8 * radius) return;
  return {
    triangles,
    removal: {
      ...root(m, up, back.depth, hit.depth, 2 * bore),
      kind: 'shell' as const,
      removedTriangles: triangles.length,
      capTriangles: 0,
    },
  };
}

/** Close the blind cavity before the ordinary strict trim. Otherwise the
 * cut would leave an annular cap and a hidden opening behind the gun. */
function sleeves(
  data: IWellGraph,
  pairs: IMouth[][],
  strip: IStripResult,
  height: number,
) {
  const all = pairs.flat();
  const filled = new StripEdits(data.mesh);
  for (const m of all) {
    const { hit, plane, well, box, center } = m;
    if (
      hit.shell !== plane.shell ||
      hit.triangle === undefined ||
      !well.faces.has(hit.triangle) ||
      Math.abs(hit.depth + well.depth - center.y) > 0.01 * m.radius
    )
      return;
    const closure = closePlate(data, plane, [well], box, 1);
    if (
      !closure ||
      !filled.closeWells(closure.removed, closure.patch, closure.support)
    )
      return;
  }
  const filledBody = filled.apply(strip.surfaces);
  const mesh = stripMesh(filledBody, G.Upper);
  const edits = new StripEdits(mesh);
  // Retain the back quarter of the bore in the receiver. Require a separate
  // closed projection of the corresponding width above the cut on every gun.
  const depth = all[0].center.y - 0.75 * all[0].well.depth;
  const layer = sliceHardware(
    mesh,
    depth,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
  const roots: IRemoval[] = [];
  for (const pair of pairs) {
    const up = stackAxis(pair);
    for (const m of pair) {
      const { x, y, z } = m.center;
      const pieces = layer.filter(
        (p) => x > p.lo[0] && x < p.hi[0] && z > p.lo[2] && z < p.hi[2],
      );
      const [part] = pieces;
      if (
        pieces.length !== 1 ||
        part.protected ||
        part.crossings < 3 ||
        !clearTrimBox(part, layer)
      )
        return;
      const { lo, hi } = part;
      const diameter = Math.min(hi[0] - lo[0], hi[2] - lo[2]);
      if (
        Math.abs(hi[1] - y) > 0.01 * m.radius ||
        Math.abs(y - depth - 0.75 * m.well.depth) > 0.01 * m.radius ||
        diameter < 2.3 * m.radius ||
        diameter > 3.6 * m.radius ||
        Math.max(hi[0] - lo[0], hi[2] - lo[2]) > 1.2 * diameter ||
        Math.hypot((hi[0] + lo[0]) / 2 - x, (hi[2] + lo[2]) / 2 - z) >
          0.22 * m.radius
      )
        return;
      const measured = root(m, up, depth, hi[1], diameter);
      const cut = removeCandidate(
        mesh,
        edits,
        {
          location: m.location,
          rear: false,
          openings: 0,
          mortar: false,
          count: 2,
        },
        { ...part, ...measured, kind: 'trim' },
        height,
      );
      if (!cut) return;
      roots.push({
        ...measured,
        kind: 'trim',
        capTriangles: cut.capTriangles,
        removedTriangles:
          cut.removedTriangles + m.well.faces.size - (m.well.rim.length - 2),
      });
    }
  }
  return { surfaces: edits.apply(filledBody), roots };
}

function stackAxis(pair: IMouth[]) {
  return pair[0].center.clone().sub(pair[1].center).setY(0).normalize();
}

function measure(strip: IStripResult) {
  const { height } = galleryBounds(strip.surfaces);
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const data = wellGraph(mesh);
  const pairs = stacks(data, height);
  if (!pairs) return;
  if (pairs.every((pair) => pair.every((m) => m.hit.shell === m.plane.shell))) {
    try {
      return sleeves(data, pairs, strip, height);
    } catch (e) {
      if (!isTrimError(e)) throw e;
      return;
    }
  }
  const edits = new StripEdits(mesh);
  const roots: IRemoval[] = [];
  const triangles: number[] = [];
  for (const pair of pairs) {
    const up = stackAxis(pair);
    for (const [i, m] of pair.entries()) {
      if (m.hit.shell === m.plane.shell) return;
      const plug = lens(data, m, pair[1 - i], up);
      if (!plug) return;
      triangles.push(...plug.triangles);
      roots.push(plug.removal);
    }
  }
  if (!edits.remove(triangles)) return;
  return { surfaces: edits.apply(strip.surfaces), roots };
}

/** Require the same pair of forward energy weapons on both handless arms.
 * Preserve the unlabelled-print review and every unrelated warning. */
export function pairedVerticalArms(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_HAND) ||
    [high, low].some(
      (strip) =>
        strip.removals.some((r) => arms.includes(r.location)) ||
        !missing.every((w) => strip.warnings.includes(w)),
    )
  )
    return;
  const weapons = frontArmPair(status);
  if (
    !weapons ||
    weapons.some(
      (style) => !['laser', 'ppc'].includes(parseStyle(style).family),
    )
  )
    return;
  const studio = measure(high);
  if (!studio) return;
  const board = measure(low);
  if (!board || studio.roots[0].kind !== board.roots[0].kind) return;
  const apply = (strip: IStripResult, proof: typeof studio): IStripResult => ({
    surfaces: proof.surfaces,
    removals: [...strip.removals, ...proof.roots],
    warnings: strip.warnings.filter((w) => !missing.includes(w)),
  });
  return confirmedArmStrips(apply(high, studio), apply(low, board));
}
