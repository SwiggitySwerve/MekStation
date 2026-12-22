/**
 * A wide turret cannon and its insert can each cross the conversion waist.
 * Match both rims before measuring the intact shaft. Commit neither half
 * if the sleeve, insert or their common backing cannot be identified.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import { barrelAxis, barrelFaces, firstHit, section } from './barrelAxis';
import { matchesWaistRims, moveShells } from './moveShells';
import { barrelShape, supported } from './stripCandidates';
import { StripEdits, stripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Body = readonly IMiniatureSurface[];

function sleeve(
  mesh: IStripMesh,
  side: L,
  height: number,
  waist: number,
): ICandidate | undefined {
  const contacts = new ShellContacts(mesh);
  const found: ICandidate[] = [];
  for (const s of mesh.shells) {
    if (
      s.lo[2] !== waist ||
      s.lo[1] <= 0 ||
      span(s, 1) < 2 * Math.max(span(s, 0), span(s, 2)) ||
      (side === L.LEFT_TORSO ? s.hi[0] >= 0 : s.lo[0] <= 0)
    )
      continue;
    const neighbors = contacts.neighbors(s.id);
    if (neighbors.length !== 2) continue;
    for (const insert of neighbors) {
      const core = mesh.shells[insert];
      if (
        core.lo[2] !== waist ||
        span(core, 1) < span(s, 1) * 0.5 ||
        !core.lo.every((v, i) => v >= s.lo[i] && core.hi[i] < s.hi[i])
      )
        continue;
      const gun = supported(
        mesh,
        { kind: 'shell', shell: s.id, lo: s.lo, hi: s.hi, insert },
        1,
        height,
      );
      if (!gun || gun.support === undefined || !neighbors.includes(gun.support))
        continue;
      const backing = mesh.shells[gun.support];
      const inside = contacts.neighbors(insert);
      if (
        inside.length !== 2 ||
        !inside.includes(backing.id) ||
        span(backing, 0) <= gun.width ||
        span(backing, 2) <= gun.height
      )
        continue;
      found.push(gun);
    }
  }
  if (found.length === 1) return found[0];
}

/** The first support ray hits the insert. Measure the exposed sleeve on
 * that insert, then follow the same bore to the actual retained armor. */
function completeAxis(mesh: IStripMesh, gun: ICandidate, height: number) {
  const { shell, insert, support } = gun;
  if (support === undefined || insert === undefined) return;
  const { lo, hi } = mesh.shells[shell];
  const full = { kind: 'shell' as const, shell, lo, hi };
  const faces = barrelFaces(mesh, full, 1);
  const ring = section(
    faces,
    new Vector3(0, 1, 0),
    gun.center[1] + 0.45 * gun.reach,
    new Vector3(1, 0, 0),
    new Vector3(0, 0, 1),
  );
  if (!ring) return;
  const { x, z, width: w, height: h } = ring;
  const shaft = supported(
    mesh,
    {
      ...full,
      ring: {
        lo: [x - w / 2, lo[1], z - h / 2],
        hi: [x + w / 2, hi[1], z + h / 2],
      },
    },
    1,
    height,
  );
  if (!shaft || shaft.support !== insert || !barrelShape(shaft, height)) return;
  const outer = barrelAxis(mesh, shaft, 1);
  if (!outer) return;
  const ray = new Ray(
    new Vector3(...outer.frame.origin),
    new Vector3(...outer.frame.forward).negate(),
  );
  const reach = firstHit(
    ray,
    barrelFaces(mesh, { kind: 'shell', shell: support }, 1),
  );
  if (!Number.isFinite(reach) || reach <= outer.reach) return;
  const center = ray.at(reach, new Vector3()).toArray();
  const size = Math.min(outer.width, outer.height);
  if (
    Math.abs(center[1] - gun.center[1]) > size * 0.3 ||
    [0, 2].some((i) => center[i] <= lo[i] || center[i] >= hi[i])
  )
    return;
  return { axis: { ...outer, reach }, center };
}

export function stripQuadCannon(
  body: Body,
  upper: IStripMesh,
  edits: StripEdits,
  location: L,
  height: number,
): { surfaces: Body; removal: IRemoval } | undefined {
  if (
    upper.group !== G.Upper ||
    (location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO)
  )
    return;
  const waist = groupBounds(body, G.Lower).hi[2];
  const gun = sleeve(upper, location, height, waist);
  if (!gun || gun.insert === undefined) return;
  const triangles = [
    ...upper.shells[gun.shell].triangles,
    ...upper.shells[gun.insert].triangles,
  ];
  const pair = new StripEdits(upper);
  if (!pair.remove(triangles)) return;
  const tops = stripMesh(pair.removed(body), G.Upper);
  const low = stripMesh(body, G.Lower);
  const bases = low.shells.filter(
    (s) =>
      s.hi[2] === waist &&
      s.lo[1] > 0 &&
      matchesWaistRims(low, new Set([s.id]), tops, waist, 1),
  );
  if (bases.length !== 2) return;
  const contacts = new ShellContacts(low);
  const ids = bases.map((s) => s.id);
  const backing = contacts.neighbors(ids[0]).filter((i) => i !== ids[1]);
  if (
    backing.length !== 1 ||
    ids.some((id) => {
      const hits = contacts.neighbors(id);
      return hits.length !== 2 || !hits.includes(backing[0]);
    })
  )
    return;
  // Rejoin only for measurement. The original lower and upper edits are
  // independently support-checked. No cut surfaces are regenerated.
  const joined = moveShells(body, G.Lower, ids, 'arm-rim');
  if (!joined) return;
  const measured = completeAxis(
    stripMesh(joined.surfaces, G.Upper),
    gun,
    height,
  );
  if (!measured || !edits.remove(triangles)) return;
  const { axis, center } = measured;
  return {
    surfaces: joined.surfaces.slice(0, -joined.moved.length),
    removal: {
      kind: 'shell',
      location,
      rear: false,
      axis,
      center,
      width: axis.width,
      height: axis.height,
      reach: axis.frame.origin[1] - center[1],
      waistTriangles: joined.triangles,
      removedTriangles: triangles.length + joined.triangles,
      capTriangles: 0,
    },
  };
}
