/**
 * Register the staggered launcher inserts on a domed tripod body.
 * The five forward tubes are parallel but their rims are not coplanar.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IMeasuredMouth } from './stockPieces';
import type { IRemoval, IStripResult } from './types';

import { roundRing } from './barrelSections';
import { distance, seatContact } from './seats';
import { frontFace, removalShortfall } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import {
  attachedOnlyTo,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';
import { restoreBankClearance } from './tripodBankEdges';

type Shell = IStripMesh['shells'][number];
type Status = ReturnType<typeof rosterStatus>;
interface IColumn {
  at: FrameVec3;
  shell: number;
  rise: number;
  pitch: number;
  radius?: number;
}

const flanks = [L.LEFT_TORSO, L.RIGHT_TORSO];
const styleFor = (n: number) =>
  n === 5 ? 'missile.lrm.s1.r5' : 'missile.srm.s1.r2';

/** The visible floor is recessed in the front of a separate insert.
 * Check its circle in the detailed print, the actual step on both meshes,
 * and a single support shell immediately behind every aperture. */
function observe(
  mesh: IStripMesh,
  shell: Shell,
  count: number,
  detailed: boolean,
) {
  const x0 = shell.lo[0],
    pitch = span(shell, 0) / count,
    z = (shell.lo[2] + shell.hi[2]) / 2;
  if (Math.abs(pitch - span(shell, 2)) > pitch * 0.06) return;
  const points = [
    ...new Set(
      shell.triangles.flatMap((f) =>
        [0, 1, 2].map((i) => mesh.indices[f * 3 + i]),
      ),
    ),
  ].map((i) => new Vector3().fromArray(mesh.positions, 3 * i));
  const columns: IColumn[] = [];
  const skip = {
    kind: 'shell' as const,
    shell: shell.id,
    lo: shell.lo,
    hi: shell.hi,
  };
  for (let i = 0; i < count; i++) {
    const x = x0 + pitch * (i + 0.5);
    const hit = frontFace(mesh, undefined, x, z, 1),
      back = frontFace(mesh, skip, x, z, 1);
    const exposure = hit.depth - back.depth;
    if (
      hit.shell !== shell.id ||
      back.shell === undefined ||
      exposure < pitch * 0.39 ||
      exposure > pitch * 0.91
    )
      return;
    const near = points.filter(
      (p) => Math.hypot(p.x - x, p.z - z) < pitch * 0.73,
    );
    const heights = near
      .filter((p) => Math.abs(p.x - x) <= pitch * 0.55)
      .map((p) => p.y - back.depth);
    const rise = Math.min(...heights.filter((h) => h > pitch * 0.82));
    if (!Number.isFinite(rise) || Math.abs(rise / pitch - 0.875) > 0.065)
      return;
    let radius: number | undefined;
    if (detailed) {
      const floor = near.filter(
        (p) =>
          Math.abs(p.y - hit.depth) < pitch * 0.001 &&
          Math.hypot(p.x - x, p.z - z) < pitch * 0.29,
      );
      const ring = roundRing(floor, Math.PI * 0.7);
      if (
        !ring ||
        Math.abs(ring.radius / pitch - 0.1875) > 0.01 ||
        Math.hypot(ring.x - x, ring.z - z) > pitch * 0.01 ||
        Math.abs((rise - exposure) / pitch - 5 / 12) > 0.02
      )
        return;
      radius = ring.radius;
    }
    columns.push({
      at: [x, back.depth, z] as const,
      shell: back.shell,
      rise,
      pitch,
      radius,
    });
  }
  if (
    columns.some((c) => c.shell !== columns[0].shell) ||
    !attachedOnlyTo(mesh, shell, [columns[0].shell])
  )
    return;
  return columns;
}

/** Prove the exact shell selections again on the untouched source before
 * allowing an equipment-specific stock piece. The contact is on a real
 * tube's backing, never a virtual plane spanning the curved armor. */
export function steppedBankMouths(
  root: IRemoval,
  seat: ISeatHardpoint,
  mesh: IStripMesh,
): readonly IMeasuredMouth[] | undefined {
  const source = root.stockPiece;
  const n = root.openings;
  const radius = root.steppedRadius;
  if (
    !source ||
    !('shells' in source) ||
    root.kind !== 'shell' ||
    root.rear ||
    !n ||
    !(n === 2 || n === 5) ||
    source.style !== styleFor(n) ||
    seat.location !== root.location ||
    seat.facing !== HardpointFacing.FRONT ||
    seat.group !== G.Upper ||
    mesh.group !== G.Upper ||
    seat.anchor.rest.forward[1] !== 1 ||
    distance(seatContact(seat), root.center) > root.height * 0.5 ||
    !radius ||
    !Number.isFinite(radius)
  )
    return;
  const split = root.location === L.CENTER_TORSO;
  if (
    split
      ? n !== 2 || source.shells.length !== 2
      : !flanks.includes(root.location) || source.shells.length !== 1
  )
    return;
  const columns: IColumn[] = [];
  for (const witness of source.shells) {
    const shell = witnessedShell(mesh, witness);
    if (!shell) return;
    const row = observe(mesh, shell, split ? 1 : n, false);
    if (!row) return;
    columns.push(...row);
  }
  if (
    columns.length !== n ||
    !columns.some((c) => distance(c.at, root.center) < c.pitch * 0.01) ||
    columns.some((c) => Math.abs(radius / c.pitch - 0.1875) > 0.01) ||
    !(split
      ? columns[0].at[0] * columns[1].at[0] < 0
      : columns.every(
          (c) =>
            Math.sign(c.at[0]) === (root.location === L.LEFT_TORSO ? -1 : 1),
        ))
  )
    return;
  return mouths(columns, radius);
}

