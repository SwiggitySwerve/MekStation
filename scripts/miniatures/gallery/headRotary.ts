/**
 * A roof-mounted defensive gun sits on a small pivot behind the cockpit.
 * Follow its printed shield, two barrel shells and mounting plate as a unit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { barrelFaces, firstHit, type Face } from './barrelAxis';
import { pairedBarrel } from './barrels';
import { removalShortfall } from './stripCandidates';
import {
  galleryEyes,
  StripEdits,
  stripMesh,
  type IStripMesh,
} from './stripMesh';
import { shellWitness, span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];

export function roofCluster(mesh: IStripMesh, eye: ISectionCutBounds): Shell[] {
  const width = eye.hi[0] - eye.lo[0];
  return mesh.shells.filter(
    (s) =>
      s.lo[0] > eye.lo[0] &&
      s.hi[0] < eye.hi[0] &&
      s.lo[1] > Math.max(0, eye.lo[1] - width * 1.5) &&
      s.hi[1] < eye.lo[1] &&
      s.lo[2] > eye.hi[2] &&
      s.hi[2] < eye.hi[2] + width * 1.5,
  );
}

/** The two lower tubes share a wall. Both barrel shells touch only the
 * rail and the same plate, which remains on the pivot when empty. */
function rotor(mesh: IStripMesh, eye: ISectionCutBounds) {
  const cluster = roofCluster(mesh, eye);
  if (cluster.length !== 7) return;
  const links = new ShellContacts(mesh);
  const [rail, ...tubes] = cluster
    .toSorted((a, b) => b.hi[1] - a.hi[1])
    .slice(0, 3)
    .sort((a, b) => a.hi[1] - b.hi[1]);
  const other = links
    .neighbors(rail.id)
    .filter((i) => !tubes.some((t) => t.id === i));
  if (other.length !== 1) return;
  const plate = mesh.shells[other[0]];
  if (
    !cluster.includes(plate) ||
    plate.hi[1] >= rail.hi[1] ||
    tubes.some((t) => {
      const touching = links.neighbors(t.id);
      return (
        touching.length !== 2 ||
        !touching.includes(plate.id) ||
        !touching.includes(rail.id) ||
        span(t, 1) < span(t, 2) * 3
      );
    })
  )
    return;
  const back = links
    .neighbors(plate.id)
    .filter((i) => i !== rail.id && !tubes.some((t) => t.id === i));
  if (!back.length || back.some((i) => !cluster.includes(mesh.shells[i])))
    return;
  return { rail, tubes, plate };
}

function along(faces: readonly Face[], length: number) {
  const line = new Vector3();
  for (const face of faces)
    for (let i = 0; i < 3; i++) {
      const d = face[i].clone().sub(face[(i + 1) % 3]);
      if (Math.abs(d.y) < length * 0.4) continue;
      if (d.y < 0) d.negate();
      line.add(d.normalize());
    }
  return line.normalize();
}

