/**
 * Recover one elevated launcher whose overlapping shroud and liner share
 * the same ten bores. Keep both castings and all cockpit paint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { printedShell } from './printedInsert';
import { distance } from './seats';
import { removalShortfall } from './stripCandidates';
import { launcherPlate } from './stripLaunchers';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { plates, wellGraph } from './stripWells';
import { towerPlate } from './towerPlate';

function measure(strip: IStripResult, location: L, openings: number) {
  const { surfaces, warnings, removals } = strip;
  if (
    warnings.length !== 1 ||
    warnings[0] !==
      removalShortfall({ location, rear: false, openings }, 0, 1) ||
    removals.some((r) => r.location === location || r.openings)
  )
    return;
  const { height, upper } = galleryBounds(surfaces);
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, G.Upper);
  const towers = mesh.shells.filter((s) => s.hi[2] === upper.hi[2]);
  if (towers.length !== 1) return;
  const [{ id, lo, hi, triangles }] = towers;
  if (
    (location === L.LEFT_TORSO ? hi[0] >= eye.lo[0] : lo[0] <= eye.hi[0]) ||
    lo[1] >= 0 ||
    hi[1] <= 0 ||
    hi[2] <= eye.hi[2] ||
    triangles.some(
      (t) =>
        mesh.protectedFaces.has(t) && mesh.materialByTriangle[t] !== M.Helmet,
    ) ||
    !launcherPlate(
      mesh,
      { kind: 'shell', shell: id, lo, hi },
      1,
      height,
      openings,
    )
  )
    return;
  const neighbors = new ShellContacts(mesh).neighbors(id);
  if (
    neighbors.length !== 1 ||
    !mesh.shells[neighbors[0]].triangles.some(
      (t) => mesh.materialByTriangle[t] === M.Eye,
    )
  )
    return;
  const data = wellGraph(mesh);
  const fits = plates(data, 1, height).flatMap((plane) => {
    if (
      plane.shell !== id ||
      plane.faces.length < openings * 3 ||
      plane.normal.z >= 0
    )
      return [];
    const fit = towerPlate(data, plane, height, openings);
    return fit ? [fit] : [];
  });
  if (fits.length !== 1) return;
  const [fit] = fits;
  // Isolate only the measured plates when probing. The enclosing shroud
  // may also carry helmet paint and is never eligible for shell removal.
  const platesOnly = {
    ...mesh,
    shells: mesh.shells.map((s) =>
      s.id === id ? { ...s, triangles: fit.removed } : s,
    ),
  };
  const edits = new StripEdits(mesh);
  if (!edits.closeWells(fit.removed, fit.patch, fit.support)) return;
  const { face, center, reach } = fit;
  const bank: IRemoval = {
    kind: 'wells',
    location,
    rear: false,
    openings,
    face,
    center,
    reach,
    width: face.width,
    height: face.height,
    removedTriangles: fit.removed.length,
    capTriangles: fit.patch.indices.length / 3,
  };
  return {
    strip: {
      surfaces: edits.apply(surfaces),
      removals: [...removals, bank],
      warnings: [],
    },
    face,
    probe: (lip: typeof face) => printedShell(platesOnly, id, lip),
  };
}

export function pairedTowerRack(
  studio: IStripResult,
  board: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const launchers = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (launchers.length !== 1) return;
  const [{ location, isRearMounted, style }] = launchers;
  if (
    isRearMounted ||
    (location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO) ||
    status.weapons.filter((w) => w.location === location).length !== 1
  )
    return;
  const count = launcherOpenings(style);
  if (count !== 10) return;
  const high = measure(studio, location, count);
  const low = high && measure(board, location, count);
  if (!high || !low) return;
  const lip = high.face,
    coarse = low.face;
  if (
    !lip.wells ||
    !coarse.wells ||
    lip.outline.length !== 8 ||
    distance(lip.frame.origin, coarse.frame.origin) > lip.width * 0.01 ||
    distance(lip.frame.forward, coarse.frame.forward) > 0.002 ||
    Math.abs(lip.width - coarse.width) + Math.abs(lip.height - coarse.height) >
      lip.width * 0.01
  )
    return;
  const a = high.probe(lip),
    b = low.probe(lip);
  if (
    a.corners.length !== lip.outline.length ||
    b.corners.length <= lip.outline.length / 2
  )
    return;
  const remaining = new Set(coarse.wells);
  for (const w of lip.wells) {
    const at = applyFrame(lip.frame, [w.x, 0, w.z]);
    const matching = [...remaining].filter(
      (q) =>
        distance(at, applyFrame(coarse.frame, [q.x, 0, q.z])) < w.radius / 2,
    );
    if (
      matching.length !== 1 ||
      !a.open(w) ||
      !b.open(w) ||
      Math.abs(a.depth(w.x, w.z) - b.depth(w.x, w.z)) > w.radius / 2
    )
      return;
    remaining.delete(matching[0]);
  }
  return { high: high.strip, low: low.strip };
}
