/**
 * Disjoint evidence on both arms and both artist detail levels.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IWellGraph } from './stripWellsPatch';
import type { IGalleryGeometry, IStripResult } from './types';

import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import { panelTopology } from './chestWells';
import {
  capSocket,
  recessedSocket,
  type IArmSocket,
} from './recessedArmSocket';
import { frontFace, removalShortfall } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { plates, wellGraph } from './stripWells';

const missing = (location: L) =>
  removalShortfall({ location, rear: false }, 0, 1);

function locate(graph: IWellGraph, height: number) {
  const { mesh, points, incident } = graph;
  const { corners } = panelTopology(graph);
  const sockets = new Map<number, IArmSocket>();
  for (const plane of plates(graph, 1, height)) {
    if (!plane.faces.every((f) => mesh.materialByTriangle[f] === M.Weapon))
      continue;
    const edges = plane.faces.flatMap(corners);
    if (
      !edges.every(
        (i) =>
          points[i].y > height * 0.2 && Math.abs(points[i].x) > height * 0.17,
      )
    )
      continue;
    const seeds = new Set(edges.flatMap((i) => incident[i]).flatMap(corners));
    const socket = recessedSocket(graph, plane, seeds, height);
    if (socket) sockets.set(Math.min(...socket.well.faces), socket);
  }
  if (sockets.size !== 2) return;
  const pair = [...sockets.values()].sort((a, b) => a.origin.x - b.origin.x);
  const [left, right] = pair;
  if (
    left.origin.x >= 0 ||
    right.origin.x <= 0 ||
    Math.abs(left.radius - right.radius) > left.radius * 0.05 ||
    Math.abs(left.reach - right.reach) > left.radius * 0.05
  )
    return;
  return pair;
}

/** The board can retain too few contiguous triangles to nominate
 * a whole plane. Look behind each detailed rim, then remeasure the
 * entire board pocket, including its own corners, floor and axis. */
export function pairedRecessedArms(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.length !== 1 ||
      guns[0].isRearMounted !== false ||
      guns[0].style !== 'laser.s2'
    )
      return;
    if (
      [high, low].some(
        (strip) =>
          !strip.warnings.includes(missing(arm)) ||
          strip.removals.some((r) => r.location === arm),
      )
    )
      return;
  }
  const { height } = galleryBounds(high.surfaces);
  const a = stripMesh(high.surfaces, G.Upper);
  if (a.shells.length !== 1) return;
  const studio = wellGraph(a);
  const pair = locate(studio, height);
  if (!pair) return;
  const b = stripMesh(low.surfaces, G.Upper);
  if (b.shells.length !== 1) return;
  const board = wellGraph(b);
  const { corners } = panelTopology(board);
  const highEdits = new StripEdits(a),
    lowEdits = new StripEdits(b);
  const highRoots = [...high.removals],
    lowRoots = [...low.removals];
  for (const [i, arm] of batteryArms.entries()) {
    const socket = pair[i];
    const { x, z } = socket.origin;
    const hit = frontFace(b, undefined, x, z, 1);
    if (hit.triangle === undefined) return;
    const other = recessedSocket(
      board,
      socket.plane,
      corners(hit.triangle),
      height,
    );
    if (
      !other ||
      Math.abs(other.well.depth - socket.well.depth) > 0.04 * socket.radius
    )
      return;
    const h = capSocket(studio, highEdits, arm, socket);
    const l = capSocket(board, lowEdits, arm, other);
    if (!h || !l) return;
    highRoots.push(h);
    lowRoots.push(l);
  }
  const keep = (w: string) => !batteryArms.some((arm) => w === missing(arm));
  return confirmedArmStrips(
    {
      surfaces: highEdits.apply(high.surfaces),
      removals: highRoots,
      warnings: high.warnings.filter(keep),
    },
    {
      surfaces: lowEdits.apply(low.surfaces),
      removals: lowRoots,
      warnings: low.warnings.filter(keep),
    },
    [1, 1],
  );
}
