/** Sculpted bodies on made-up shapes. No body file is needed. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { simplifyBoardParts, splitBoardParts } from '../boardParts';
import { mapVertices, type Mesh, type Vec3 } from '../bodies/mesh';
import { partFinishes, sculptedBody, splitParts } from '../bodies/sculpted';
import { SCULPTED } from '../bodies/sculptedBodies';
import { lathe, place } from '../bodies/solids';
import { encodeStl, readTriangles } from '../bodies/stlFile';
import { prepareSculpture } from '../convert';
import { tallyEdges } from '../gallery/edgeTally';
import { modelTreatment, type IRecipe } from '../recipes';
import { readStl } from '../stl';
import { bodyFile } from './bodyFiles.test-support';
import { cube, gridBox, written } from './bodyShapes.test-support';
import { sharedPlanes } from './bodySurface.test-support';

const block = (at: Vec3, scale = 1): Mesh => place(cube(), { at, scale });
const shapes: [string, Mesh][] = [
  ['ll-foot', block([-3, 0, 1])],
  ['rl-foot', block([3, 0, 1])],
  ['ct-frame-waist', block([0, 0, 4])],
  ['ct-hull', block([0, 0, 8], 3)],
  ['hd-glass-1', block([0, 0, 13])],
];
const lower = /^ct-frame-waist$/;

function body(parts = shapes) {
  const { bytes, sha256 } = encodeStl(parts.flatMap(([, mesh]) => mesh));
  const list = {
    original: 'demo.stl',
    sha256,
    parts: parts.map(([name, mesh]) => [name, mesh.length]),
  };
  return { bytes, list, sculpted: sculptedBody(list, lower) };
}

/** @spec docs/miniature-weapon-mounts.md */
it('separates a crossing edge from two paints sharing a plane', () => {
  const deck = gridBox([0, 0, 0], [10, 10, 1], () => 1);
  const inspect = (tilt: number, width = 8) => {
    const inset = gridBox([1, 1, 0.6], [1 + width, 1 + width, 1], () => 1);
    // The sloping top meets the deck along a row of sample points.
    const rim = mapVertices(inset, ([x, y, z]) => [
      x,
      y,
      z + tilt * (y - 4.926),
    ]);
    const pieces: [string, Mesh][] = [
      ['ct-deck', deck],
      ['ct-rim', rim],
    ];
    const { sculpted } = body(pieces);
    return sharedPlanes(
      { body: sculpted, parts: pieces.map(([name, mesh]) => ({ name, mesh })) },
      { ignoreGround: false },
    );
  };
  expect(inspect(0).map((part) => part.name)).toEqual(['ct-deck', 'ct-rim']);
  expect(inspect(0.12)).toEqual([]);
  expect(inspect(0, 0.98)).toEqual([]);
  expect(inspect(0, 1)).toEqual([]);
  expect(
    inspect(0, 1.01).find((part) => part.name === 'ct-rim')?.area,
  ).toBeCloseTo(1.01 ** 2);
});

it('measures thin strips of exposed paint when the two sample grids disagree', () => {
  const inspect = (
    name: string,
    start: number,
    ground = false,
    ribs: [number, number][] = [],
  ) => {
    const pieces: [string, Mesh][] = [
      ['ct-deck', written(gridBox([0, 0, 2], [6.6, 6.6, 3], () => 1))],
      [name, written(gridBox([start, 0.05, 2.5], [13.03, 6.65, 3], () => 1))],
    ];
    for (const [i, [from, to]] of ribs.entries()) {
      pieces.push([
        'ct-guard-' + i,
        written(gridBox([6.32, from, 2.8], [6.74, to, 3.3], () => 1)),
      ]);
    }
    const { sculpted } = body(pieces);
    const parts = pieces.map(([name, mesh]) => ({
      name,
      mesh: ground ? mapVertices(mesh, ([x, y, z]) => [x, -y, 3 - z]) : mesh,
    }));
    return sharedPlanes({ body: sculpted, parts }, { ignoreGround: true });
  };
  // Neither top face contains the other. Only a 0.17 by 6.55 strip is shared.
  const strip = inspect('ct-rim', 6.43);
  expect(strip.map((p) => p.name)).toEqual(['ct-deck', 'ct-rim']);
  for (const { area } of strip) expect(area).toBeCloseTo(0.17 * 6.55, 4);
  expect(inspect('ct-rim', 6.46)).toEqual([]);
  expect(inspect('ct-panel', 6.43)).toEqual([]);
  expect(inspect('ct-rim', 6.43, true)).toEqual([]);
  // A bar covers one unit of the strip. The thinner ribs happen to cover
  // all four sample points on a triangle but leave over one unit of paint.
  expect(inspect('ct-rim', 6.43, false, [[3, 4]])).toEqual([]);
  const between = inspect('ct-rim', 6.43, false, [
    [0.06, 0.26],
    [2.2, 2.4],
    [6.53, 6.73],
  ]);
  expect(between.map((p) => p.name)).toEqual(['ct-deck', 'ct-rim']);
  for (const { area } of between) expect(area).toBeCloseTo(0.17 * 6.08, 4);
});

