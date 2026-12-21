/**
 * The pod and the articulated arm have no common cuff. Use the two
 * symmetric torso tabs to measure translation and uniform scale, then
 * independently compare the shoulder socket on the two artist prints.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  IDENTITY_FRAME,
  applyFrame,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh } from './stripMesh';

import { shellSkin } from './shellSkin';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
const EPS = 1e-4;
export const shellMidpoint = (s: Shell): Vector3 =>
  new Vector3(...s.lo).lerp(new Vector3(...s.hi), 0.5);

export interface IShoulderDatum {
  readonly mesh: IStripMesh;
  readonly core: Shell;
  readonly links: ShellContacts;
  readonly neighbors: readonly Shell[];
  readonly tabs: readonly Shell[];
  readonly width: number;
  readonly origin: Vector3;
}

export function shoulderDatum(mesh: IStripMesh): IShoulderDatum | undefined {
  const links = new ShellContacts(mesh);
  const core = mesh.shells
    .filter((s) => s.lo[0] < 0 && s.hi[0] > 0)
    .sort((a, b) => span(b, 0) - span(a, 0))[0];
  if (!core) return;
  const neighbors = links.neighbors(core.id).map((i) => mesh.shells[i]);
  // These short rectangular tabs are taller than wide. Nearby emblems
  // are much thinner, and the arm caps are on a different casting.
  const tabs = neighbors
    .filter(
      (s) =>
        s.lo[1] > 0 &&
        Math.abs(shellMidpoint(s).x) > span(core, 0) / 3 &&
        span(s, 1) > span(s, 2) &&
        span(s, 2) > span(s, 0) &&
        span(s, 2) < 2 * span(s, 0) &&
        links.neighbors(s.id).length === 1,
    )
    .sort((a, b) => a.lo[0] - b.lo[0]);
  if (tabs.length !== 2) return;
  const [l, r] = tabs.map(shellMidpoint);
  if (l.x >= 0 || r.x <= 0 || new Vector3(-l.x, l.y, l.z).distanceTo(r) > EPS)
    return;
  return {
    mesh,
    core,
    links,
    neighbors,
    tabs,
    width: r.x - l.x,
    origin: l.lerp(r, 0.5),
  };
}

function matches(
  from: IShoulderDatum,
  to: IShoulderDatum,
  frame: IFrame,
  level: MountLevel,
) {
  const { mesh } = from;
  function onSkin(
    source: Shell,
    target: Shell,
    limit: number,
    shoulder = false,
  ) {
    const touches = shellSkin(to.mesh, target),
      seen = new Set<number>();
    const edge = -span(from.core, 0) / 3;
    for (const f of source.triangles)
      for (let j = 0; j < 3; j++) {
        const k = mesh.indices[3 * f + j];
        if (seen.has(k)) continue;
        const p = new Vector3().fromArray(mesh.positions, 3 * k);
        // The far side of the torso can have different gun cutouts.
        if (shoulder && (p.x > edge || p.y > 0)) continue;
        seen.add(k);
        if (!touches(new Vector3(...applyFrame(frame, p.toArray())), limit))
          return false;
      }
    return seen.size >= 3;
  }
  // Every corner of both tabs must land on the matching part. The
  // simplified shoulder joint itself can vary more than the tabs.
  const tolerance =
    span(to.core, 0) * (level === MountLevel.Studio ? 0.004 : 0.02);
  return (
    from.tabs.every((s, i) => onSkin(s, to.tabs[i], EPS)) &&
    onSkin(from.core, to.core, tolerance, true)
  );
}

export function registerShoulders(
  from: IShoulderDatum,
  to: IShoulderDatum,
  level: MountLevel,
): IFrame | undefined {
  const scale = to.width / from.width;
  const origin = to.origin
    .clone()
    .addScaledVector(from.origin, -scale)
    .toArray();
  const frame = { ...IDENTITY_FRAME, origin, scale };
  if (
    matches(from, to, frame, level) &&
    matches(to, from, invertFrame(frame), level)
  )
    return frame;
}
