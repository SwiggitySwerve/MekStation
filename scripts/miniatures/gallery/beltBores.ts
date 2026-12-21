/**
 * A splayed breastplate can be drilled straight through from the front.
 * Derive that bearing before moving a wrist that crosses a firing lane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  forwardBoreSlope,
  isPodProfile,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval, IStripResult } from './types';

import { armNeighbors } from './armLinks';
import { firstHit, roundRing } from './barrelSections';
import { beltRacks } from './beltSeats';
import { beltFist } from './cutsBeltArms';
import { printedFaces } from './printedInsert';
import { touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';

type Body = IStripResult['surfaces'];

/** Project each floor and lip into the same transverse plane. A cone
 * drilled along the plate normal would shift the two centers apart.
 * On a decimated shell the return can be a single triangle. Require a
 * blind recess along the same bearing at the center and on four sides. */
function boreEdge(
  high: IStripMesh,
  low: IStripMesh,
  rack: IRemoval,
  board: IRemoval,
) {
  const lip = rack.face!;
  const a = printedFaces(high, rack),
    b = printedFaces(low, board);
  if (
    !a ||
    !b ||
    !lip.wells ||
    !board.face?.wells ||
    board.face.wells.length !== lip.wells.length
  )
    return;
  const vertices = [...new Set(a.flat())];
  const f = new Vector3(...lip.frame.forward);
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  let rings = 0,
    edge = Infinity;
  for (const { x, z, radius: r } of lip.wells) {
    const p = new Vector3(...applyFrame(lip.frame, [x, 0, z]));
    ray.origin.copy(p);
    ray.origin.y += r;
    const depth = firstHit(ray, a) - r;
    if (!(depth > r * 0.8 && depth < r * 1.1)) return;
    for (const [dx, dz] of [
      [0, 0],
      [r / 5, 0],
      [-r / 5, 0],
      [0, r / 5],
      [0, -r / 5],
    ]) {
      ray.origin.set(p.x + dx, p.y + r - (f.x * dx + f.z * dz) / f.y, p.z + dz);
      const observed = firstHit(ray, b) - r;
      if (!(observed > r / 3 && observed < depth + r / 4)) return;
    }
    const near = vertices.filter(
      (q) => Math.hypot(q.x - p.x, q.z - p.z) < r * 1.2,
    );
    const section = (y: number) =>
      roundRing(
        near.filter((q) => Math.abs(q.dot(f) - p.dot(f) + y * f.y) < r * 0.005),
        Math.PI * 0.65,
      );
    const mouth = section(0),
      floor = section(depth);
    if (!floor || Math.hypot(floor.x - p.x, floor.z - p.z) > r / 8) return;
    if (!mouth) continue;
    if (
      Math.hypot(mouth.x - floor.x, mouth.z - floor.z) > r * 0.01 ||
      floor.radius < 0.5 * mouth.radius ||
      floor.radius > 0.65 * mouth.radius
    )
      return;
    rings++;
    edge = Math.min(edge, mouth.x - mouth.radius);
  }
  // Two chamfered corners can lose their circular outer edge.
  if (rings >= lip.wells.length - 2) return edge;
}