it('counts a shared paint patch once even where two trim parts overlap', () => {
  const pieces: [string, Mesh][] = [];
  const addBox = (name: string, lo: Vec3, hi: Vec3) =>
    pieces.push([name, written(gridBox(lo, hi, () => 1))]);
  addBox('ct-deck', [0, 0, 2], [6.6, 6.6, 3]);
  addBox('ct-rim', [6.44, 0.05, 2.5], [13.04, 6.65, 3]);
  for (const [i, [from, to]] of [
    [0.06, 0.26],
    [2.2, 2.4],
    [6.53, 6.73],
  ].entries()) {
    addBox('ct-guard-' + i, [6.32, from, 2.8], [6.74, to, 3.3]);
  }
  const inspect = (left: number, right: number) => {
    const tab = written(gridBox([left, 6, 2.625], [right, 7.15, 3], () => 1));
    const { sculpted } = body([...pieces, ['ct-rim-tab', tab]]);
    const parts = pieces.map(([name, mesh]) => ({ name, mesh }));
    parts.push({ name: 'ct-rim-tab', mesh: tab });
    return sharedPlanes({ body: sculpted, parts }, { ignoreGround: true });
  };
  // The ribs leave 0.16 by 6.08 visible. The near tab lies entirely over the
  // rim. The far tab shares another 0.125 by 0.6 with the opposite edge.
  expect(inspect(6.475, 6.9)).toEqual([]);
  const far = inspect(-0.31, 0.125);
  expect(far.map(({ name }) => name)).toEqual(['ct-deck']);
  expect(far[0].area).toBeCloseTo(0.16 * 6.08 + 0.125 * 0.6, 4);
});

it('allows exactly one square unit of exposed paint in either part order', () => {
  const inspect = (end: number, reverse: boolean) => {
    const pieces: [string, Mesh][] = [
      ['ct-deck', gridBox([0, 0, 2], [11.25, 4.75, 3], () => 1)],
      ['ct-rim', gridBox([11, 0.25, 2.5], [22.25, 5, 3], () => 1)],
      ['ct-guard-0', gridBox([10.75, 0.5, 2.8], [11.5, 0.75, 3.3], () => 1)],
      ['ct-guard-1', gridBox([10.75, 3, 2.8], [11.5, end, 3.3], () => 1)],
    ];
    const { sculpted } = body(pieces);
    const parts = pieces.map(([name, mesh]) => ({ name, mesh: written(mesh) }));
    if (reverse) parts.reverse();
    return sharedPlanes({ body: sculpted, parts }, { ignoreGround: true });
  };
  for (const reverse of [false, true]) {
    // A 0.25-wide strip with four exposed units of length is at the limit.
    expect(inspect(3.25, reverse)).toEqual([]);
    expect(inspect(3.28125, reverse)).toEqual([]);
    const over = inspect(3.21875, reverse);
    expect(over.map(({ name }) => name).sort()).toEqual(['ct-deck', 'ct-rim']);
    for (const { area } of over) expect(area).toBeCloseTo(1.0078125, 8);
  }
});

/** @spec docs/miniature-weapon-mounts.md */
it('keeps the paint limit when guards on a slanted panel change order', () => {
  // On the shared plane this shear preserves area. Both guards together
  // hide half a unit of the 4.5-unit strip, which is a quarter unit wide.
  const panel = (lo: Vec3, hi: Vec3) =>
    mapVertices(
      gridBox(lo, hi, () => 1),
      ([x, y, z]) => [y - 2, z, x + 72 - y / 8],
    );
  const inspect = (end: number, swap: boolean) => {
    const pieces: [string, Mesh][] = [
      ['ct-deck', panel([0, 0, 2], [11, 4.75, 3])],
      ['ct-rim', panel([10.75, 0.25, 2.5], [21.75, 5, 3])],
      ['ct-guard-0', panel([10.5, 1.5, 2.75], [11.25, 1.75, 3.25])],
      ['ct-guard-1', panel([10.5, 3, 2.75], [11.25, end, 3.25])],
    ];
    if (swap) [pieces[2], pieces[3]] = [pieces[3], pieces[2]];
    const parts = pieces.map(([name, mesh]) => ({ name, mesh: written(mesh) }));
    return sharedPlanes(
      { body: body(pieces).sculpted, parts },
      { ignoreGround: true },
    );
  };
  for (const swap of [false, true]) {
    expect(inspect(3.25, swap)).toEqual([]);
    expect(inspect(3.28125, swap)).toEqual([]);
    const over = inspect(3.21875, swap);
    expect(over.map(({ name }) => name).sort()).toEqual(['ct-deck', 'ct-rim']);
    for (const { area } of over) expect(area).toBeCloseTo(1.0078125, 10);
  }
});

