/** Write an external-tool-friendly GLB with one node per moving group.
 * The model builders and tests call this. No app file imports it, so it stays
 * out of the client bundle.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { GameSide } from '@/types/gameplay';

import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../tabletop/mechKitParts';
import { sculptPalette } from '../tabletop/mechPalette';
import { tabletopChannels } from '../tabletop/tabletopColor';
import { GLB, type IMiniatureIdentity, type IMiniatureSurface } from './format';
import { linearChannel } from './srgbLinear';

function material(name: M) {
  const metal = name === M.Frame || name === M.Weapon;
  const glow = name === M.Eye || name === M.Glint;
  const color = tabletopChannels(
    sculptPalette(GameSide.Player, false)[name],
  ).map(linearChannel);
  return {
    name,
    pbrMetallicRoughness: {
      baseColorFactor: [...color, 1],
      metallicFactor: metal ? 0.4 : 0.08,
      roughnessFactor: metal ? 0.36 : 0.5,
    },
    ...(glow ? { emissiveFactor: color.map((v) => v * 0.65) } : {}),
  };
}

/** Model space is Z up, +Y forward. Standard glTF is Y up. This is a
 * rotation, so the authoring mesh retains its outward triangle order. */
function toGltf(source: Float32Array) {
  const values = new Float32Array(source.length);
  for (let i = 0; i < source.length; i += 3) {
    values[i] = source[i];
    values[i + 1] = source[i + 2];
    values[i + 2] = -source[i + 1];
  }
  return values;
}
export function encodeMiniature(
  surfaces: readonly IMiniatureSurface[],
  info: IMiniatureIdentity & {
    credit: string;
    /** The connection points of a bare gallery body, for this level. */
    points?: IChassisHardpointTable;
  },
): Buffer {
  const { credit, ...identity } = info;
  const bufferViews: {
    buffer: number;
    byteOffset: number;
    byteLength: number;
    target: number;
  }[] = [];
  const accessors: {
    bufferView: number;
    componentType: number;
    count: number;
    type: string;
    min?: number[];
    max?: number[];
  }[] = [];
  const buffers: Buffer[] = [];
  let size = 0;
  function append(
    data: Float32Array | Uint16Array | Uint32Array,
    bounds = false,
  ) {
    const vertex = data instanceof Float32Array;
    const min = [Infinity, Infinity, Infinity],
      max = [-Infinity, -Infinity, -Infinity];
    if (bounds)
      for (let i = 0; i < data.length; i++) {
        min[i % 3] = Math.min(min[i % 3], data[i]);
        max[i % 3] = Math.max(max[i % 3], data[i]);
      }
    const bufferView = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: size,
      byteLength: data.byteLength,
      target: vertex ? GLB.vertex : GLB.element,
    });
    buffers.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    size += data.byteLength;
    // Odd triangle counts leave a 16-bit element buffer two bytes short
    // of glTF's four-byte alignment for the next vertex buffer.
    if (size % 4) {
      buffers.push(Buffer.alloc(2));
      size += 2;
    }
    accessors.push({
      bufferView,
      componentType: vertex
        ? GLB.floats
        : data instanceof Uint16Array
          ? GLB.ushort
          : GLB.uint,
      type: vertex ? 'VEC3' : 'SCALAR',
      count: data.length / (vertex ? 3 : 1),
      ...(bounds ? { min, max } : {}),
    });
    return accessors.length - 1;
  }
  const names = Array.from(new Set(surfaces.map((s) => s.material)));
  const groups = surfaces.some((s) => s.group === G.Upper)
    ? [G.Lower, G.Upper]
    : [G.Lower];
  const meshes = groups.map((group) => ({
    name: group,
    primitives: surfaces
      .filter((s) => s.group === group)
      .map((s) => ({
        attributes: {
          POSITION: append(toGltf(s.positions), true),
          NORMAL: append(toGltf(s.normals)),
        },
        // Keep the fixed primitive-restart value out of index data.
        indices: append(
          s.positions.length / 3 <= 65535
            ? new Uint16Array(s.indices)
            : s.indices,
        ),
        material: names.indexOf(s.material),
        mode: GLB.triangles,
      })),
  }));
  if (meshes.some((m) => !m.primitives.length))
    throw Error('A miniature needs a grounded base');
  const doc = {
    asset: {
      version: '2.0',
      generator: 'MekStation',
      copyright: credit,
      extras: identity,
    },
    scene: 0,
    scenes: [{ nodes: meshes.map((_, i) => i) }],
    nodes: meshes.map(({ name }, mesh) => ({ name, mesh })),
    meshes,
    materials: names.map(material),
    accessors,
    bufferViews,
    buffers: [{ byteLength: size }],
  };
  const text = Buffer.from(JSON.stringify(doc), 'utf8');
  const jsonSize = Math.ceil(text.length / 4) * 4;
  const header = Buffer.alloc(28 + jsonSize, 32);
  for (const [i, n] of [
    GLB.magic,
    GLB.version,
    header.length + size,
    jsonSize,
    GLB.json,
  ].entries())
    header.writeUInt32LE(n, 4 * i);
  text.copy(header, 20);
  header.writeUInt32LE(size, 20 + jsonSize);
  header.writeUInt32LE(GLB.binary, 24 + jsonSize);
  return Buffer.concat([header, ...buffers]);
}
