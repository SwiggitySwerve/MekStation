/**
 * A quad print can have an extra laser in the gap between its right
 * launchers. Prove the lens, sleeve and carrier on both meshes before
 * clearing it. It cannot satisfy a stock weapon on the opposite side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IStripResult } from './types';

import { barrelAxis } from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import {
  backs,
  barrelShape,
  frontFace,
  removalShortfall,
  supported,
} from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { matchingShell, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

function outlet(source: IStripResult) {
  const right = source.removals.filter((r) => r.location === L.RIGHT_TORSO);
  const [a, b] = right;
  if (
    right.length !== 2 ||
    !a.face ||
    !b.face ||
    !source.warnings.includes(
      removalShortfall({ location: L.LEFT_TORSO, rear: false }, 0, 1),
    )
  )
    return;
  const original = stripMesh(source.surfaces, G.Lower);
  const carrier = original.shells.find((s) =>
    right.every((r) => backs(original, s, r)),
  );
  if (!carrier) return;
  // Look down the independently confirmed bank axis at its midpoint.
  const origin = new Vector3(...a.face.frame.origin)
    .lerp(new Vector3(...b.face.frame.origin), 0.5)
    .toArray();
  const frame = { ...a.face.frame, origin };
  const mesh = stripMesh(
    transformByFrame(source.surfaces, invertFrame(frame)),
    G.Lower,
  );
  const hit = frontFace(mesh, undefined, 0, 0, 1);
  if (hit.shell === undefined || hit.depth <= 0) return;
  const lens = mesh.shells[hit.shell],
    contacts = new ShellContacts(mesh);
  const joined = contacts.neighbors(lens.id);
  if (joined.length !== 1) return;
  const tube = mesh.shells[joined[0]];
  const { lo, hi } = tube;
  const piece = {
    kind: 'shell' as const,
    shell: tube.id,
    lo,
    hi,
    insert: lens.id,
  };
  const { height } = galleryBounds(source.surfaces);
  const c = barrelShape(piece, height) && supported(mesh, piece, 1, height);
  if (
    !c ||
    c.support === undefined ||
    lo[1] <= 0 ||
    c.reach < 2 * Math.max(c.width, c.height) ||
    ![0, 1, 2].every(
      (i) =>
        lens.lo[i] > lo[i] &&
        lens.hi[i] < hi[i] &&
        span(lens, i) > 0.55 * c.width &&
        span(lens, i) < 0.85 * c.width,
    )
  )
    return;
  const backing = mesh.shells[c.support];
  const neighbors = contacts.neighbors(tube.id);
  if (neighbors.length !== 2 || !neighbors.includes(backing.id)) return;
  // Re-welding after a rotation must not merge two pieces or split a
  // bracket. Use the original, untransformed triangles for the edit.
  const foot = matchingShell(original, backing);
  if (
    !foot ||
    !matchingShell(original, lens) ||
    !matchingShell(original, tube) ||
    !new ShellContacts(original).neighbors(foot.id).includes(carrier.id)
  )
    return;
  const axis = barrelAxis(mesh, c, 1);
  if (!axis || axis.frame.forward[1] < 0.999) return;
  const [x, , z] = c.center;
  // Require visible glass in the center, surrounded by the barrel lip.
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    for (const [r, part] of [
      [0.07, lens],
      [0.35, tube],
    ] as const) {
      const hit = frontFace(
        mesh,
        undefined,
        x + Math.cos(angle) * c.width * r,
        z + Math.sin(angle) * c.height * r,
        1,
      );
      if (hit.shell !== part.id || hi[1] - hit.depth > 0.12 * c.width) return;
    }
  }
  const edit = new StripEdits(original);
  if (!edit.remove([...tube.triangles, ...lens.triangles])) return;
  const surfaces = edit.apply(source.surfaces);
  const after = stripMesh(surfaces, G.Lower);
  if (!after.shells.some((s) => right.every((r) => backs(after, s, r)))) return;
  return {
    axis: { ...axis, frame: composeFrames(frame, axis.frame) },
    strip: {
      ...source,
      surfaces,
      warnings: [...source.warnings, 'source-outlet:Right Torso:unmatched'],
    },
  };
}

export function clearCarrierOutlet(
  high: IStripResult,
  low: IStripResult,
  status: ReturnType<typeof rosterStatus>,
): IArmStrips | undefined {
  const weapons = status.weapons;
  if (
    weapons.length !== 6 ||
    weapons.some((w) => w.isRearMounted !== false) ||
    weapons.filter((w) => w.style === 'missile.torpedo.s1.r6').length !== 4 ||
    !weapons.some(
      (w) => w.location === L.LEFT_TORSO && w.style === 'laser.er.s3',
    ) ||
    !weapons.some((w) => w.location === L.HEAD && w.style === 'flamer.s1')
  )
    return;
  const studio = outlet(high),
    board = studio && outlet(low);
  if (!studio || !board || !barrelAxesAgree(studio.axis, board.axis)) return;
  return { high: studio.strip, low: board.strip };
}
