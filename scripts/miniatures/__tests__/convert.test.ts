/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { hangingArms } from '../articulation';
import { readStl, prepareSculpture, type IModelTreatment } from '../convert';
import { encodeMiniature } from '../encode';
import { partition } from '../partition';
import { assemble } from '../stl';

const textTriangle = `solid print
 facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 1e0 0 0
  vertex 0 1.0 0
 endloop
 endfacet
endsolid print`;
it('loads text STL strictly, treating a binary solid header as binary when its length matches', () => {
  const mesh = readStl(Buffer.from(textTriangle));
  expect([...mesh.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  expect([...mesh.indices]).toEqual([0, 1, 2]);
  for (const text of [
    textTriangle.replace('endfacet', ''),
    textTriangle.replace('1e0', 'NaN'),
    textTriangle + '\nvertex 0 0 0',
  ]) {
    expect(() => readStl(Buffer.from(text))).toThrow();
  }
  const binary = tower();
  binary.write('solid test', 0, 'ascii');
  expect(readStl(binary).indices).toHaveLength(36);
});
it('joins separate files with the specified offset and turns Y-up into Z-up without reflecting faces', () => {
  const source = readStl(tower());
  const lower = assemble(source, { mesh: source, offset: [1, 8, 4] }, true);
  expect(lower.indices).toHaveLength(72);
  expect(lower.indices[36]).toBe(8);
  expect([...lower.positions.slice(0, 3)]).toEqual([-0, 2, 0]);
  expect([...lower.positions.slice(24, 27)]).toEqual([-1, 6, 8]);
  expect([...source.positions.slice(0, 3)]).toEqual([0, 0, 2]);
});

const profile: IModelTreatment = {
  forward: '-y',
  waist: 50,
  height: 50,
  paint: [],
};
const identity = {
  id: 'check-scout',
  sourceHash: '2'.repeat(64),
  credit: 'Test Artist',
  level: 'board' as const,
};
// A raised rectangular tower with a projecting nose in front. Flat surfaces
// need sharp corners even though the STL stores repeated vertices.
function tower() {
  const corners = [
    [0, 0, 2],
    [4, 0, 2],
    [4, 4, 2],
    [0, 4, 2],
    [0, -2, 10],
    [4, -2, 10],
    [4, 4, 10],
    [0, 4, 10],
  ];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  const bytes = Buffer.alloc(84 + 50 * faces.length);
  bytes.writeUInt32LE(faces.length, 80);
  faces.forEach((tri, i) =>
    tri.forEach((corner, j) =>
      corners[corner].forEach((n, k) =>
        bytes.writeFloatLE(n, 96 + i * 50 + j * 12 + k * 4),
      ),
    ),
  );
  return bytes;
}
it('keeps a quadruped without a turntable together in a single grounded node', async () => {
  const surfaces = await prepareSculpture(
    readStl(tower()),
    { ...profile, rigid: true },
    1024,
  );
  const encoded = encodeMiniature(surfaces, identity);
  const decoded = decodeMiniature(new Uint8Array(encoded).buffer, identity);
  expect([...new Set(decoded.map((part) => part.group))]).toEqual([G.Lower]);
  expect(decoded.reduce((n, p) => n + p.skin.indices.length, 0)).toBe(36);
  const document = JSON.parse(
    encoded.toString('utf8', 20, 20 + encoded.readUInt32LE(12)),
  );
  expect(document.scenes).toEqual([{ nodes: [0] }]);
  expect(document.nodes).toEqual([{ name: G.Lower, mesh: 0 }]);
  expect(() =>
    encodeMiniature(
      surfaces.map((s) => ({
        ...s,
        group: G.Upper,
      })),
      identity,
    ),
  ).toThrow(/base/i);
});
it('keeps an overlapping pedestal and turret intact at the source part boundary', async () => {
  const base = readStl(tower());
  const joined = assemble(base, { mesh: base, offset: [1, 0, 4] });
  // The turret pin starts below the top of the pedestal. A horizontal
  // slice through the overlap would move the top of the pedestal too.
  const assembly = { ...profile, baseTriangles: base.indices.length / 3 };
  for (const target of [1024, 16]) {
    const parts = await prepareSculpture(joined, assembly, target);
    const heights = (group: G) =>
      parts
        .filter((p) => p.group === group)
        .flatMap((p) => Array.from(p.positions).filter((_, i) => i % 3 === 2));
    // The two input meshes are identical. Moving one bottom triangle to
    // the wrong part preserves the extents, but changes each group's count.
    const faces = (group: G) =>
      parts
        .filter((p) => p.group === group)
        .reduce((total, p) => total + p.indices.length / 3, 0);
    expect(faces(G.Lower)).toBe(faces(G.Upper));
    if (target >= joined.indices.length / 3)
      expect(faces(G.Lower)).toBe(assembly.baseTriangles);
    expect(Math.max(...heights(G.Lower))).toBeCloseTo(50 * (8 / 12), 4);
    expect(Math.min(...heights(G.Upper))).toBeCloseTo(50 * (4 / 12), 4);
    expect(parts.some((p) => p.material === M.Frame)).toBe(false);
  }
});
it('rejects a missing part or a conflicting cut on an assembled print', async () => {
  const model = readStl(tower());
  for (const options of [
    { baseTriangles: 0 },
    { baseTriangles: 3.25 },
    { baseTriangles: 12 },
    { baseTriangles: 3, rigid: true },
    { baseTriangles: 3, plinthTop: 2 },
    { baseTriangles: 3, baseTop: 2 },
    { baseTriangles: 3, arms: [12, 20] as const },
    { baseTriangles: 3, fusedArms: [12, 20] as const },
  ]) {
    await expect(
      prepareSculpture(model, { ...profile, ...options }, 1024),
    ).rejects.toThrow(/part boundary/);
  }
});
it('closes the bearing on both sides so the torso never exposes a hollow print', async () => {
  const surfaces = await prepareSculpture(readStl(tower()), profile, 1024);
  for (const group of [G.Lower, G.Upper]) {
    const bearing = surfaces.find(
      (s) => s.material === M.Frame && s.group === group,
    );
    expect(bearing).toBeDefined();
    const { indices, positions, normals } = bearing!;
    let signedArea = 0;
    for (let k = 0; k < indices.length; k += 3) {
      const a = 3 * indices[k],
        b = 3 * indices[k + 1],
        c = 3 * indices[k + 2];
      signedArea +=
        ((positions[b] - positions[a]) * (positions[c + 1] - positions[a + 1]) -
          (positions[b + 1] - positions[a + 1]) *
            (positions[c] - positions[a])) /
        2;
      expect(normals[a + 2]).toBe(group === G.Lower ? 1 : -1);
      expect(positions[a + 2]).toBeCloseTo(25);
    }
    expect(signedArea).toBeCloseTo((group === G.Lower ? 1 : -1) * 25 * 31.25);
  }
});
it('keeps an entire hanging arm above the turntable even when the wrist bends in past the elbow', () => {
  const body = readStl(tower());
  const coords = Array.from(body.positions, (n, i) =>
    i % 3 === 2 ? (n - 2) * 12.5 : n,
  );
  const wrist = Array.from(body.positions, (n, i) => {
    if (i % 3 === 2) return 31 + (n - 2) * 5;
    if (i % 3 === 0) return n + 10 + (body.positions[i + 2] - 2) * 2;
    return n;
  });
  const parts = partition(
    {
      positions: Float32Array.from([...coords, ...wrist]),
      indices: Uint32Array.from([
        ...body.indices,
        ...body.indices.map((n) => n + 8),
      ]),
    },
    {
      ...profile,
      height: 100,
      arms: [13, 25],
      paint: [{ material: M.Trim, min: [9, -10, 0], max: [50, 10, 100] }],
    },
  );
  expect(
    parts.filter((p) => p.material === M.Trim).map((p) => p.group),
  ).toEqual([G.Upper]);
  const arm = parts.find((p) => p.material === M.Trim)!;
  expect(arm.indices.length).toEqual(body.indices.length);
});
it('moves a forward claw with its forearm while the shin directly below stays put', () => {
  // On this print the claw curves in past the knee. Its tip projects
  // farther forward than the calf, which also has an outlying toe.
  const masks = hangingArms(
    [
      [32, 0, 39],
      [34, 6, 28],
      [35, 5, 49],
      [14, 31, 35],
      [17, 46, 34],
      [22, 32, 40],
      [14, 31, 22],
      [17, 46, 14],
      [22, 32, 38],
      [14, 10, 35],
      [17, 11, 34],
      [22, 12, 40],
    ],
    Uint32Array.from({ length: 12 }, (_, i) => i),
    { ...profile, arms: [30, 20], reachingArms: [40, 30] },
  );
  expect([...masks]).toEqual([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);
});
it('keeps a fused gauntlet with the torso without moving the adjacent leg', () => {
  // All three patches share edges. The wrist is welded to the outer hip.
  const positions = Float32Array.of(
    6,
    0,
    60,
    6,
    0,
    35,
    15,
    0,
    60,
    15,
    0,
    35,
    20,
    0,
    60,
    20,
    0,
    35,
    24,
    0,
    60,
    24,
    0,
    35,
    6,
    0,
    0,
  );
  const surfaces = partition(
    {
      positions,
      indices: Uint32Array.of(
        0,
        1,
        2,
        1,
        3,
        2,
        2,
        3,
        4,
        3,
        5,
        4,
        4,
        5,
        6,
        5,
        7,
        6,
        1,
        8,
        3,
      ),
    },
    { ...profile, height: 100, fusedArms: [17, 30] },
  );
  const groupAt = (x: number, z: number) =>
    surfaces.flatMap((s) =>
      s.positions.some(
        (v, i) => i % 3 === 0 && v === x && s.positions[i + 2] === z,
      )
        ? [s.group]
        : [],
    );
  expect(groupAt(24, 35)).toEqual([G.Upper]);
  expect(groupAt(15, 35)).toEqual([G.Lower]);
  expect(groupAt(6, 0)).toEqual([G.Lower]);
});

it('cuts narrow mirrored visors through large triangles with no lost area or overpaint', () => {
  const mesh = {
    positions: Float32Array.from([-8, 2, 60, 8, 2, 60, 8, 2, 70, -8, 2, 70]),
    indices: Uint32Array.from([0, 1, 2, 2, 3, 0]),
  };
  const surfaces = partition(mesh, {
    ...profile,
    height: 100,
    paint: [
      { material: M.Eye, min: [1, 1, 63], max: [6, 3, 64], both: true },
      { material: M.Helmet, min: [-7, 0, 61], max: [7, 4, 69] },
    ],
  });
  const area = new Map<M, number>();
  for (const { material, positions: n, indices, normals } of surfaces) {
    let sum = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = Array.from(indices.subarray(i, i + 3), (v) => 3 * v);
      const twiceArea =
        (n[b] - n[a]) * (n[c + 2] - n[a + 2]) -
        (n[c] - n[a]) * (n[b + 2] - n[a + 2]);
      expect(twiceArea).toBeGreaterThan(0);
      sum += twiceArea * 0.5;
    }
    area.set(material, sum);
    for (let i = 0; i < n.length; i += 3) {
      expect(normals[i + 1]).toBeCloseTo(-1);
      if (material === M.Eye) {
        expect(Math.abs(n[i])).toBeGreaterThanOrEqual(1);
        expect(Math.abs(n[i])).toBeLessThanOrEqual(6);
        expect(n[i + 2]).toBeGreaterThanOrEqual(63);
        expect(n[i + 2]).toBeLessThanOrEqual(64);
      }
    }
  }
  expect(area.get(M.Eye)).toBeCloseTo(10);
  expect(area.get(M.Helmet)).toBeCloseTo(102);
  expect(area.get(M.Armor)).toBeCloseTo(48);
});
it('discards a separate print plinth while keeping the full sole embedded in it', async () => {
  const raw = readStl(tower());
  const base = raw.positions.map((n, i) =>
    i % 3 === 2 ? (n - 2) * 0.5 : n * 6,
  );
  const mesh = {
    positions: Float32Array.from([...raw.positions, ...base]),
    indices: Uint32Array.from([
      ...raw.indices,
      ...raw.indices.map((n) => n + 8),
    ]),
  };
  const parts = await prepareSculpture(
    mesh,
    { ...profile, plinthTop: 4.01 },
    1024,
  );
  const xs = parts.flatMap((p) =>
    [...p.positions].filter((_, i) => i % 3 === 0),
  );
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(25);
});
it('rejects malformed, incomplete and non-finite compressed game input at the source boundary', () => {
  const b = tower();
  expect(() => readStl(b.subarray(0, -1))).toThrow(/length/i);
  b.writeFloatLE(NaN, 96);
  expect(() => readStl(b)).toThrow(/finite/i);
  expect(() => readStl(Buffer.alloc(84))).toThrow();
});
it('welds the source and preserves contact, outward normals and both sides of the waist in a self-contained GLB', async () => {
  const raw = readStl(tower());
  expect(raw.positions).toHaveLength(24);
  const geometry = await prepareSculpture(raw, profile, 1024);
  const glb = encodeMiniature(geometry, identity);
  expect(glb.subarray(0, 4).toString('ascii')).toBe('glTF');
  const parts = decodeMiniature(new Uint8Array(glb).buffer, identity);
  expect(new Set(parts.map((p) => p.group))).toEqual(
    new Set([G.Upper, G.Lower]),
  );
  expect(parts.some((p) => p.material === M.Armor)).toBe(true);
  const z = { lower: [] as number[], upper: [] as number[] };
  let badWinding = 0;
  for (const part of parts) {
    const { indices, positions, normals } = part.skin;
    const xyz = (i: number, k: number) =>
      part.center[k] + part.size[k] * positions[i * 3 + k];
    for (let i = 0; i < positions.length; i += 3) {
      z[part.group].push(xyz(i / 3, 2));
      expect(
        Math.hypot(normals[i], normals[i + 1], normals[i + 2]),
      ).toBeCloseTo(1, 4);
    }
    for (let k = 0; k < indices.length; k += 3) {
      const a = indices[k],
        b = indices[k + 1],
        c = indices[k + 2];
      const u = [0, 1, 2].map((j) => xyz(b, j) - xyz(a, j)),
        v = [0, 1, 2].map((j) => xyz(c, j) - xyz(a, j));
      const dot = [0, 1, 2].reduce(
        (sum, j) =>
          sum +
          normals[3 * a + j] *
            (u[(j + 1) % 3] * v[(j + 2) % 3] - v[(j + 1) % 3] * u[(j + 2) % 3]),
        0,
      );
      // The tabletop pass reflects Y, so its local triangle order is reversed.
      if (!(dot < 0)) badWinding++;
    }
  }
  expect(badWinding).toBe(0);
  expect(Math.min(...z.lower)).toBeCloseTo(0, 4);
  expect(Math.max(...z.lower)).toBeCloseTo(25, 4);
  expect(Math.min(...z.upper)).toBeCloseTo(25, 4);
  expect(Math.max(...z.upper)).toBeCloseTo(50, 4);
});
it('uses compact indices for small submeshes and retains large indices without wrapping or losing alignment', async () => {
  const input = await prepareSculpture(readStl(tower()), profile, 1024);
  const first = input[0];
  const positions = new Float32Array(65537 * 3);
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  positions[3] = 1;
  positions[65536 * 3 + 1] = 1;
  const wide = {
    ...first,
    positions,
    normals,
    indices: Uint32Array.of(0, 1, 65536),
  };
  const geometry = [wide, ...input.slice(1)];
  const file = encodeMiniature(geometry, identity);
  const doc = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  const types = doc.meshes.flatMap((m: { primitives: { indices: number }[] }) =>
    m.primitives.map((p) => doc.accessors[p.indices].componentType),
  );
  expect(new Set(types)).toEqual(new Set([5123, 5125]));
  const parts = decodeMiniature(new Uint8Array(file).buffer, identity);
  expect(
    parts.find((p) => p.material === first.material && p.group === first.group)
      ?.skin.indices,
  ).toEqual(Uint32Array.of(0, 65536, 1));
});
it('won’t accept swapped assets, broken lengths or an out-of-range index', async () => {
  const geometry = await prepareSculpture(readStl(tower()), profile, 1024);
  const bytes = encodeMiniature(geometry, identity);
  const buf = () => new Uint8Array(bytes).buffer;
  expect(() => decodeMiniature(buf(), { ...identity, id: 'other' })).toThrow();
  expect(() =>
    decodeMiniature(buf(), { ...identity, level: 'studio' }),
  ).toThrow();
  expect(() => decodeMiniature(buf().slice(0, -4), identity)).toThrow();
  const n = bytes.readUInt32LE(12);
  const doc = JSON.parse(bytes.toString('utf8', 20, 20 + n));
  const a = doc.accessors[doc.meshes[0].primitives[0].indices];
  bytes.writeUInt32LE(
    0xffffffff,
    28 + n + doc.bufferViews[a.bufferView].byteOffset,
  );
  expect(() => decodeMiniature(buf(), identity)).toThrow(/index/i);
});
describe('light on a plate with narrow borders', () => {
  /** Largest angle in degrees between the light at a corner and the triangle it
   * is drawn on, for a square plate, 20 wide, and for the border 1 wide around
   * it that falls away by `slope` degrees. */
  function tilt(slope: number, finishes?: Parameters<typeof partition>[2]) {
    const [w, b, drop] = [10, 1, Math.tan((slope * Math.PI) / 180)];
    const source = {
      positions: Float32Array.of(
        ...[-w, -w, 50, w, -w, 50, w, w, 50, -w, w, 50],
        ...[-w - b, -w - b, 50 - drop, w + b, -w - b, 50 - drop],
        ...[w + b, w + b, 50 - drop, -w - b, w + b, 50 - drop],
      ),
      indices: Uint32Array.of(
        ...[0, 1, 2, 0, 2, 3, 4, 5, 1, 4, 1, 0, 5, 6, 2, 5, 2, 1],
        ...[6, 7, 3, 6, 3, 2, 7, 4, 0, 7, 0, 3],
      ),
    };
    const angles = { plate: [] as number[], border: [] as number[] };
    const flat = { ...profile, height: 100 };
    for (const surface of partition(source, flat, finishes)) {
      const { positions, normals, indices } = surface;
      for (let i = 0; i < indices.length; i += 3) {
        const corners = [...indices.subarray(i, i + 3)];
        const part = corners.every((c) => positions[c * 3 + 2] === 50)
          ? 'plate'
          : 'border';
        const x = corners.reduce((sum, c) => sum + positions[c * 3], 0);
        const y = corners.reduce((sum, c) => sum + positions[c * 3 + 1], 0);
        // The border on each side leans away from the middle of the plate.
        const lean = part === 'plate' ? 0 : Math.sin((slope * Math.PI) / 180);
        const face =
          Math.abs(x) > Math.abs(y)
            ? [Math.sign(x) * lean, 0]
            : [0, Math.sign(y) * lean];
        const up = Math.sqrt(1 - lean * lean);
        for (const c of corners) {
          const cosine =
            normals[c * 3] * face[0] +
            normals[c * 3 + 1] * face[1] +
            normals[c * 3 + 2] * up;
          angles[part].push((Math.acos(Math.min(1, cosine)) * 180) / Math.PI);
        }
      }
    }
    // Two triangles on the plate and two on each side of the border.
    expect([angles.plate.length, angles.border.length]).toEqual([6, 24]);
    return {
      plate: Math.max(...angles.plate),
      border: Math.max(...angles.border),
    };
  }
  const armor = { group: G.Upper, material: M.Armor };
  const painted = Array.from({ length: 8 }, () => armor);

  it('stops at the edges of a plate on a body painted by part', () => {
    for (const slope of [15, 30]) {
      const { plate, border } = tilt(slope, painted);
      expect(plate).toBe(0);
      expect(border).toBeCloseTo(0, 1);
    }
  });

  // Exact value: half or double the weight would also look flat enough.
  it('runs on over a small turn, where the large plate outweighs its border', () => {
    expect(tilt(13, painted).plate).toBeCloseTo(1.33, 2);
  });

  it('leaves printed models as they are', () => {
    expect(tilt(30).plate).toBeCloseTo(17.26, 1);
  });
});
