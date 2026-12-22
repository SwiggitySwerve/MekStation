/**
 * Trace the artist shoulder from a known forearm to its surviving socket.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';
import type { StripSupports } from './stripSupports';

import { supportedHand, touchingShells } from './repairArm';
import { attached, fragmentTree } from './verifyFragments';

type Shell = IStripMesh['shells'][number];

interface IShoulder {
  readonly parents: Shell[];
  readonly limb: Shell[];
  readonly sockets: Shell[];
}

export function armNeighbors(
  mesh: IStripMesh,
  contacts: StripSupports,
  parts: readonly Shell[],
): Shell[] {
  return [...new Set(parts.flatMap((s) => contacts.neighbors(s.id)))]
    .map((id) => mesh.shells[id])
    .filter((s) => !parts.includes(s));
}

/** A disconnected stud belongs to the armor only when an actual enclosure
 * test puts it inside a connected shoulder plate. Neither removing the
 * forearm nor removing the full chain may leave another part unsupported. */
export function supportedShoulder(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  contacts: StripSupports,
  side: readonly Shell[],
  reach: readonly Shell[],
): IShoulder | undefined {
  const parents = armNeighbors(mesh, contacts, reach);
  const candidates = side.filter((s) => !reach.includes(s));
  if (!parents.length || !parents.every((s) => candidates.includes(s))) return;
  const upper = [...touchingShells(mesh, candidates, parents[0])];
  if (!supportedHand(mesh, reach, upper, body, 0)) return;
  const studs = candidates.filter(
    (s) =>
      !upper.includes(s) &&
      !contacts.neighbors(s.id).length &&
      upper.some((p) => contacts.embedded(s.id, p.id)),
  );
  const shoulder = [...upper, ...studs];
  const limb = [...reach, ...shoulder];
  if (
    limb.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    (studs.length && attached(fragmentTree(mesh, studs), G.Lower, body)) ||
    !contacts.accept(reach.flatMap((s) => s.triangles)) ||
    !contacts.accept(shoulder.flatMap((s) => s.triangles))
  )
    return;
  return { parents, limb, sockets: armNeighbors(mesh, contacts, limb) };
}
