/**
 * Recover a detachable five-well sleeve around a split Arrow IV's arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripResult, IRemoval } from './types';

import { barrelFaces, boreProbe } from './barrelAxis';
import { launcherOutline } from './launcherOutline';
import { removalShortfall, supported } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { attachedOnlyTo, shellWitness } from './stripShellGeometry';

/** Probe the printed recesses along the lip normal. A flat plate, raised
 * studs or a single large cavity cannot establish this five-well pose. */
export function splitArrow(
  result: IStripResult,
  location: L,
): IStripResult | undefined {
  const label = { location, rear: false };
  const missing = removalShortfall(label, 0, 1);
  if (
    !result.warnings.includes(missing) ||
    result.removals.some((r) => r.location === location && !r.rear)
  )
    return;
  const { height: body, upper } = galleryBounds(result.surfaces);
  const mesh = stripMesh(result.surfaces, G.Upper);
  const rightSide = location === L.RIGHT_ARM;
  const edge = rightSide ? upper.hi[0] : -upper.lo[0];
  const parts = mesh.shells.filter(
    (s) =>
      (rightSide ? s.lo[0] : -s.hi[0]) > edge / 2 &&
      s.lo[1] > 0 &&
      s.triangles.every((i) => mesh.materialByTriangle[i] === M.Weapon),
  );
  if (parts.length !== 1) return;
  const [part] = parts;
  const piece = {
    kind: 'shell' as const,
    shell: part.id,
    lo: part.lo,
    hi: part.hi,
  };
  const housing = supported(mesh, piece, 1, body, true);
  const support = housing?.support;
  if (support === undefined || !attachedOnlyTo(mesh, part, [support])) return;
  const sleeveWells = 5;
  const lip = launcherOutline(mesh, part.id, 1, sleeveWells);
  if (!lip) return;
  const { frame, width, height } = lip;
  const size = Math.min(width, height);
  if (
    size < Math.max(width, height) * 0.9 ||
    size < body * 0.08 ||
    frame.forward[1] < 0.85
  )
    return;
  const center = new Vector3().fromArray(frame.origin);
  const forward = new Vector3().fromArray(frame.forward);
  const up = new Vector3().fromArray(frame.up);
  const shaft = {
    forward,
    up,
    right: forward.clone().cross(up),
    width,
    height,
  };
  const probe = boreProbe(barrelFaces(mesh, piece, 1), shaft, center);
  for (const x of [-0.25, 0, 0.25])
    for (const z of [-0.25, 0, 0.25]) {
      const depth = probe(x, z) / size;
      const well = Math.abs(x) === Math.abs(z);
      if (well ? !(depth > 0.09 && depth < 0.2) : !(Math.abs(depth) < 0.04))
        return;
    }
  const backing = barrelFaces(mesh, { kind: 'shell', shell: support }, 1);
  const reach = boreProbe(backing, shaft, center)(0, 0);
  if (!(reach > size * 0.15 && reach < size)) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(part.triangles)) return;
  const root: IRemoval = {
    ...label,
    kind: 'shell',
    sleeveWells,
    stockPiece: {
      style: 'artillery.arrow-iv.s3',
      shells: [shellWitness(part)],
    },
    center: applyFrame(frame, [0, -reach, 0]),
    width,
    height,
    reach: reach * frame.forward[1],
    axis: { frame, width, height, reach },
    capTriangles: 0,
    removedTriangles: part.triangles.length,
  };
  // The library piece has a single opening. A corroborated axis does
  // not certify that the replacement reproduces the artist's five wells.
  return {
    surfaces: edits.apply(result.surfaces),
    removals: [...result.removals, root],
    warnings: result.warnings.map((w) =>
      w === missing ? 'strip-review:' + location + ':five-well-arrow' : w,
    ),
  };
}
