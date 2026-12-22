/**
 * A bank of shallow lenses can expose only a fraction of its sleeve.
 * Measure the whole shaft but keep the forearm and its front plate.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { frontFace } from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';

export function measureArmSleeve(
  mesh: IStripMesh,
  shell: IStripMesh['shells'][number],
  bodyHeight: number,
):
  | { root: IRemoval; triangles: readonly number[]; support: number }
  | undefined {
  const { lo, hi, id, triangles } = shell;
  const width = span(shell, 0),
    height = span(shell, 2);
  const x = (lo[0] + hi[0]) / 2,
    z = (lo[2] + hi[2]) / 2;
  if (
    lo[1] < bodyHeight * 0.15 ||
    width < 0.025 * bodyHeight ||
    width > 0.07 * bodyHeight ||
    height < 0.9 * width ||
    height > 1.3 * width ||
    span(shell, 1) < 2.25 * width ||
    span(shell, 1) > 3.75 * width ||
    triangles.some((f) => mesh.materialByTriangle[f] !== M.Weapon)
  )
    return;
  const part = { kind: 'shell' as const, shell: id, lo, hi };
  const backing = frontFace(mesh, part, x, z, 1);
  if (
    backing.shell === undefined ||
    backing.triangle === undefined ||
    mesh.protectedFaces.has(backing.triangle)
  )
    return;
  const reach = hi[1] - backing.depth;
  if (!(reach > 0 && reach < 0.25 * width)) return;
  const axis = barrelAxis(
    mesh,
    {
      ...part,
      support: backing.shell,
      center: [x, backing.depth, z],
      width,
      height,
      reach,
    },
    1,
  );
  if (
    !axis ||
    axis.reach < 0.08 * width ||
    axis.reach > 0.25 * width ||
    axis.frame.forward[1] < 0.99 ||
    Math.abs(axis.width - axis.height) > 0.1 * width ||
    Math.abs(axis.width - width) > 0.12 * width
  )
    return;
  // Decimation can bring a bevel in front of the box center. Require a
  // visible lens and real support at the measured bore, not that corner.
  const [mx, , mz] = axis.frame.origin;
  const hit = frontFace(mesh, undefined, mx, mz, 1);
  const center = applyFrame(axis.frame, [0, -axis.reach, 0]);
  if (hit.shell !== id || hit.depth <= center[1]) return;
  const root: IRemoval = {
    location: x < 0 ? L.LEFT_ARM : L.RIGHT_ARM,
    rear: false,
    kind: 'shell',
    center,
    width,
    height,
    axis,
    reach: axis.reach,
    removedTriangles: triangles.length,
    capTriangles: 0,
  };
  return { root, triangles, support: backing.shell };
}

export function stripArmSleeves(
  strip: IStripResult,
  bilateral: boolean,
): IStripResult | undefined {
  const { surfaces, removals, warnings } = strip;
  const mesh = stripMesh(surfaces, G.Upper);
  const { height } = galleryBounds(surfaces);
  const found = mesh.shells.flatMap((s) => {
    if (Math.abs((s.lo[0] + s.hi[0]) / 2) < 0.24 * height) return [];
    const measured = measureArmSleeve(mesh, s, height);
    return measured ? [measured] : [];
  });
  if (found.length !== (bilateral ? 6 : 3)) return;
  // The inside and outside sleeves extend past a shorter center insert.
  // A two-gun variant must occupy the two full-depth openings first.
  const bank = found
    .map(({ root }) => root)
    .sort((a, b) => a.center[0] - b.center[0]);
  const [outside, middle, inside] = bank;
  if (
    !bilateral &&
    (bank.some((r) => r.location !== L.LEFT_ARM) ||
      middle.axis!.reach >=
        Math.min(outside.axis!.reach, inside.axis!.reach) * 0.9 ||
      middle.center[2] >= Math.min(outside.center[2], inside.center[2]) ||
      Math.abs(middle.center[0] - (outside.center[0] + inside.center[0]) / 2) >
        0.2 * middle.width)
  )
    return;
  const edits = new StripEdits(mesh);
  const added: IRemoval[] = [];
  for (const { root, triangles } of found) {
    if (!edits.remove(triangles)) return;
    added.push(
      !bilateral && root === inside ? { ...root, stockSocketOrder: 1 } : root,
    );
  }
  return {
    surfaces: edits.apply(surfaces),
    removals: [...removals, ...added],
    warnings,
  };
}
