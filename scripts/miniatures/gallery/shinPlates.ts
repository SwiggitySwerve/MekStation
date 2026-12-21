/**
 * Center a pair of B-pod previews on the visible shin plates. The plates
 * establish contact and attitude, never a bore or an artist weapon removal.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Triangle, Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitShoulderBrackets } from './shoulderBrackets';
import type { IWellGraph } from './stripWellsPatch';

import { panelTopology } from './chestWells';
import { distance, seatContact } from './seats';
import { placeShinDisc } from './shinDisc';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { wellGraph } from './stripWells';

type Input = Parameters<typeof fitShoulderBrackets>[0];

function preview(input: Input, location: L, shin: S) {
  const { seats, paired, stock } = input;
  if (paired.some((r) => r.location === location)) return;
  const local = stock.filter(
    (w) => w.location === location && weaponModuleStyle(w),
  );
  const [pod] = local;
  if (
    local.length !== 1 ||
    pod.isRearMounted !== false ||
    pod.equipmentId !== 'b-pod'
  )
    return;
  const placeholders = seats.filter((s) => s.location === location);
  const [seat] = placeholders;
  if (
    placeholders.length === 1 &&
    seat.section === shin &&
    seat.group === G.Lower &&
    seat.facing === HardpointFacing.FRONT &&
    seat.customOnly &&
    !seat.barrelFit &&
    !seat.podFace &&
    !seat.saddle &&
    !seat.emptyCover &&
    !seat.weaponLayouts
  )
    return seat;
}

/** Follow actual edges from the hit triangle. Paint breaks, creases or
 * missing corners cannot extend the patch into another piece of armor. */
function centered(
  graph: IWellGraph,
  seat: ISeatHardpoint,
  scale: number,
  prior?: ISeatHardpoint,
) {
  const { mesh, points } = graph;
  const [x, , z] = seatContact(prior ?? seat);
  const { triangle, shell } = frontFace(mesh, undefined, x, z, 1);
  if (
    triangle === undefined ||
    shell === undefined ||
    mesh.materialByTriangle[triangle] !== M.Armor
  )
    return;
  const { corners, edges, at } = panelTopology(graph);
  const face = (t: number) => {
    const [a, b, c] = corners(t);
    return new Triangle(points[a], points[b], points[c]);
  };
  const source = face(triangle);
  const forward = source.getNormal(new Vector3());
  if (forward.y < 0) forward.negate();
  if (forward.y < 0.8 || forward.y >= 1) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const d = forward.dot(source.a);
  const patch = new Set([triangle]);
  let area = 0;
  const bounds = new Box3();
  for (const t of patch) {
    area += face(t).getArea();
    for (const [a, b] of edges(t)) {
      const p = points[a];
      bounds.expandByPoint(new Vector3(right.dot(p), d, up.dot(p)));
      for (const neighbor of at(a, b)) {
        if (
          !patch.has(neighbor) &&
          mesh.materialByTriangle[neighbor] === M.Armor &&
          corners(neighbor).every(
            (v) => Math.abs(forward.dot(points[v]) - d) < scale * 0.0001,
          )
        )
          patch.add(neighbor);
      }
    }
  }
  const { x: width, z: height } = bounds.getSize(new Vector3());
  if (
    patch.size < 2 ||
    Math.min(width, height) < 2 * scale ||
    Math.abs(width * height - area) > area * 0.001
  )
    return;
  const mid = bounds.getCenter(new Vector3());
  const center = forward
    .clone()
    .multiplyScalar(d)
    .addScaledVector(right, mid.x)
    .addScaledVector(up, mid.z);
  const hit = frontFace(mesh, undefined, center.x, center.z, 1);
  if (
    hit.triangle === undefined ||
    !patch.has(hit.triangle) ||
    Math.abs(hit.depth - center.y) > scale * 0.001
  )
    return;
  const origin = center.toArray();
  const reference = prior?.anchor.rest;
  if (
    prior &&
    (prior.section !== seat.section ||
      distance(seatContact(prior), origin) > scale / 4 ||
      distance(prior.anchor.rest.forward, forward.toArray()) > 0.00001 ||
      distance(prior.anchor.rest.up, up.toArray()) > 0.00001 ||
      prior.anchor.rest.scale !== scale)
  )
    return;
  // Decimation preserves the plane to float precision. Reuse both studio
  // axes only after checking them against the measured board rectangle.
  const pose = {
    forward: reference?.forward ?? forward.toArray(),
    up: reference?.up ?? up.toArray(),
    origin,
    scale,
  };
  const rest = { ...pose, origin: applyFrame(pose, [0, -HEEL_INSET, 0]) };
  return { ...seat, anchor: { ...seat.anchor, rest } };
}

export function fitShinPlates(input: Input): readonly ISeatHardpoint[] {
  const { geometry, surfaces, seats, reference } = input;
  if (geometry.rigid || geometry.configuration !== C.BIPED) return seats;
  const mounted = placeShinDisc(seats, input.paired, reference);
  if (mounted) return mounted;
  const left = preview(input, L.LEFT_LEG, S.LEFT_SHIN);
  const right = left && preview(input, L.RIGHT_LEG, S.RIGHT_SHIN);
  if (!left || !right) return seats;
  const graph = wellGraph(stripMesh(surfaces, G.Lower));
  const pair = [left, right];
  const anchor = (s: ISeatHardpoint) => reference?.find((p) => p.id === s.id);
  // Both identical weapons can use the wider of the candidate plugs
  // only if the shorter edge of each exposed plate clears the heel.
  const scale = Math.max(
    ...pair.map((s) => (anchor(s) ?? s).anchor.rest.scale),
  );
  const result = seats.slice();
  for (const seat of pair) {
    const prior = anchor(seat);
    if (reference && !prior) return seats;
    const fit = centered(graph, seat, scale, prior);
    if (!fit) return seats;
    result[result.indexOf(seat)] = fit;
  }
  return result;
}