function mouths(columns: readonly IColumn[], radius: number): IMeasuredMouth[] {
  return columns.map(({ at: [x, y, z], rise }) => ({
    origin: [x, y + rise, z],
    direction: [0, 1, 0],
    radius,
  }));
}

function banks(input: IStripResult, studio?: readonly IRemoval[]) {
  const roots = input.removals.filter(
    (r) => flanks.includes(r.location) && !r.openings && !r.rear,
  );
  if (roots.length !== 2) return;
  const pitch = roots[0].width;
  if (roots.some((r) => Math.abs(r.width - pitch) > pitch * 0.01)) return;
  const mesh = stripMesh(input.surfaces, G.Upper);
  const possible = mesh.shells.filter(
    (s) =>
      span(s, 1) > pitch * 3.5 &&
      Math.abs(span(s, 2) - pitch) < pitch * 0.08 &&
      s.lo[2] > roots[0].center[2] - pitch * 2.2 &&
      s.hi[2] < roots[0].center[2] + pitch * 4 &&
      s.hi[1] > 0 &&
      Math.max(Math.abs(s.lo[0]), Math.abs(s.hi[0])) < pitch * 9,
  );
  const groups = new Map<
    string,
    {
      location: L;
      openings: number;
      shells: Shell[];
      columns: NonNullable<ReturnType<typeof observe>>;
    }
  >();
  for (const shell of possible) {
    const n = Math.round(span(shell, 0) / pitch);
    if (
      ![1, 2, 5].includes(n) ||
      Math.abs(span(shell, 0) - n * pitch) > pitch * 0.1
    )
      continue;
    if (n === 1 && shell.lo[2] < roots[0].center[2] + pitch) continue;
    const row = observe(mesh, shell, n, !studio);
    if (!row) continue;
    const location =
      n === 1 ? L.CENTER_TORSO : shell.lo[0] < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO;
    const key = location + n;
    const group = groups.get(key) ?? {
      location,
      openings: n === 1 ? 2 : n,
      shells: [],
      columns: [],
    };
    group.shells.push(shell);
    group.columns.push(...row);
    groups.set(key, group);
  }
  if (groups.size !== 5) return;
  const edits = new StripEdits(mesh),
    removals: IRemoval[] = [],
    warnings = input.warnings.slice();
  const apertures = new Map<IRemoval, IMeasuredMouth[]>();
  for (const location of [...flanks, L.CENTER_TORSO]) {
    for (const n of location === L.CENTER_TORSO ? [1] : [5, 2]) {
      const group = groups.get(location + n);
      if (!group) return;
      const { openings, shells, columns } = group;
      if (columns.length !== openings) return;
      columns.sort(
        (a, b) => Math.abs(a.at[0]) - Math.abs(b.at[0]) || a.at[0] - b.at[0],
      );
      if (n === 1) {
        if (
          columns[0].at[0] * columns[1].at[0] >= 0 ||
          Math.abs(columns[0].at[1] - columns[1].at[1]) > pitch * 0.02
        )
          return;
      } else if (
        columns.some(
          (c, i) => i > 0 && columns[i - 1].at[1] - c.at[1] < pitch * 0.55,
        )
      )
        return;
      const anchor =
        n === 5
          ? columns[2]
          : n === 1
            ? columns.find((c) => c.at[0] < 0)!
            : columns[0];
      const steppedRadius =
        studio?.find((r) => r.location === location && r.openings === openings)
          ?.steppedRadius ?? anchor.radius;
      if (
        !steppedRadius ||
        columns.some(
          (c) =>
            Math.abs((c.radius ?? steppedRadius) - steppedRadius) >
            pitch * 0.002,
        )
      )
        return;
      const triangles = shells.flatMap((s) => s.triangles);
      if (!edits.remove(triangles)) return;
      const missing = removalShortfall(
        { location, rear: false, openings },
        0,
        1,
      );
      const index = warnings.indexOf(missing);
      if (index === -1) return;
      warnings.splice(index, 1);
      removals.push({
        location,
        rear: false,
        kind: 'shell',
        center: anchor.at,
        width: pitch * n,
        height: pitch,
        openings,
        steppedRadius,
        stockPiece: {
          style: styleFor(openings),
          shells: shells.map(shellWitness),
        },
        removedTriangles: triangles.length,
        capTriangles: 0,
      });
      apertures.set(
        removals[removals.length - 1],
        mouths(columns, steppedRadius),
      );
    }
  }
  const stripped = edits.apply(input.surfaces);
  const restored = studio && restoreBankClearance(stripped, apertures);
  return {
    surfaces: restored?.surfaces ?? stripped,
    removals: [...input.removals, ...(restored?.removals ?? removals)],
    warnings,
  };
}

export function pairedTripodBanks(
  high: IStripResult,
  low: IStripResult,
  status: Status,
): { high: IStripResult; low: IStripResult } | undefined {
  for (const location of [...flanks, L.CENTER_TORSO]) {
    const row = status.weapons.filter(
      (w) => w.location === location && !w.isRearMounted,
    );
    for (const n of location === L.CENTER_TORSO ? [2] : [5, 2]) {
      if (row.filter((w) => w.style === styleFor(n)).length !== 1) return;
    }
  }
  const a = banks(high),
    b = a && banks(low, a.removals);
  if (!a || !b) return;
  if (
    a.removals
      .slice(-5)
      .some(
        (s, i) =>
          distance(s.center, b.removals.slice(-5)[i].center) > s.height * 0.1,
      )
  )
    return;
  return { high: a, low: b };
}
