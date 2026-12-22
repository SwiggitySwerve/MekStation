/**
 * A one-piece torso may have two distinct launchers in the very same
 * plane. Inspect each side independently before touching the common shell.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { traceLoops } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IWell, IWellGraph, IWellPlane } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { panelTopology } from './chestWells';
import { weldedOutline } from './launcherOutline';
import { pairedBoardSocket } from './pods';
import { distance } from './seats';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { LIP_TOLERANCE, plates, wellGraph, wellsOnPlane } from './stripWells';

const sides = [L.LEFT_TORSO, L.RIGHT_TORSO] as const;

function trimPlate(
  graph: IWellGraph,
  { normal, d, shell }: IWellPlane,
  wells: readonly IWell[],
  height: number,
  location: L,
) {
  const { mesh, points } = graph;
  const bounds = new Box3().setFromPoints(
    wells.flatMap((w) => w.rim.map((v) => points[v])),
  );
  const pivot = bounds.getCenter(new Vector3());
  pivot.addScaledVector(normal, d - normal.dot(pivot));
  // Leave the original casing in place. The cut needs just enough
  // clearance behind the deepest tube to expose one continuous floor.
  const reach = Math.max(...wells.map((w) => w.depth)) * 1.3;
  const at = pivot.clone().addScaledVector(normal, -reach);
  const span = bounds.getSize(new Vector3()).length();
  const box = bounds.expandByScalar(
    4 * Math.sqrt(Math.max(...wells.map((w) => w.area)) / Math.PI),
  );
  try {
    const trim = trimProtrusion(mesh, {
      shell,
      plane: { point: at.toArray(), normal: normal.toArray() },
      box: { lo: box.min.toArray(), hi: box.max.toArray() },
      tolerance: reach * 0.001,
    });
    const { corners, border, at: incident } = panelTopology(graph);
    const web = new Set(trim.removed);
    const clipped = new Set(trim.clipped);
    const bores = new Set(wells.flatMap((w) => [...w.faces]));
    if (
      trim.caps.length !== 1 ||
      trim.caps[0].loops !== 1 ||
      trim.pieces.filter((p) => p.removed).length !== 1 ||
      [...bores].some((f) => !web.has(f)) ||
      trim.removed.some(
        (f) =>
          !bores.has(f) &&
          corners(f).some(
            (v) => Math.abs(normal.dot(points[v]) - d) > height * LIP_TOLERANCE,
          ),
      )
    )
      return;
    // Ignore color splits only inside the discarded plate. Every surviving
    // edge must reach the clipped wall and form a single complete rim.
    const edges = border(web);
    if (
      edges.some(([a, b]) =>
        incident(a, b).some((f) => !web.has(f) && !clipped.has(f)),
      )
    )
      return;
    const lip = edges.filter(([a, b]) =>
      incident(a, b).some((f) => clipped.has(f)),
    );
    const loops = traceLoops(lip, (v) => [points[v].x, points[v].z]);
    if (
      loops.length !== 1 ||
      loops[0].length !== lip.length ||
      trim.clipped.some((f) => !corners(f).some((v) => loops[0].includes(v)))
    )
      return;
    const face = weldedOutline(
      points,
      loops[0],
      wells.map((w) => w.rim),
      pivot,
      normal,
      span,
    );
    if (!face?.wells || face.wells.length !== wells.length) return;
    const bank: IRemoval = {
      kind: 'trim',
      location,
      rear: false,
      openings: wells.length,
      center: applyFrame(face.frame, [0, -reach, 0]),
      reach,
      width: face.width,
      height: face.height,
      face,
      removedTriangles: trim.removed.length + trim.clipped.length,
      capTriangles: trim.capTriangles,
    };
    return { trim, bank };
  } catch (error) {
    if (!isTrimError(error)) throw error;
  }
}

function measure(raw: IStripResult, count: number) {
  const { surfaces } = raw;
  const warnings = raw.warnings.slice();
  for (const location of sides) {
    const warning = warnings.indexOf(
      removalShortfall({ location, rear: false, openings: count }, 0, 1),
    );
    if (warning === -1 || raw.removals.some((r) => r.location === location))
      return;
    warnings.splice(warning, 1);
  }
  const { height } = galleryBounds(surfaces);
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, G.Upper);
  if (mesh.shells.length !== 1) return;
  const graph = wellGraph(mesh);
  const { corners } = panelTopology(graph);
  const matches = plates(graph, 1, height).flatMap((plane) => {
    if (plane.faces.length < count * 2) return [];
    const banks = sides.flatMap((location) => {
      const left = location === L.LEFT_TORSO;
      const faces = plane.faces.filter((f) =>
        corners(f).every((v) => {
          const p = graph.points[v];
          return p.z < eye.lo[2] && (left ? p.x < eye.lo[0] : p.x > eye.hi[0]);
        }),
      );
      const wells = wellsOnPlane(graph, { ...plane, faces }, height, count);
      if (!wells) return [];
      const fit = trimPlate(graph, plane, wells, height, location);
      return fit ? [fit] : [];
    });
    return banks.length === 2 ? [banks] : [];
  });
  if (matches.length !== 1) return;
  const edits = new StripEdits(mesh);
  if (!matches[0].every(({ trim }) => edits.trim(trim))) return;
  const banks = matches[0].map((m) => m.bank);
  return {
    banks,
    strip: {
      surfaces: edits.apply(surfaces),
      removals: [...raw.removals, ...banks],
      warnings,
    },
  };
}

export function pairedTwinPlates(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (
    geometry.configuration !== C.BIPED ||
    geometry.rigid ||
    status.issues ||
    !geometry.sections.includes(S.LEFT_TORSO) ||
    !geometry.sections.includes(S.RIGHT_TORSO)
  )
    return;
  const racks = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (
    racks.length !== 2 ||
    racks.some((w) => w.isRearMounted || w.style !== racks[0].style) ||
    sides.some(
      (side) =>
        !racks.some((w) => w.location === side) ||
        status.weapons.filter((w) => w.location === side).length !== 1,
    )
  )
    return;
  const count = launcherOpenings(racks[0].style);
  if (count < 6) return;
  const a = measure(high, count);
  const b = a && measure(low, count);
  if (!a || !b) return;
  for (const [i, bank] of a.banks.entries()) {
    const coarse = b.banks[i];
    const face = bank.face!,
      other = coarse.face!;
    if (pairedBoardSocket(coarse, bank).face !== face) return;
    // A matching envelope alone cannot establish which tubes were open.
    // Non-overlapping profiles make each half-radius match unique.
    for (const w of face.wells!) {
      const p = applyFrame(face.frame, [w.x, 0, w.z]);
      if (
        !other.wells!.some(
          (q) =>
            distance(p, applyFrame(other.frame, [q.x, 0, q.z])) <
            Math.min(w.radius, q.radius) / 2,
        )
      )
        return;
    }
  }
  return { high: a.strip, low: b.strip };
}
