/**
 * An enclosed shaft travels with its casing. A bounding box alone cannot
 * separate an independent ornament from the weapon it overlaps.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { ITrimResult } from '../mounts/trimTypes';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { crosses } from '../mounts/checks';
import { fragmentTree, shellTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

/** Undefined leaves ordinary trims alone. An ambiguous long insert (null)
 * must stop the trim so the bare arm cannot retain half a gun. */
export function containedShaft(
  mesh: IStripMesh,
  {
    center: [x, y, z],
    width,
    height,
    reach,
  }: Pick<IRemoval, 'center' | 'width' | 'height' | 'reach'>,
  carrier: number,
  trim: ITrimResult,
): readonly Shell[] | null | undefined {
  if (!reach || reach < Math.max(width, height) * 2.5) return;
  const parts = mesh.shells.filter(
    ({ id, lo, hi }) =>
      id !== carrier &&
      lo[1] > y &&
      hi[1] < y + reach &&
      lo[0] > x - width / 2 &&
      hi[0] < x + width / 2 &&
      lo[2] > z - height / 2 &&
      hi[2] < z + height / 2,
  );
  // An internal tube runs most of the length of the sleeve. A shallow
  // inset or a small decoration near one end is not a shaft.
  if (
    !parts.some((p) => p.lo[1] < y + reach * 0.15) ||
    !parts.some((p) => p.hi[1] > y + reach * 0.85)
  )
    return;
  if (
    parts.length !== 4 ||
    trim.caps.length !== 1 ||
    trim.caps[0].loops !== 1 ||
    !trim.removed.length ||
    parts.some((p) =>
      p.triangles.some((t) => mesh.materialByTriangle[t] !== M.Weapon),
    )
  )
    return null;

  // All four components must form one assembly, with no external
  // connections except to the removed half of the original sleeve.
  const contacts = new ShellContacts(mesh);
  const connected = new Set([parts[0].id]);
  for (const id of connected)
    for (const other of contacts.neighbors(id)) {
      if (other === carrier) continue;
      if (!parts.some((p) => p.id === other)) return null;
      connected.add(other);
    }
  if (connected.size !== parts.length) return null;
  const shaft = fragmentTree(mesh, parts);
  const gone = new Set(trim.removed);
  const retained = mesh.shells[carrier].triangles.filter((t) => !gone.has(t));
  if (
    !crosses(shaft, shellTree(mesh, carrier, trim.removed)) ||
    !retained.length ||
    crosses(shaft, shellTree(mesh, carrier, retained))
  )
    return null;
  return parts;
}
