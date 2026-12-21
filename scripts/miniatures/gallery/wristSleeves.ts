/**
 * Short pulse lasers slide into two parallel sleeves on the same forearm.
 * A simplified rim can hide either insert from the ordinary four rays.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate, IProtrusion } from './stripCandidates';
import type { IStripMesh, StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis } from './barrelAxis';
import { sleeveSupport, visibleInsert } from './lensSleeve';
import { frontFace, supported } from './stripCandidates';
import { matchesLensShaft } from './stripPairedLenses';
import { ShellContacts } from './stripSupports';

/** Each sleeve and its separate lens must contact the faceplate. Both
 * sleeves also enter one underlying arm, with no third attachment. */
function observe(
  mesh: IStripMesh,
  piece: IProtrusion,
  height: number,
  contacts: ShellContacts,
) {
  const { lo, hi, shell } = piece;
  const hit = frontFace(
    mesh,
    undefined,
    (lo[0] + hi[0]) / 2,
    (lo[2] + hi[2]) / 2,
    1,
  );
  const insert = hit.shell;
  if (
    insert === undefined ||
    insert === shell ||
    (piece.insert !== undefined && piece.insert !== insert)
  )
    return;
  const c = supported(mesh, { ...piece, insert }, 1, height);
  if (
    c?.support === undefined ||
    !visibleInsert(mesh, c) ||
    hi[1] - hit.depth > 0.15 * c.width
  )
    return;
  const plate = c.support;
  const links = contacts.neighbors(shell);
  const arm = links.find((id) => id !== plate && id !== insert);
  const inside = contacts.neighbors(insert);
  if (
    arm === undefined ||
    links.length !== 3 ||
    !links.includes(plate) ||
    !links.includes(insert) ||
    !contacts.neighbors(plate).includes(arm) ||
    !inside.includes(shell) ||
    !inside.includes(plate) ||
    inside.some((id) => id !== shell && id !== plate && id !== arm)
  )
    return;
  const bore = barrelAxis(mesh, c, 1);
  const axis = bore ?? sleeveSupport(mesh, c);
  if (
    !axis ||
    axis.frame.forward[1] < 0.997 ||
    axis.reach < 0.15 * axis.width ||
    axis.reach > 0.3 * axis.width ||
    Math.abs(axis.width - axis.height) > 0.08 * axis.width ||
    (bore && !matchesLensShaft(mesh, c, bore))
  )
    return;
  const center = applyFrame(axis.frame, [0, -axis.reach, 0]);
  const triangles = [
    ...mesh.shells[shell].triangles,
    ...mesh.shells[insert].triangles,
  ];
  return { plate, arm, center, axis, bore, triangles };
}

export function wristSleeves(
  mesh: IStripMesh,
  edits: StripEdits,
  candidates: readonly ICandidate[],
  pieces: readonly IProtrusion[],
  height: number,
  loadout: readonly IMiniatureMount[],
  location: MechLocation,
): IRemoval[] | undefined {
  const anchors = candidates.filter((p) => p.insert !== undefined);
  if (anchors.length !== 1 || candidates.length > 2) return;
  const stock = loadout
    .filter((m) => m.location === location && !m.isRearMounted)
    .map(weaponModuleStyle)
    .filter((s) => !!s);
  if (stock.length !== 2 || stock.some((s) => s !== 'pulse.s1')) return;
  const [anchor] = anchors;
  const w = anchor.width;
  const row = pieces.filter(
    (p) =>
      p.kind === 'shell' &&
      p.lo[1] > 0 &&
      p.hi[1] - p.lo[1] > 2.5 * w &&
      Math.abs(p.hi[0] - p.lo[0] - w) < 0.08 * w &&
      Math.abs(p.hi[1] - anchor.hi[1]) < 0.1 * w &&
      Math.abs(p.lo[1] - anchor.lo[1]) < 0.1 * w &&
      Math.abs(p.lo[2] - anchor.lo[2]) < 0.2 * w &&
      Math.abs(p.hi[2] - anchor.hi[2]) < 0.2 * w,
  );
  if (
    row.length !== 2 ||
    candidates.some((c) => !row.some((p) => p.shell === c.shell))
  )
    return;
  const contacts = new ShellContacts(mesh);
  const pair = row
    .sort((a, b) => a.lo[0] - b.lo[0])
    .map((p) => observe(mesh, p, height, contacts));
  if (!pair.every((p) => !!p)) return;
  const [a, b] = pair;
  const across = new Vector3(...b.center).sub(new Vector3(...a.center));
  const direction = new Vector3(...a.axis.frame.forward);
  if (
    a.arm !== b.arm ||
    a.plate !== b.plate ||
    (!a.bore && !b.bore) ||
    direction.distanceTo(new Vector3(...b.axis.frame.forward)) > 0.025 ||
    Math.abs(a.axis.width - b.axis.width) > 0.06 * w ||
    Math.abs(a.axis.reach - b.axis.reach) > 0.03 * w ||
    Math.abs(direction.dot(across)) > 0.04 * w ||
    across.x < 0.85 * w ||
    across.x > 1.15 * w ||
    Math.abs(across.z) > 0.2 * w
  )
    return;
  if (!edits.remove(pair.flatMap((p) => p.triangles))) return;
  return pair.map(({ axis, center, triangles, bore }) => {
    const { frame, width, height, reach } = axis;
    const up = across
      .clone()
      .cross(new Vector3(...frame.forward))
      .normalize()
      .toArray();
    const rolled = { ...axis, frame: { ...frame, up } };
    return {
      location,
      kind: 'shell',
      rear: false,
      center,
      width,
      height,
      reach,
      removedTriangles: triangles.length,
      capTriangles: 0,
      ...(bore ? { axis: rolled } : { supportAxis: rolled }),
    };
  });
}