function extent(points: readonly Vector3[], axis: Vector3) {
  let lo = Infinity,
    hi = -Infinity;
  for (const p of points) {
    const d = p.dot(axis);
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  return { lo, hi, size: hi - lo, center: (hi + lo) / 2 };
}

/** Long edges locate the mouth. Use the broadest flat triangle at the
 * tips for the actual direction and require both shells to end there. */
function tipPlane(bores: readonly Face[][], depth: number) {
  const directions = bores.map((f) => along(f, depth));
  const line = directions[0].clone().add(directions[1]).normalize();
  if (line.y < 0.8 || directions.some((d) => d.distanceTo(line) > 0.04)) return;
  const front = extent(bores.flat(2), line).hi;
  let area = 0,
    normal: Vector3 | undefined;
  for (const f of bores.flat()) {
    if (f.some((p) => front - p.dot(line) > depth * 0.012)) continue;
    const n = f[1].clone().sub(f[0]).cross(f[2].clone().sub(f[0]));
    const weight = n.length();
    if (weight <= area) continue;
    n.normalize();
    if (n.y < 0) n.negate();
    if (n.distanceTo(line) > 0.03) continue;
    area = weight;
    normal = n;
  }
  if (!normal) return;
  const [a, b] = bores.map((f) => extent(f.flat(), normal!));
  if (
    Math.abs(a.hi - b.hi) > depth * 0.001 ||
    Math.abs(a.lo - b.lo) > depth * 0.001
  )
    return;
  return normal;
}

function measure(source: IStripResult) {
  const { surfaces } = source;
  const { eye, headGroup } = galleryEyes(surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const mesh = stripMesh(surfaces, G.Upper);
  const group = rotor(mesh, eye);
  if (!group) return;
  const { rail, tubes, plate } = group;
  const faces = (s: Shell) =>
    barrelFaces(mesh, { kind: 'shell', shell: s.id }, 1);
  const bores = tubes.map(faces);
  const forward = tipPlane(bores, span(rail, 1));
  if (!forward) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const shield = faces(rail).flat();
  const all = bores.flat(2);
  const x = extent(shield, right),
    z = extent(shield, up);
  const y = extent(all, forward);
  const width = x.size,
    height = z.size;
  const brace = extent(shield, forward);
  const rows = bores
    .map((f) => ({ x: extent(f.flat(), right), z: extent(f.flat(), up) }))
    .sort((a, b) => a.z.center - b.z.center);
  const [pair, single] = rows;
  if (
    Math.abs(x.center - pair.x.center) > width * 0.1 ||
    Math.abs(x.center - single.x.center) > width * 0.1 ||
    pair.x.size < width * 0.8 ||
    pair.x.size > width ||
    single.x.size > width * 0.55 ||
    Math.abs(pair.z.hi - single.z.lo) > height * 0.12 ||
    single.z.hi > z.hi ||
    Math.abs(brace.lo - y.lo) > height * 0.02 ||
    brace.hi >= y.hi ||
    y.hi - brace.hi > height ||
    y.size < height * 3 ||
    height > width * 1.5 ||
    height < width
  )
    return;
  const tip = forward
    .clone()
    .multiplyScalar(y.hi)
    .addScaledVector(right, x.center)
    .addScaledVector(up, z.center);
  const ray = new Ray(tip, forward.clone().negate());
  const reach = firstHit(ray, faces(plate));
  if (reach > y.size || reach < y.size - height / 2) return;
  const center = ray.at(reach, new Vector3()).toArray();
  const parts = [rail, ...tubes];
  const triangles = parts.flatMap((s) => s.triangles);
  const edits = new StripEdits(mesh);
  if (!edits.remove(triangles)) return;
  const root: IRemoval = {
    location: L.HEAD,
    rear: false,
    kind: 'shell',
    center,
    width,
    height,
    reach: tip.y - center[1],
    axis: {
      width,
      height,
      reach,
      frame: {
        origin: tip.toArray(),
        forward: forward.toArray(),
        up: up.toArray(),
        scale: 1,
      },
    },
    removedTriangles: triangles.length,
    capTriangles: 0,
    sleeveWells: 3,
    stockPiece: {
      style: 'machine-gun.ams.s1',
      shells: parts.map(shellWitness),
    },
  };
  return { root, body: edits.apply(surfaces) };
}

export function pairedHeadRotary(
  high: IStripResult,
  low: IStripResult,
  status: ReturnType<typeof rosterStatus>,
): { high: IStripResult; low: IStripResult } | undefined {
  const heads = status.weapons.filter(
    (w) => w.location === L.HEAD || w.location === L.CENTER_TORSO,
  );
  const gun = heads[0];
  if (
    heads.length !== 1 ||
    gun.location !== L.HEAD ||
    gun.isRearMounted !== false ||
    gun.style !== 'machine-gun.ams.s1'
  )
    return;
  const missing = removalShortfall({ location: L.HEAD, rear: false }, 0, 1);
  const ambiguous = 'strip-ambiguous:' + L.HEAD + ':front:2/1';
  const accepts = (w: string) => w === missing || w === ambiguous;
  if (
    [high, low].some(
      (s) =>
        s.removals.some((r) => r.location === L.HEAD) ||
        s.warnings.filter(accepts).length !== 1,
    )
  )
    return;
  const a = measure(high),
    b = a && measure(low);
  if (!a || !b || !pairedBarrel(b.root, a.root)) return;
  const apply = (s: IStripResult, m: typeof a): IStripResult => ({
    surfaces: m.body,
    removals: [...s.removals, m.root],
    warnings: s.warnings.filter((w) => !accepts(w)),
  });
  return { high: apply(high, a), low: apply(low, b) };
}
