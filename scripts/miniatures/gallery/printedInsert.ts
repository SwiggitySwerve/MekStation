/**
 * Match a removed plate back to its own mesh and probe the original bore
 * floors in the studio lip's frame. An envelope alone cannot prove a hole.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  podBounds,
  type IPodWell,
} from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { barrelFaces, firstHit } from './barrelAxis';

export function printedPart(
  mesh: IStripMesh,
  board: IRemoval,
): IStripMesh['shells'][number] | undefined {
  const { center, width, height, reach } = board;
  if (!reach || board.kind !== 'shell' || board.rear || board.capTriangles)
    return;
  const parts = mesh.shells.filter(
    ({ lo, hi, triangles }) =>
      triangles.length === board.removedTriangles &&
      hi[1] === center[1] + reach &&
      lo[0] === center[0] - width / 2 &&
      hi[0] === center[0] + width / 2 &&
      lo[2] === center[2] - height / 2 &&
      hi[2] === center[2] + height / 2,
  );
  if (parts.length === 1) return parts[0];
}

export function printedFaces(
  mesh: IStripMesh,
  board: IRemoval,
): ReturnType<typeof barrelFaces> | undefined {
  const part = printedPart(mesh, board);
  if (part) return barrelFaces(mesh, { kind: 'shell', shell: part.id }, 1);
}

interface IPrintedInsert {
  readonly corners: ILauncherOutline['outline'];
  readonly bounds: ReturnType<typeof podBounds>;
  depth(x: number, z: number): number;
  open(well: IPodWell): boolean;
  shallow(well: IPodWell): boolean;
}

export function printedInsert(
  mesh: IStripMesh,
  board: IRemoval,
  lip: ILauncherOutline,
): IPrintedInsert | undefined {
  const faces = printedFaces(mesh, board);
  if (!faces) return;
  return probeInsert(faces, board.width, lip);
}

/** A multi-part plate needs each shell checked before removal. The
 * combined removal envelope cannot identify either row afterwards. */
export function printedShell(
  mesh: IStripMesh,
  shell: number,
  lip: ILauncherOutline,
): IPrintedInsert {
  const { lo, hi } = mesh.shells[shell];
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
  return probeInsert(faces, hi[0] - lo[0], lip);
}

function probeInsert(
  faces: ReturnType<typeof barrelFaces>,
  width: number,
  { frame, outline, width: span }: ILauncherOutline,
): IPrintedInsert {
  const vertices = faces.flat();
  const corners = outline.filter(([x, z]) => {
    const at = new Vector3(...applyFrame(frame, [x, 0, z]));
    return vertices.some((v) => v.distanceTo(at) < span * 0.001);
  });

  const ray = new Ray(new Vector3(), new Vector3(...frame.forward).negate());
  const depth = (x: number, z: number) => {
    ray.origin.fromArray(applyFrame(frame, [x, width, z]));
    return firstHit(ray, faces) - width;
  };
  const open = ({ x, z, radius }: IPodWell) => {
    const middle = depth(x, z);
    if (middle < radius / 2 || middle > 2 * radius) return false;
    return [-radius / 4, radius / 4].every((d) =>
      [depth(x + d, z), depth(x, z + d)].every(
        (v) => v > radius / 3 && v < 2 * radius,
      ),
    );
  };
  // Decimation can replace a level floor with a slope. Sample the
  // central eighth of the opening and require a shallow blind recess.
  const shallow = ({ x, z, radius }: IPodWell) => {
    const center = depth(x, z);
    return (
      center > radius / 3 &&
      center < radius &&
      [-radius / 8, radius / 8].every((d) =>
        [depth(x + d, z), depth(x, z + d)].every(
          (v) => v > radius / 4 && v < radius,
        ),
      )
    );
  };
  return { corners, bounds: podBounds(corners), depth, open, shallow };
}
