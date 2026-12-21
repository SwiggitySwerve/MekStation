/**
 * Recover the outside of an open shoulder casting without filling its holes.
 * Only the preview of an already measured mirrored pair can use this path.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IFragmentRepair } from './repairFragments';

import { stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];
type Body = readonly IMiniatureSurface[];
type Evidence = Extract<
  IFragmentRepair['repairs'][number],
  { kind: 'yoke-winding' }
>;

/** Only ordinary two-face edges establish orientation. Across an open
 * border or a junction there is no unique adjacent face to follow. */
function patch(mesh: IStripMesh, yoke: Shell) {
  const { indices, positions } = mesh;
  const n = positions.length / 3;
  const edges = new Map<number, { face: number; start: number }[]>();
  const links = new Map<number, { other: number; flip: boolean }[]>();
  for (const face of yoke.triangles) {
    if (mesh.protectedFaces.has(face)) return;
    links.set(face, []);
    for (let j = 0; j < 3; j++) {
      const start = indices[3 * face + j],
        end = indices[3 * face + ((j + 1) % 3)];
      if (start === end) return;
      const key = Math.min(start, end) * n + Math.max(start, end);
      const group = edges.get(key) ?? [];
      group.push({ face, start });
      edges.set(key, group);
    }
  }
  let openEdges = 0,
    nonManifoldEdges = 0;
  const conflicts: number[] = [];
  for (const group of edges.values()) {
    if (group.length === 1) openEdges++;
    else if (group.length > 2) nonManifoldEdges++;
    else {
      const [a, b] = group,
        flip = a.start === b.start;
      if (flip) conflicts.push(a.face);
      links.get(a.face)!.push({ other: b.face, flip });
      links.get(b.face)!.push({ other: a.face, flip });
    }
  }
  if (!openEdges || !conflicts.length) return;
  const sides = new Map([[conflicts[0], false]]);
  for (const [face, side] of sides) {
    for (const { other, flip } of links.get(face)!) {
      const next = side !== flip;
      if (sides.has(other) && sides.get(other) !== next) return;
      sides.set(other, next);
    }
  }
  if (conflicts.some((t) => !sides.has(t))) return;
  return { sides, openEdges, nonManifoldEdges };
}

/** The connected patch must span the casting. An open surface has no
 * intrinsic signed volume, so require one orientation to point outward
 * from every corner of its bounds and to retain the majority of its area. */
function outward(
  mesh: IStripMesh,
  yoke: Shell,
  sides: ReadonlyMap<number, boolean>,
) {
  const p = (i: number) =>
    new Vector3().fromArray(mesh.positions, 3 * mesh.indices[i]);
  const box = new Box3(),
    sum = new Vector3();
  let extent = 0,
    area = 0;
  for (const [t, flip] of sides) {
    const a = p(3 * t),
      b = p(3 * t + 1),
      c = p(3 * t + 2);
    box.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    const cross = b.sub(a).cross(c.sub(a));
    if (flip) cross.negate();
    sum.add(cross);
    extent += cross.dot(a);
    area += (flip ? -1 : 1) * cross.length();
  }
  const { min, max } = box;
  if (
    !min.equals(new Vector3(...yoke.lo)) ||
    !max.equals(new Vector3(...yoke.hi)) ||
    !area
  )
    return;
  for (const x of [min.x, max.x])
    for (const y of [min.y, max.y])
      for (const z of [min.z, max.z]) {
        if (!((extent - sum.dot(new Vector3(x, y, z))) * area > 0)) return;
      }
  const reverseSide = area > 0;
  return new Set(
    [...sides].filter(([, flip]) => flip === reverseSide).map(([t]) => t),
  );
}

/** A vertex on both sides needs a separate normal. Retain every index
 * of an unchanged face and append only coincident copies for the seam. */
function reversePatch(body: Body, faces: ReadonlySet<number>) {
  const surfaces: IMiniatureSurface[] = [];
  const splits: { surface: number; vertices: number[] }[] = [];
  let offset = 0;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    normal = new Vector3(),
    tmp = new Vector3();
  for (const [surface, s] of body.entries()) {
    if (s.group !== G.Upper) {
      surfaces.push(s);
      continue;
    }
    const start = offset;
    const changed = new Set<number>(),
      fixed = new Set<number>();
    for (let i = 0; i < s.indices.length; i += 3) {
      const u = s.indices[i],
        v = s.indices[i + 1],
        w = s.indices[i + 2];
      if (!faces.has(offset++)) {
        fixed.add(u).add(v).add(w);
        continue;
      }
      a.fromArray(s.positions, 3 * u);
      b.fromArray(s.positions, 3 * v).sub(a);
      c.fromArray(s.positions, 3 * w).sub(a);
      normal
        .fromArray(s.normals, 3 * u)
        .add(tmp.fromArray(s.normals, 3 * v))
        .add(tmp.fromArray(s.normals, 3 * w));
      if (!(b.cross(c).dot(normal) > 0)) return;
      changed.add(u).add(v).add(w);
    }
    if (!changed.size) {
      surfaces.push(s);
      continue;
    }
    const vertices = [...changed].filter((v) => fixed.has(v));
    if (vertices.length) splits.push({ surface, vertices });
    const copies = new Map(
      vertices.map((v, i) => [v, s.positions.length / 3 + i]),
    );
    const positions = new Float32Array(
      s.positions.length + vertices.length * 3,
    );
    const normals = new Float32Array(positions.length);
    positions.set(s.positions);
    normals.set(s.normals);
    for (const v of changed) {
      const to = copies.get(v) ?? v;
      for (let j = 0; j < 3; j++) {
        positions[3 * to + j] = s.positions[3 * v + j];
        normals[3 * to + j] = -s.normals[3 * v + j];
      }
    }
    const indices = s.indices.slice();
    for (let i = 0; i < indices.length; i += 3) {
      if (!faces.has(start + i / 3)) continue;
      for (let k = i; k < i + 3; k++)
        indices[k] = copies.get(indices[k]) ?? indices[k];
      [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
    }
    surfaces.push({ ...s, positions, normals, indices });
  }
  return { surfaces, splits };
}

export function correctYokeWinding(
  body: Body,
  original: Shell,
): { surfaces: Body; repair: Evidence } | undefined {
  const mesh = stripMesh(body, G.Upper);
  const yoke = witnessedShell(mesh, shellWitness(original));
  if (!yoke || yoke.lo[0] >= 0 || yoke.hi[0] <= 0) return;
  const region = patch(mesh, yoke);
  if (!region) return;
  const changes = outward(mesh, yoke, region.sides);
  const fixed = changes && reversePatch(body, changes);
  if (!changes || !fixed) return;
  const { surfaces, splits } = fixed;
  return {
    surfaces,
    repair: {
      kind: 'yoke-winding',
      section: S.CENTER_TORSO,
      shells: [yoke.id],
      triangles: changes.size,
      faces: [...changes].sort((a, b) => a - b),
      splits,
      openEdges: region.openEdges,
      nonManifoldEdges: region.nonManifoldEdges,
      beforeHash: surfaceDigest(body),
      afterHash: surfaceDigest(surfaces),
    },
  };
}