/** A map that keeps every corner in its place. */
const whole = ({ positions }: ReturnType<typeof readStl>) =>
  Uint32Array.from({ length: positions.length / 3 }, (_, i) => i);

describe('splitParts', () => {
  it('cuts the STL into its parts, by name and in order', () => {
    const { bytes, sculpted } = body();
    const parts = splitParts(sculpted, readStl(bytes));
    expect(parts).toEqual(
      shapes.map(([name, mesh]) => ({
        name,
        mesh: readTriangles(encodeStl(mesh).bytes),
      })),
    );
  });

  it.each([-1, 1])('refuses a list that is off by %i triangle', (extra) => {
    const { bytes, list } = body();
    list.parts[3] = ['ct-hull', shapes[3][1].length + extra];
    expect(() => splitParts(sculptedBody(list, lower), readStl(bytes))).toThrow(
      `demo.stl has 60 triangles, its parts ${60 + extra}`,
    );
  });

  it('refuses a part whose name does not start with its section', () => {
    const { list } = body();
    for (const name of [
      'post',
      'll',
      'll-',
      'xl-post',
      'frame-post',
      'LL-post',
    ])
      expect(() =>
        sculptedBody({ ...list, parts: [[name, 12]] }, lower),
      ).toThrow('Invalid string');
  });

  it('refuses a list with a repeated name, an empty part or no pinned hash', () => {
    const { list } = body();
    const [first, ...rest] = list.parts;
    for (const bad of [
      { ...list, parts: [first, ...list.parts] },
      { ...list, parts: [[first[0], 0], ...rest] },
      { ...list, parts: [] },
      { ...list, sha256: 'none' },
    ])
      expect(() => sculptedBody(bad, lower)).toThrow();
  });
});

describe('attachment faces', () => {
  it.each([-1, 0.5, 60])(
    'rejects invalid face %i before either conversion',
    async (bad) => {
      const { bytes } = body();
      for (const target of [100, 48]) {
        await expect(
          prepareSculpture(
            readStl(bytes),
            {
              forward: '+y',
              waist: 50,
              height: 100,
              paint: [],
              keepFaces: new Set([bad]),
            },
            target,
          ),
        ).rejects.toThrow('Invalid attachment face');
      }
    },
  );

  it.each([{ baseTriangles: 12 }, { baseTop: 0 }, { plinthTop: 1 }])(
    'rejects attachment indices with a base treatment %j',
    async (base) => {
      const { bytes } = body();
      await expect(
        prepareSculpture(
          readStl(bytes),
          {
            forward: '+y',
            waist: 50,
            height: 100,
            paint: [],
            keepFaces: new Set([0]),
            ...base,
          },
          48,
        ),
      ).rejects.toThrow('base treatment');
    },
  );
  it('keeps complete named parts at their original triangle offsets', () => {
    const { list } = body();
    const kept = sculptedBody(list, lower, ['hd-glass-1', 'rl-foot']);
    expect([...kept.keepFaces]).toEqual([
      ...Array.from({ length: 12 }, (_, i) => i + 12),
      ...Array.from({ length: 12 }, (_, i) => i + 48),
    ]);
    expect(sculptedBody(list, lower).keepFaces.size).toBe(0);
  });

  it('rejects unknown attachment names instead of silently dropping them', () => {
    const { list } = body();
    expect(() => sculptedBody(list, lower, ['hd-typo'])).toThrow('hd-typo');
  });

  it('refuses a budget that would leave no room for the rest of the body', async () => {
    const { bytes, list } = body();
    const { keepFaces } = sculptedBody(list, lower, ['rl-foot']);
    await expect(
      prepareSculpture(
        readStl(bytes),
        {
          forward: '+y',
          waist: 50,
          height: 100,
          paint: [],
          keepFaces,
        },
        12,
      ),
    ).rejects.toThrow('attachment');
  });
});

