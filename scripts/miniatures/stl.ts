/**
 * Binary STL has no shared vertices or declared coordinate convention.
 * Weld exact copies before decimation. Adjacent hard faces get separate
 * lighting normals after decimation, so they aren't simplification seams.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
export interface IIndexedMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/** Small text prints use the same float32 welding path as binary prints.
 * Each facet must include exactly three finite vertices. */
function parseText(bytes: Uint8Array) {
  const lines = Buffer.from(bytes)
    .toString('utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const facets = (lines.length - 2) / 7;
  if (
    !Number.isInteger(facets) ||
    facets <= 0 ||
    !/^solid(?:\s|$)/i.test(lines[0]) ||
    !/^endsolid(?:\s|$)/i.test(lines.at(-1)!)
  ) {
    throw Error('Invalid text STL envelope');
  }
  const binary = Buffer.alloc(84 + 50 * facets);
  binary.writeUInt32LE(facets, 80);
  const triple = (i: number, label: string, offset: number) => {
    const line = lines[i];
    const values = line.slice(label.length).trim().split(/\s+/);
    if (!line.toLowerCase().startsWith(label + ' ') || values.length !== 3)
      throw Error('Invalid text STL ' + label);
    for (const [axis, value] of values.entries()) {
      if (
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ||
        !Number.isFinite(Math.fround(Number(value)))
      )
        throw Error('Invalid text STL coordinate');
      binary.writeFloatLE(Number(value), offset + 4 * axis);
    }
  };
  for (let i = 0; i < facets; i++) {
    const line = i * 7 + 1,
      offset = 84 + i * 50;
    if (
      lines[line + 1].toLowerCase() !== 'outer loop' ||
      lines[line + 5].toLowerCase() !== 'endloop' ||
      lines[line + 6].toLowerCase() !== 'endfacet'
    )
      throw Error('Invalid text STL facet');
    triple(line, 'facet normal', offset);
    for (let j = 0; j < 3; j++)
      triple(line + 2 + j, 'vertex', offset + 12 * (j + 1));
  }
  return binary;
}

/** Translation is in the artist's original units, prior to reorientation.
 * Rotate Y-up coordinates into Z-up while preserving winding. */
export function assemble(
  base: IIndexedMesh,
  attachment?: {
    mesh: IIndexedMesh;
    offset: readonly [number, number, number];
  },
  yUp = false,
): IIndexedMesh {
  if (!attachment && !yUp) return base;
  const positions = new Float32Array(
    base.positions.length + (attachment?.mesh.positions.length ?? 0),
  );
  const indices = new Uint32Array(
    base.indices.length + (attachment?.mesh.indices.length ?? 0),
  );
  positions.set(base.positions);
  indices.set(base.indices);
  if (attachment) {
    const { mesh, offset } = attachment;
    for (let i = 0; i < mesh.positions.length; i++)
      positions[base.positions.length + i] = mesh.positions[i] + offset[i % 3];
    for (let i = 0; i < mesh.indices.length; i++)
      indices[base.indices.length + i] =
        mesh.indices[i] + base.positions.length / 3;
  }
  if (yUp)
    for (let i = 0; i < positions.length; i += 3) {
      const y = positions[i + 1];
      positions[i] = -positions[i];
      positions[i + 1] = positions[i + 2];
      positions[i + 2] = y;
    }
  return { positions, indices };
}

export function readStl(bytes: Uint8Array): IIndexedMesh {
  if (
    bytes.length >= 5 &&
    Buffer.from(bytes.subarray(0, 5)).toString('ascii').toLowerCase() ===
      'solid' &&
    (bytes.length < 84 ||
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
        80,
        true,
      ) *
        50 +
        84 !==
        bytes.length)
  ) {
    bytes = parseText(bytes);
  }
  if (bytes.length < 84) throw Error('Incomplete binary STL header');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(80, true);
  if (!count || count * 50 + 84 !== bytes.length)
    throw Error('Binary STL length does not match its triangle count');
  const positions = new Float32Array(9 * count);
  const indices = new Uint32Array(3 * count);
  // Use a flat table for large, multi-million-facet prints. Slots point to
  // exact triples, with index+1 reserving zero for a vacant slot.
  const table = new Uint32Array(2 ** Math.ceil(Math.log2(4 * count)));
  const mask = table.length - 1;
  let next = 0,
    used = 0;
  const vertex = (offset: number) => {
    const x = view.getFloat32(offset, true),
      y = view.getFloat32(offset + 4, true),
      z = view.getFloat32(offset + 8, true);
    if (!Number.isFinite(x + y + z))
      throw Error('Non-finite STL coordinate at byte ' + offset);
    const bits = (i: number, n: number) =>
      n === 0 ? 0 : view.getUint32(i, true);
    let h =
      Math.imul(bits(offset, x), 73856093) ^
      Math.imul(bits(offset + 4, y), 19349663) ^
      Math.imul(bits(offset + 8, z), 83492791);
    h = (h ^ (h >>> 16)) & mask;
    while (table[h]) {
      const j = table[h] - 1;
      if (
        positions[3 * j] === x &&
        positions[3 * j + 1] === y &&
        positions[3 * j + 2] === z
      )
        return j;
      h = (h + 1) & mask;
    }
    positions[3 * next] = x;
    positions[3 * next + 1] = y;
    positions[3 * next + 2] = z;
    table[h] = next + 1;
    return next++;
  };
  for (let k = 0; k < count; k++) {
    const offset = 96 + 50 * k;
    const a = vertex(offset),
      b = vertex(offset + 12),
      c = vertex(offset + 24);
    if (a === b || b === c || c === a) continue;
    indices[used++] = a;
    indices[used++] = b;
    indices[used++] = c;
  }
  if (!used) throw Error('STL contains no usable triangles');
  return {
    positions: positions.subarray(0, next * 3),
    indices: indices.subarray(0, used),
  };
}
