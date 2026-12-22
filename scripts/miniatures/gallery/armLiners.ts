/**
 * A full-length liner can cross the new cap of a trimmed PPC. Remove the
 * tube and its captive fasteners together, leaving the buried plug in place.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryRoster, rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { batteryArms, confirmedArmStrips } from './armBatteryProof';
import { galleryCutPlan } from './cuts';
import { pairedLinerPorts } from './linerPorts';
import { frontFace } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { StripSupports } from './stripSupports';

/** Start from the ray through the printed bore. Require one narrow coaxial
 * weapon tube crossing the cap, supported only by that cap and its buried
 * backing. An attachment extending outside the bore vetoes the entire edit. */
function liner(mesh: IStripMesh, links: StripSupports, root: IRemoval) {
  const {
    axis,
    center: [x, y, z],
  } = root;
  if (
    !axis ||
    root.stockPiece ||
    root.kind !== 'trim' ||
    root.rear ||
    !root.capTriangles ||
    axis.frame.forward[1] < 0.99
  )
    return;
  const diameter = Math.min(axis.width, axis.height);
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (hit.shell === undefined || hit.depth < y + axis.reach * 0.75) return;
  const shaft = mesh.shells[hit.shell];
  if (
    shaft.lo[1] >= y ||
    shaft.hi[1] >= y + axis.reach ||
    span(shaft, 1) < 2.5 * diameter ||
    [0, 2].some(
      (i) =>
        span(shaft, i) < diameter * 0.7 ||
        Math.abs((shaft.lo[i] + shaft.hi[i]) / 2 - root.center[i]) >
          diameter * 0.05,
    )
  )
    return;
  const cap = frontFace(
    mesh,
    { kind: 'shell', shell: shaft.id, lo: shaft.lo, hi: shaft.hi },
    x,
    z,
    1,
  );
  if (
    cap.shell === undefined ||
    cap.triangle === undefined ||
    mesh.materialByTriangle[cap.triangle] !== M.Frame ||
    Math.abs(cap.depth - y) > diameter * 0.0001
  )
    return;
  const neighbors = links.neighbors(shaft.id);
  if (!neighbors.includes(cap.shell)) return;
  const parts = neighbors
    .filter((n) => n !== cap.shell)
    .map((n) => mesh.shells[n]);
  const rear = parts.filter((s) => s.hi[1] < y);
  if (rear.length !== 1 || !links.embedded(rear[0].id, cap.shell)) return;
  const bolts = parts.filter((s) => s !== rear[0]);
  if (
    !bolts.length ||
    bolts.some(
      (s) =>
        s.lo[1] <= y ||
        s.hi[1] >= shaft.hi[1] ||
        Math.max(span(s, 0), span(s, 1), span(s, 2)) > diameter / 3 ||
        links.neighbors(s.id).length !== 1,
    )
  )
    return;
  const faces = [shaft, ...bolts].flatMap((s) => s.triangles);
  for (const t of faces) {
    if (mesh.materialByTriangle[t] !== M.Weapon) return;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[3 * t + k] * 3;
      if (
        Math.hypot(mesh.positions[v] - x, mesh.positions[v + 2] - z) >=
        diameter / 2
      )
        return;
    }
  }
  return faces;
}

function clear(strip: IStripResult) {
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const edits = new StripEdits(mesh);
  const links = new StripSupports(mesh);
  const removals: IRemoval[] = [];
  for (const root of strip.removals) {
    if (!batteryArms.includes(root.location)) {
      removals.push(root);
      continue;
    }
    const faces = liner(mesh, links, root);
    if (!faces || !edits.remove(faces)) return;
    removals.push({
      ...root,
      removedTriangles: root.removedTriangles + faces.length,
    });
  }
  return { ...strip, removals, surfaces: edits.apply(strip.surfaces) };
}

export function pairedArmLiners(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
  original: IStripResult['surfaces'],
  loadout: IGalleryRoster['loadout'],
):
  | {
      high: IStripResult;
      low: IStripResult;
      studio: ReturnType<typeof galleryCutPlan>;
      board: ReturnType<typeof galleryCutPlan>;
    }
  | undefined {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues ||
    geometry.sections.includes(S.LEFT_HAND) ||
    geometry.sections.includes(S.RIGHT_HAND)
  )
    return;
  const weapons = batteryArms.map((arm) =>
    status.weapons.filter((w) => w.location === arm),
  );
  if (
    weapons.some(
      (guns) => guns.length !== 1 || guns[0].isRearMounted !== false,
    ) ||
    weapons[0][0].style !== weapons[1][0].style ||
    parseStyle(weapons[0][0].style).family !== 'ppc' ||
    [high, low].some((s) =>
      batteryArms.some(
        (arm) =>
          !s.removals.some(
            (r) => r.location === arm && r.kind === 'trim' && r.axis,
          ),
      ),
    )
  )
    return;
  const ports = pairedLinerPorts(
    high,
    low,
    geometry,
    status,
    original,
    loadout,
  );
  const studio = clear(ports?.studio.strip ?? high),
    board = studio && clear(ports?.board.strip ?? low);
  if (!studio || !board || !confirmedArmStrips(studio, board, [1, 1])) return;
  // The forearm's measured reach changes when the liner goes. Preserve
  // its existing shoulder and elbow selectors for the damage rehearsal.
  const detailed = galleryCutPlan(high.surfaces, geometry);
  const coarse = galleryCutPlan(low.surfaces, geometry);
  if (ports) {
    detailed.refined.push(ports.studio.cut);
    coarse.refined.push(ports.board.cut);
  }
  return { high: studio, low: board, studio: detailed, board: coarse };
}
