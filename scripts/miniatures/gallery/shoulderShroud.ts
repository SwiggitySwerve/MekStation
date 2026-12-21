/**
 * Reassemble a stock sleeve from its capped armor shell and internal
 * pieces. Only the recorded seat may claim this piece.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { parseStyle } from '@/components/gameplay/miniatureAssets/weapons';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError, TrimMode } from '../mounts/trimTypes';
import { matchesBarrel, matchesBarrelFrame } from './barrels';
import { containedShaft } from './stripContainedShroud';
import { StripEdits, stripMesh } from './stripMesh';
import { attachedOnlyTo, witnessedShell } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

function shoulderInserts(
  mesh: IStripMesh,
  carrier: Shell,
  inserts: readonly Shell[],
) {
  const [bore, lens, rear] = inserts;
  return (
    inserts.length === 3 &&
    attachedOnlyTo(mesh, bore, [carrier.id, lens.id, rear.id]) &&
    attachedOnlyTo(mesh, lens, [bore.id]) &&
    attachedOnlyTo(mesh, rear, [bore.id])
  );
}

export function recoverShoulderShroud(
  root: IRemoval,
  seat: ISeatHardpoint,
  mesh: IStripMesh,
  original: readonly IMiniatureSurface[],
): { surfaces: readonly IMiniatureSurface[]; openings: number } | undefined {
  const source = root.stockPiece;
  if (
    !source ||
    !('cut' in source) ||
    !source.shroud ||
    root.kind !== 'trim' ||
    root.rear ||
    seat.group !== mesh.group ||
    seat.location !== root.location
  )
    return;
  const { cut, shroud } = source;
  if (
    cut.plane.point.some((v, i) => v !== root.center[i]) ||
    cut.plane.normal.some((v, i) => v !== (i === 1 ? 1 : 0))
  )
    return;
  const carrier = witnessedShell(mesh, shroud.carrier);
  const inserts = shroud.inserts.map((s) => witnessedShell(mesh, s));
  if (
    !carrier ||
    !inserts.every((s): s is Shell => !!s) ||
    new Set([carrier, ...inserts]).size !== inserts.length + 1
  )
    return;
  const arm = isArmLocation(root.location);
  if (arm) {
    // Only an estimated straight sleeve is known here. Preserve its paired
    // dimensions without promoting it to a measured bore direction.
    const {
      envelope,
      center: [x, y, z],
    } = root;
    if (
      parseStyle(source.style).family !== 'autocannon' ||
      root.axis ||
      root.supportAxis ||
      !seat.barrelFit?.estimated ||
      !envelope ||
      envelope.twin ||
      !matchesBarrelFrame(seat, {
        ...envelope,
        frame: { ...IDENTITY_FRAME, origin: [x, y + envelope.reach, z] },
      })
    )
      return;
  } else if (
    !root.axis ||
    !matchesBarrel(seat, root.axis) ||
    !shoulderInserts(mesh, carrier, inserts)
  )
    return;
  // Earlier removals can renumber the carrier. The source witness, never
  // the prior shell index, identifies which surface to split.
  try {
    const split = trimProtrusion(mesh, {
      ...cut,
      shell: carrier.id,
      mode: TrimMode.Split,
    });
    if (arm) {
      const shaft = containedShaft(mesh, root, carrier.id, split);
      if (
        !shaft ||
        shaft.length !== inserts.length ||
        !shaft.every((s) => inserts.includes(s))
      )
        return;
    }
    const removed = [...split.removed, ...inserts.flatMap((s) => s.triangles)];
    if (
      split.caps.length !== 1 ||
      split.caps[0].loops !== 1 ||
      split.capTriangles !== root.capTriangles ||
      split.pieces.filter((p) => p.removed).length !== 1 ||
      removed.length + split.clipped.length !== root.removedTriangles
    )
      return;
    const surfaces = StripEdits.splitPiece(mesh, original, {
      ...split,
      removed,
    });
    if (!surfaces) return;
    const piece = stripMesh(surfaces, mesh.group);
    if (
      piece.shells.length !== inserts.length + 1 ||
      !shroud.inserts.every((s) => witnessedShell(piece, s))
    )
      return;
    return { surfaces, openings: 1 };
  } catch (e) {
    if (!isTrimError(e)) throw e;
  }
}