describe('board simplification by part', () => {
  const { list, bytes } = body();
  const counts = shapes.map(([, mesh]) => mesh.length);
  const profile = {
    forward: '+y' as const,
    waist: 50,
    height: 100,
    paint: [],
    boardParts: counts,
  };

  it('only opts in a pinned sculpture that requests separate budgets', () => {
    expect(sculptedBody(list, lower).boardParts).toBeUndefined();
    expect(sculptedBody(list, lower, [], 'parts').boardParts).toEqual(counts);
  });

  it('keeps the complete fitting, reduces its neighbors and retains their paint', async () => {
    const grid = (z: number) => gridBox([-1, -1, z], [1, 1, z + 2], () => 3);
    const fixture = body([
      ['ll-foot', grid(0)],
      ['ct-frame-waist', grid(3)],
      ['hd-glass', grid(6)],
    ]);
    const { boardParts, keepFaces } = sculptedBody(
      fixture.list,
      lower,
      ['ct-frame-waist'],
      'parts',
    );
    const surfaces = await prepareSculpture(
      readStl(fixture.bytes),
      {
        ...profile,
        boardParts,
        keepFaces,
        vertexFinishes: (...args) => partFinishes(fixture.sculpted, ...args),
      },
      160,
    );
    const faces = (m: M) =>
      surfaces
        .filter((s) => s.material === m)
        .reduce((n, s) => n + s.indices.length / 3, 0);
    expect(faces(M.Frame)).toBe(grid(3).length);
    expect(faces(M.Armor)).toBeGreaterThan(0);
    expect(faces(M.Eye)).toBeGreaterThan(0);
    expect(faces(M.Frame) + faces(M.Armor) + faces(M.Eye)).toBeLessThanOrEqual(
      160,
    );
  });

  it('validates the same part boundaries even if the whole mesh fits', async () => {
    await expect(
      prepareSculpture(readStl(bytes), { ...profile, boardParts: [59] }, 60),
    ).rejects.toThrow('board part');
    await expect(
      prepareSculpture(
        readStl(bytes),
        { ...profile, keepFaces: new Set([3]) },
        42000,
      ),
    ).rejects.toThrow('partial attachment');
  });

  it.each([[], [60, 0], [61, -1], [12.5, 47.5], [59], [12, 60]])(
    'refuses invalid part sizes (%#)',
    async (...boardParts) => {
      await expect(
        prepareSculpture(readStl(bytes), { ...profile, boardParts }, 48),
      ).rejects.toThrow('board part');
    },
  );

  it('refuses a partial attachment or a separate base in a part list', async () => {
    await expect(
      prepareSculpture(
        readStl(bytes),
        { ...profile, keepFaces: new Set([3]) },
        48,
      ),
    ).rejects.toThrow('partial attachment');
    await expect(
      prepareSculpture(readStl(bytes), { ...profile, baseTriangles: 12 }, 48),
    ).rejects.toThrow('base treatment');
  });

  it('rejects a budget too small to leave all parts in the scene', async () => {
    await expect(prepareSculpture(readStl(bytes), profile, 20)).rejects.toThrow(
      'board part',
    );
  });

  const rim = lathe(
    [
      [4, 0],
      [4.7, 0],
      [4.7, 0.8],
      [4, 0.8],
      [4, 0],
    ],
    24,
  );
  it('spends spare panel faces on a hollow rim without pinching it shut', () => {
    const panel = gridBox([-10, -4, -10], [10, -1, 10], () => 4);
    const { positions, indices } = readStl(encodeStl([...rim, ...panel]).bytes);
    const pieces = splitBoardParts(
      indices,
      [rim.length, panel.length],
      undefined,
    );
    const reduced = simplifyBoardParts(positions, pieces, 60);
    expect(reduced.length).toBeLessThanOrEqual(3 * 60);
    const ringIds = new Set(pieces[0].corners);
    const tube = reduced.filter((i) => ringIds.has(i));
    const edges = tallyEdges(
      tube,
      Array.from({ length: tube.length / 3 }, (_, i) => i),
      positions.length / 3,
    );
    expect(
      edges.filter((e) => e.balance !== 0 || e.faces.length !== 2),
    ).toEqual([]);
    // A closed ring has Euler characteristic zero. A filled cap changes it.
    expect(tube.length).toBeGreaterThan(0);
    expect(new Set(tube).size - edges.length + tube.length / 3).toBe(0);
  });

  it('refuses to trade a hole for a collapsed sheet when the budget is exhausted', () => {
    const { positions, indices } = readStl(encodeStl(rim).bytes);
    const parts = splitBoardParts(indices, [rim.length], undefined);
    expect(() => simplifyBoardParts(positions, parts, 16)).toThrow(/budget/);
  });
});

