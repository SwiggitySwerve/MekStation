/** Loader for our closed, static GLB profile. No scene scripts, textures,
 * skinning, arbitrary transforms or external buffers are interpreted.
 */
import { z } from 'zod';

import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { V3 } from '../tabletop/mechMeshGround';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../tabletop/mechKitParts';
import { GLB, type IMiniatureIdentity, type IMiniatureSurface } from './format';

const index = z.int().nonnegative();
const primitive = z.strictObject({
  attributes: z.strictObject({ POSITION: index, NORMAL: index }),
  indices: index,
  material: index,
  mode: z.literal(GLB.triangles),
});
const documentSchema = z.strictObject({
  asset: z.strictObject({
    version: z.literal('2.0'),
    generator: z.literal('MekStation'),
    copyright: z.string(),
    extras: z.strictObject({
      id: z.string(),
      sourceHash: z.string(),
      level: z.enum(['board', 'studio']),
      points: z.unknown().optional(),
    }),
  }),
  scene: z.literal(0),
  scenes: z.tuple([
    z.strictObject({
      nodes: z.union([
        z.tuple([z.literal(0)]),
        z.tuple([z.literal(0), z.literal(1)]),
      ]),
    }),
  ]),
  nodes: z
    .array(z.strictObject({ name: z.enum(G), mesh: index }))
    .min(1)
    .max(2),
  meshes: z
    .array(
      z.strictObject({
        name: z.enum(G),
        primitives: z.array(primitive).nonempty(),
      }),
    )
    .min(1)
    .max(2),
  materials: z.array(
    z.strictObject({
      name: z.enum(M),
      pbrMetallicRoughness: z.unknown(),
      emissiveFactor: z.unknown().optional(),
    }),
  ),
  buffers: z.tuple([z.strictObject({ byteLength: index })]),
  bufferViews: z.array(
    z.strictObject({
      buffer: z.literal(0),
      byteOffset: index,
      byteLength: index,
      target: index,
    }),
  ),
  accessors: z.array(
    z.strictObject({
      bufferView: index,
      componentType: index,
      type: z.enum(['VEC3', 'SCALAR']),
      count: z.int().positive(),
      min: z.array(z.number()).length(3).optional(),
      max: z.array(z.number()).length(3).optional(),
    }),
  ),
});

