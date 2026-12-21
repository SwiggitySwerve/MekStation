/**
 * An inset rack above the cockpit can belong to the center torso. Require
 * a separate, measured shell inside a wider and taller retained casing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { launcherOutline } from './launcherOutline';

/** Cull side hardware before projecting any individual launcher faces. */
export function onCenterRoof(
  { kind, lo, hi }: IProtrusion,
  eye: ReturnType<typeof groupBounds>,
): boolean {
  return (
    kind === 'shell' &&
    eye.has &&
    lo[2] > eye.hi[2] &&
    hi[1] < eye.lo[1] &&
    lo[0] < 0 &&
    hi[0] > 0
  );
}

export function centerRoofInsert(
  mesh: IStripMesh,
  { lo, hi, support, shell }: ICandidate,
  openings: number,
): boolean {
  if (support === undefined) return false;
  const carrier = mesh.shells[support];
  if (![0, 2].every((i) => carrier.lo[i] < lo[i] && carrier.hi[i] > hi[i]))
    return false;
  const lip = launcherOutline(mesh, shell, 1, openings);
  return !lip?.projected && lip?.wells?.length === openings;
}