describe('partFinishes', () => {
  it('paints every corner by the name of its part', () => {
    const { bytes, sculpted } = body();
    const mesh = readStl(bytes);
    const finishes = partFinishes(sculpted, mesh, whole(mesh));
    // Each made-up block has 8 corners of its own.
    expect(finishes).toHaveLength(40);
    expect([0, 8, 16, 24, 32].map((corner) => finishes[corner])).toEqual([
      { group: G.Lower, material: M.Armor },
      { group: G.Lower, material: M.Armor },
      { group: G.Lower, material: M.Frame },
      { group: G.Upper, material: M.Armor },
      { group: G.Upper, material: M.Eye },
    ]);
  });

  it('leaves out the corners that simplification removed', () => {
    const { bytes, sculpted } = body();
    const mesh = readStl(bytes);
    // The first foot, which is armor, and the glass.
    const remap = whole(mesh).map((i) =>
      i < 8 || i >= 32 ? 0xffffffff : i - 8,
    );
    const finishes = partFinishes(sculpted, mesh, remap);
    expect(finishes).toHaveLength(24);
    expect(finishes[8].material).toBe(M.Frame);
  });

  it('refuses a corner that parts of two finishes share', () => {
    const touching = (name: string) =>
      body([shapes[3], [name, block([4, 4, 12])]]);
    const paintIt = ({ bytes, sculpted }: ReturnType<typeof body>) => {
      const mesh = readStl(bytes);
      return () => partFinishes(sculpted, mesh, whole(mesh));
    };
    expect(paintIt(touching('hd-glass'))).toThrow('hd-glass shares a corner');
    expect(paintIt(touching('hd-mask'))).not.toThrow();
  });
});

it('converts a body with the paint and the turning half of every part', async () => {
  const { bytes, sculpted } = body();
  const mesh = readStl(bytes);
  const surfaces = await prepareSculpture(
    mesh,
    {
      forward: '+y',
      waist: 50,
      height: 100,
      paint: [],
      vertexFinishes: (...args) => partFinishes(sculpted, ...args),
    },
    100,
  );
  const triangles = Object.fromEntries(
    surfaces.map((s) => [`${s.group} ${s.material}`, s.indices.length / 3]),
  );
  expect(triangles).toEqual({
    'lower armor': 24,
    'lower frame': 12,
    'upper armor': 12,
    'upper eye': 12,
  });
});

it('paints a model by part name only when it is a pinned body file', () => {
  const treatment = (sha256: string) => {
    const model = { id: 'demo', name: 'Demo', original: 'demo.stl', sha256 };
    const row: IRecipe = {
      sourceId: 'demo',
      referenceId: 'demo',
      source: { title: '', author: '', listing: '', license: '' },
      treatment: { forward: '+y', waist: 50, cockpit: [0, 0, 90, 5, 5] },
      models: [model],
    };
    return modelTreatment(row, 30, model);
  };
  expect(treatment('0'.repeat(64)).vertexFinishes).toBeUndefined();
  expect(treatment('0'.repeat(64)).keepFaces).toBeUndefined();
  expect(treatment('0'.repeat(64)).boardParts).toBeUndefined();
  for (const { sha256, keepFaces, boardParts } of Object.values(SCULPTED)) {
    expect(treatment(sha256).boardParts).toBe(boardParts);
    expect(treatment(sha256).vertexFinishes).toBeDefined();
    expect(treatment(sha256).keepFaces).toBe(keepFaces);
  }
});

describe('bodyFile', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'bodies-'));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));
  const { bytes, sculpted } = body();
  const required = { MEKSTATION_REQUIRE_MODELS: '1' };

  it('finds the pinned file in the folder of body files', () => {
    const path = join(folder, 'demo.stl');
    writeFileSync(path, bytes);
    const env = { MEKSTATION_MINIATURE_BODIES: folder };
    expect(bodyFile(sculpted, env)).toBe(path);
  });

  it('lets a test skip without a folder, unless the files are required', () => {
    expect(bodyFile(sculpted, {})).toBeUndefined();
    expect(() => bodyFile(sculpted, required)).toThrow(
      'Set MEKSTATION_MINIATURE_BODIES',
    );
  });

  it('refuses a folder without the pinned file or with a changed one', () => {
    const env = { MEKSTATION_MINIATURE_BODIES: folder };
    expect(() => bodyFile(sculpted, env)).toThrow('Missing or changed');
    writeFileSync(join(folder, 'demo.stl'), Buffer.concat([bytes, bytes]));
    expect(() => bodyFile(sculpted, env)).toThrow('Missing or changed');
  });
});