function toAlignedView(bytes: ArrayBuffer | Uint8Array): {
  readonly buffer: ArrayBuffer;
  readonly byteOffset: number;
  readonly byteLength: number;
} {
  if (bytes instanceof ArrayBuffer) {
    return { buffer: bytes, byteOffset: 0, byteLength: bytes.byteLength };
  }
  if (bytes.buffer instanceof ArrayBuffer && bytes.byteOffset % 4 === 0) {
    return {
      buffer: bytes.buffer,
      byteOffset: bytes.byteOffset,
      byteLength: bytes.byteLength,
    };
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return { buffer: copy.buffer, byteOffset: 0, byteLength: copy.byteLength };
}

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function readDocument(
  buffer: ArrayBuffer,
  byteOffset: number,
  byteLength: number,
) {
  const view = new DataView(buffer, byteOffset, byteLength);
  const numberAt = (pos: number) => view.getUint32(pos, true);
  if (
    byteLength < 28 ||
    numberAt(0) !== GLB.magic ||
    numberAt(4) !== GLB.version ||
    numberAt(8) !== byteLength ||
    numberAt(16) !== GLB.json
  ) {
    throw Error('Invalid miniature GLB header');
  }
  const length = numberAt(12);
  const offset = length + 28;
  if (
    length % 4 ||
    offset > byteLength ||
    numberAt(offset - 4) !== GLB.binary ||
    numberAt(offset - 8) !== byteLength - offset
  ) {
    throw Error('Invalid miniature chunk lengths');
  }
  const decoded = utf8Decoder.decode(
    new Uint8Array(buffer, byteOffset + 20, length),
  );
  const doc = documentSchema.parse(JSON.parse(decoded));
  if (doc.buffers[0].byteLength !== byteLength - offset)
    throw Error('Missing miniature buffer');
  return { doc, offset };
}

function fromGltf(data: Float32Array) {
  const values = new Float32Array(data.length);
  for (let k = 0; k < values.length; k += 3) {
    values[k] = data[k];
    values[k + 1] = -data[k + 2];
    values[k + 2] = data[k + 1];
  }
  return values;
}

function buildPart(
  assetId: string,
  id: string,
  group: G,
  material: M,
  sourcePositions: Float32Array,
  sourceNormals: Float32Array,
  source: Uint16Array | Uint32Array,
  inPlace = false,
): IAuthoredPart {
  if (sourcePositions.length !== sourceNormals.length || source.length % 3)
    throw Error('Incomplete miniature triangles');
  // Looked up once: Jest's test environments make each global read dear.
  const { abs, max } = Math,
    { isFinite } = Number;
  let lo0 = Infinity,
    lo1 = Infinity,
    lo2 = Infinity,
    hi0 = -Infinity,
    hi1 = -Infinity,
    hi2 = -Infinity;
  for (let i = 0; i < sourcePositions.length; i += 3) {
    const x = sourcePositions[i],
      y = sourcePositions[i + 1],
      z = sourcePositions[i + 2];
    if (
      !isFinite(x) ||
      !isFinite(y) ||
      !isFinite(z) ||
      abs(x) > 100 ||
      abs(y) > 100 ||
      abs(z) > 100
    )
      throw Error('Vertex outside the miniature coordinate system');
    if (x < lo0) lo0 = x;
    if (x > hi0) hi0 = x;
    if (y < lo1) lo1 = y;
    if (y > hi1) hi1 = y;
    if (z < lo2) lo2 = z;
    if (z > hi2) hi2 = z;
    const nx = sourceNormals[i],
      ny = sourceNormals[i + 1],
      nz = sourceNormals[i + 2];
    if (!(abs(nx * nx + ny * ny + nz * nz - 1) < 0.001))
      throw Error('Invalid miniature normal');
  }
  const c0 = (hi0 + lo0) / 2,
    c1 = (hi1 + lo1) / 2,
    c2 = (hi2 + lo2) / 2;
  const s0 = max(1e-5, hi0 - lo0),
    s1 = max(1e-5, hi1 - lo1),
    s2 = max(1e-5, hi2 - lo2);
  const inv0 = 1 / s0,
    inv1 = 1 / s1,
    inv2 = 1 / s2;
  const center: V3 = [c0, c1, c2];
  const size: V3 = [s0, s1, s2];
  const positions = inPlace
    ? sourcePositions
    : new Float32Array(sourcePositions.length);
  for (let k = 0; k < positions.length; k += 3) {
    positions[k] = (sourcePositions[k] - c0) * inv0;
    positions[k + 1] = (sourcePositions[k + 1] - c1) * inv1;
    positions[k + 2] = (sourcePositions[k + 2] - c2) * inv2;
  }
  const normals = inPlace ? sourceNormals : new Float32Array(sourceNormals);
  let indices: Uint32Array;
  // Ground placement reflects Y, so reverse once here for both paint and Orbit.
  if (inPlace && source instanceof Uint32Array) {
    indices = source;
    for (let i = 0; i < indices.length; i += 3) {
      const b = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = b;
    }
  } else {
    indices = new Uint32Array(source.length);
    const vertexCount = positions.length / 3;
    for (let i = 0; i < source.length; i += 3) {
      const a = source[i],
        b = source[i + 1],
        c = source[i + 2];
      if (a >= vertexCount || b >= vertexCount || c >= vertexCount)
        throw Error('Miniature index out of bounds');
      indices[i] = a;
      indices[i + 1] = c;
      indices[i + 2] = b;
    }
  }
  return {
    assetId,
    id,
    group,
    material,
    center,
    size,
    bevel: 0,
    skin: { positions, normals, indices },
  };
}

/** Raw surfaces in the builder's pre-encode model frame: file order, Uint32
 * indices, no normalisation, no winding reversal. Identity checked as today. */
export function decodeSurfaces(
  bytes: ArrayBuffer | Uint8Array,
  expected: IMiniatureIdentity,
): IMiniatureSurface[] {
  return decodeBody(bytes, expected).surfaces;
}

/** The surfaces of a bare body, and the connection points its file carries,
 * as they were written. The reader of the points checks them. */
export function decodeBody(
  bytes: ArrayBuffer | Uint8Array,
  expected: IMiniatureIdentity,
): { readonly surfaces: IMiniatureSurface[]; readonly points?: unknown } {
  const { buffer, byteOffset, byteLength } = toAlignedView(bytes);
  const { doc, offset } = readDocument(buffer, byteOffset, byteLength);
  const meta = doc.asset.extras;
  if (
    meta.id !== expected.id ||
    meta.sourceHash !== expected.sourceHash ||
    meta.level !== expected.level
  )
    throw Error('Mismatched miniature identity');
  function range(idx: number, vertex: boolean) {
    const a = doc.accessors[idx];
    const v = a && doc.bufferViews[a.bufferView];
    const compact = !vertex && a?.componentType === GLB.ushort;
    const stride = compact ? 2 : 4;
    if (
      !a ||
      !v ||
      a.componentType !==
        (vertex ? GLB.floats : compact ? GLB.ushort : GLB.uint) ||
      a.type !== (vertex ? 'VEC3' : 'SCALAR') ||
      v.target !== (vertex ? GLB.vertex : GLB.element) ||
      v.byteOffset % 4 ||
      v.byteLength !== a.count * (vertex ? 12 : stride) ||
      offset + v.byteOffset + v.byteLength > byteLength
    )
      throw Error('Invalid miniature buffer range');
    return [
      buffer,
      byteOffset + offset + v.byteOffset,
      v.byteLength / stride,
    ] as const;
  }
  const values = (idx: number) =>
    fromGltf(new Float32Array(...range(idx, true)));
  const elements = (idx: number): Uint32Array => {
    if (doc.accessors[idx]?.componentType === GLB.ushort) {
      const compact = new Uint16Array(...range(idx, false));
      return new Uint32Array(compact);
    }
    return new Uint32Array(new Uint32Array(...range(idx, false)));
  };
  const surfaces: IMiniatureSurface[] = [];
  const seen = new Set<string>();
  if (
    doc.nodes.length !== doc.scenes[0].nodes.length ||
    doc.nodes.length !== doc.meshes.length
  )
    throw Error('Invalid miniature scene');
  for (const [slot, node] of doc.nodes.entries()) {
    const mesh = doc.meshes[slot];
    const group = slot === 0 ? G.Lower : G.Upper;
    if (node.mesh !== slot || node.name !== group || mesh.name !== group)
      throw Error('Invalid miniature articulation');
    for (const p of mesh.primitives) {
      const material = doc.materials[p.material]?.name;
      const key = node.name + '/' + material;
      if (!material || seen.has(key))
        throw Error('Missing or duplicate surface paint');
      seen.add(key);
      const positions = values(p.attributes.POSITION);
      const normals = values(p.attributes.NORMAL);
      const indices = elements(p.indices);
      if (positions.length !== normals.length || indices.length % 3)
        throw Error('Incomplete miniature triangles');
      const vertexCount = positions.length / 3;
      for (let i = 0; i < indices.length; i++) {
        if (indices[i] >= vertexCount)
          throw Error('Miniature index out of bounds');
      }
      surfaces.push({
        group: node.name,
        material,
        positions,
        normals,
        indices,
      });
    }
  }
  return { surfaces, points: meta.points };
}

/** Copies before normalising; never mutates its input. */
export function partsFromSurfaces(
  id: string,
  surfaces: readonly IMiniatureSurface[],
): IAuthoredPart[] {
  return surfaces.map((s) =>
    buildPart(
      id,
      'model/' + id + '/' + s.group + '/' + s.material,
      s.group,
      s.material,
      s.positions,
      s.normals,
      s.indices,
    ),
  );
}

export function decodeMiniature(
  bytes: ArrayBuffer | Uint8Array,
  expected: IMiniatureIdentity,
): readonly IAuthoredPart[] {
  // Freshly allocated surfaces owned exclusively by this call: normalize in place.
  return decodeSurfaces(bytes, expected).map((s) =>
    buildPart(
      expected.id,
      'model/' + expected.id + '/' + s.group + '/' + s.material,
      s.group,
      s.material,
      s.positions,
      s.normals,
      s.indices,
      true,
    ),
  );
}
