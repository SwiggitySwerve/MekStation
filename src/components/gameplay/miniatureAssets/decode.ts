/** Loader for our closed, static GLB profile. No scene scripts, textures,
 * skinning, arbitrary transforms or external buffers are interpreted.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { z } from 'zod';

import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { V3 } from '../tabletop/mechMeshGround';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../tabletop/mechKitParts';
import { GLB, type IMiniatureIdentity } from './format';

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

function readDocument(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const numberAt = (pos: number) => view.getUint32(pos, true);
  if (
    bytes.byteLength < 28 ||
    numberAt(0) !== GLB.magic ||
    numberAt(4) !== GLB.version ||
    numberAt(8) !== bytes.byteLength ||
    numberAt(16) !== GLB.json
  ) {
    throw Error('Invalid miniature GLB header');
  }
  const length = numberAt(12);
  const offset = length + 28;
  if (
    length % 4 ||
    offset > bytes.byteLength ||
    numberAt(offset - 4) !== GLB.binary ||
    numberAt(offset - 8) !== bytes.byteLength - offset
  ) {
    throw Error('Invalid miniature chunk lengths');
  }
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(
    new Uint8Array(bytes, 20, length),
  );
  const doc = documentSchema.parse(JSON.parse(decoded));
  if (doc.buffers[0].byteLength !== bytes.byteLength - offset)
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
  positions: Float32Array,
  normals: Float32Array,
  source: Uint16Array | Uint32Array,
): IAuthoredPart {
  if (positions.length !== normals.length || source.length % 3)
    throw Error('Incomplete miniature triangles');
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const v = positions[i + j];
      if (!Number.isFinite(v) || Math.abs(v) > 100)
        throw Error('Vertex outside the miniature coordinate system');
      lo[j] = Math.min(lo[j], v);
      hi[j] = Math.max(hi[j], v);
    }
    if (
      !(
        Math.abs(
          normals[i] ** 2 + normals[i + 1] ** 2 + normals[i + 2] ** 2 - 1,
        ) < 0.001
      )
    )
      throw Error('Invalid miniature normal');
  }
  const center: V3 = [0, 0, 0],
    size: V3 = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    center[j] = (hi[j] + lo[j]) / 2;
    size[j] = Math.max(1e-5, hi[j] - lo[j]);
  }
  for (let k = 0; k < positions.length; k++)
    positions[k] = (positions[k] - center[k % 3]) / size[k % 3];
  const indices = new Uint32Array(source.length);
  // Ground placement reflects Y, so reverse once here for both paint and Orbit.
  for (let i = 0; i < source.length; i += 3) {
    if (
      Math.max(source[i], source[i + 1], source[i + 2]) >=
      positions.length / 3
    )
      throw Error('Miniature index out of bounds');
    indices[i] = source[i];
    indices[i + 1] = source[i + 2];
    indices[i + 2] = source[i + 1];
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

export function decodeMiniature(
  bytes: ArrayBuffer,
  expected: IMiniatureIdentity,
): readonly IAuthoredPart[] {
  const { doc, offset } = readDocument(bytes);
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
      offset + v.byteOffset + v.byteLength > bytes.byteLength
    )
      throw Error('Invalid miniature buffer range');
    return [bytes, offset + v.byteOffset, v.byteLength / stride] as const;
  }
  const values = (idx: number) =>
    fromGltf(new Float32Array(...range(idx, true)));
  const elements = (idx: number) =>
    doc.accessors[idx]?.componentType === GLB.ushort
      ? new Uint16Array(...range(idx, false))
      : new Uint32Array(...range(idx, false));
  const parts: IAuthoredPart[] = [];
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
      const id = 'model/' + meta.id + '/' + node.name + '/' + material;
      if (!material || seen.has(id))
        throw Error('Missing or duplicate surface paint');
      seen.add(id);
      parts.push(
        buildPart(
          meta.id,
          id,
          node.name,
          material,
          values(p.attributes.POSITION),
          values(p.attributes.NORMAL),
          elements(p.indices),
        ),
      );
    }
  }
  return parts;
}