function wrist(body: Body, rack: IRemoval, gun: IRemoval) {
  if (!gun.axis || !rack.reach) return;
  const mesh = stripMesh(body, G.Upper);
  const { fist } = beltFist(mesh, rack, gun, rack.center[1] + rack.reach);
  if (
    fist.length < 2 ||
    touchingShells(mesh, fist, fist[0]).size !== fist.length
  )
    return;
  const links = (m: IStripMesh) => {
    const parts = fist.map((s) => m.shells[s.id]);
    const contacts = new StripSupports(m);
    const adjacent = armNeighbors(m, contacts, parts);
    if (adjacent.length !== 1) return;
    const cuffs = armNeighbors(m, contacts, adjacent)
      .filter((s) => parts.includes(s))
      .sort((a, b) => a.lo[1] - b.lo[1]);
    if (cuffs.length !== 2) return;
    return { joint: adjacent[0], ball: cuffs[0], palm: cuffs[1] };
  };
  const seated = links(mesh);
  if (!seated) return;
  const { ball, palm, joint } = seated;
  const spans = ball.hi.map((n, i) => n - ball.lo[i]);
  if (
    Math.min(...spans) < Math.max(...spans) * 0.85 ||
    ball.lo[1] >= palm.lo[1] ||
    ball.hi[1] <= joint.hi[1]
  )
    return;
  const x = (ball.hi[0] + ball.lo[0]) / 2,
    y = (ball.hi[1] + ball.lo[1]) / 2;
  const triangles = new Set(fist.flatMap((s) => s.triangles));
  if ([...triangles].some((t) => mesh.protectedFaces.has(t))) return;
  const points = [
    ...new Set(
      [...triangles].flatMap((t) => [
        mesh.indices[t * 3],
        mesh.indices[t * 3 + 1],
        mesh.indices[t * 3 + 2],
      ]),
    ),
  ];
  function clear(angle: number, edge: number) {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    return points.every(
      (i) =>
        x +
          c * (mesh.positions[3 * i] - x) -
          s * (mesh.positions[3 * i + 1] - y) <
        edge,
    );
  }
  function turn(angle: number) {
    if (!angle) return body;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let first = 0;
    const turned = body.map((surface) => {
      if (surface.group !== G.Upper) return surface;
      const selected = new Set<number>();
      for (let i = 0; i < surface.indices.length; i += 3, first++)
        if (triangles.has(first)) {
          for (let j = i; j < i + 3; j++) selected.add(surface.indices[j]);
        }
      if (!selected.size) return surface;
      const positions = surface.positions.slice(),
        normals = surface.normals.slice();
      for (const v of selected) {
        const i = v * 3,
          dx = positions[i] - x,
          dy = positions[i + 1] - y,
          nx = normals[i],
          ny = normals[i + 1];
        positions[i] = x + c * dx - s * dy;
        positions[i + 1] = y + s * dx + c * dy;
        normals[i] = c * nx - s * ny;
        normals[i + 1] = s * nx + c * ny;
      }
      return { ...surface, positions, normals };
    });
    const after = stripMesh(turned, G.Upper);
    if (after.shells.length !== mesh.shells.length) return;
    const check = links(after);
    if (
      check &&
      check.joint.id === joint.id &&
      check.ball.id === ball.id &&
      check.palm.id === palm.id
    )
      return turned;
  }
  return { clear, turn };
}

export function fitBeltBores(
  high: IStripMesh,
  low: IStripMesh,
  studio: IStripResult,
  board: IStripResult,
): { high: IStripResult; low: IStripResult } | undefined {
  const banks = (s: IStripResult) =>
    beltRacks(
      s.removals.filter(
        (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
      ),
    );
  const a = banks(studio),
    b = banks(board);
  if (!a || !b) return;
  const edge = boreEdge(high, low, a[0], b[0]);
  if (edge === undefined || boreEdge(high, low, a[1], b[1]) === undefined)
    return;
  const arm = (s: IStripResult, rack: IRemoval) => {
    const gun = s.removals.find((r) => r.location === L.LEFT_ARM);
    return gun && wrist(s.surfaces, rack, gun);
  };
  const first = arm(studio, a[0]),
    second = arm(board, b[0]);
  if (!first || !second) return;
  // Use the first common whole degree that clears the outermost printed
  // rim. Never swing the palm through its neighboring gun to make room.
  for (let degrees = 0; degrees <= 10; degrees++) {
    const angle = (degrees * Math.PI) / 180;
    if (!first.clear(angle, edge) || !second.clear(angle, edge)) continue;
    const upper = first.turn(angle),
      lower = second.turn(angle);
    if (!upper || !lower) return;
    const withBores = (s: IStripResult, surfaces: Body, racks: IRemoval[]) => ({
      ...s,
      surfaces,
      removals: s.removals.map((r) =>
        racks.includes(r)
          ? {
              ...r,
              face: { ...r.face!, boreSlope: forwardBoreSlope(r.face!.frame) },
            }
          : r,
      ),
    });
    const detailed = withBores(studio, upper, a),
      simplified = withBores(board, lower, b);
    if (
      [detailed, simplified].every((s) =>
        banks(s)?.every((r) => isPodProfile(r.face)),
      )
    )
      return { high: detailed, low: simplified };
    return;
  }
}
