/** @spec docs/miniature-weapon-mounts.md */
import { areaOf, check, isSolid } from '../bodies/measure';
import {
  fromIndexed,
  lerp,
  mapVertices,
  weldKey,
  type Mesh,
} from '../bodies/mesh';
import { sculptedBody, type IBodyRepairPlan } from '../bodies/sculpted';
import { encodeStl } from '../bodies/stlFile';
import { repairedBoardParts, repairSource } from '../bodyRepairs';
import { prepareSculpture, TRIANGLE_TARGETS } from '../convert';
import { readStl } from '../stl';
import { cube } from './bodyShapes.test-support';

const [[a, b, c], ...rest] = cube();
const m = lerp(a, b, 0.25);
// Three sides meet the split edge. Dropping the line face opens the box.
const split: Mesh = [[a, m, c], [m, b, c], [m, a, b], ...rest];
const profile = {
  forward: '+y' as const,
  waist: 50,
  height: 2,
  paint: [],
  rigid: true,
};
const plan = { splitEdges: ['ct-hull'] };

function fixture(mesh: Mesh, repair: IBodyRepairPlan, first = mesh.length) {
  const { bytes, sha256 } = encodeStl(mesh);
  const parts = [['ct-hull', first]];
  if (first < mesh.length) parts.push(['ct-trim', mesh.length - first]);
  const { repairs } = sculptedBody(
    { original: 'box.stl', sha256, parts },
    /^ll-/,
    [],
    repair,
  );
  return { raw: readStl(bytes), repairs: repairs! };
}

it('repairs the two unequal halves in place only for the selected part', async () => {
  const { raw, repairs } = fixture(split, plan);
  const untouched = {
    positions: raw.positions.slice(),
    indices: raw.indices.slice(),
  };
  const read = async (target: number, apply: boolean) => {
    const result = await prepareSculpture(
      raw,
      { ...profile, repairs: apply ? repairs : undefined },
      target,
    );
    return result.flatMap(fromIndexed);
  };
  for (const target of Object.values(TRIANGLE_TARGETS)) {
    const mesh = await read(target, true);
    expect(mesh).toHaveLength(split.length);
    expect(isSolid(mesh)).toBe(true);
    expect(check(mesh).volume).toBeCloseTo(8);
    expect(areaOf(mesh)).toBeCloseTo(areaOf(split));
    expect(check(await read(target, false)).open).toBe(3);
  }
  expect(raw).toEqual(untouched);
});

it.each([
  { restore: ['ct-typo'] },
  { lock: ['ct-typo'] },
  { splitEdges: ['ct-typo'] },
])('rejects a missing part in %j', (repair) => {
  expect(() => fixture(split, repair)).toThrow('ct-typo');
});

it('refuses to exchange faces across a paint boundary', async () => {
  const { raw, repairs } = fixture(split, plan, 3);
  await expect(
    prepareSculpture(raw, { ...profile, repairs }, TRIANGLE_TARGETS.studio),
  ).rejects.toThrow(/ct-hull/);
});

const invalidEdges: [string, Mesh][] = [
  [
    'missing',
    [
      ...split.slice(0, 3),
      ...rest.filter(
        (t) => ![a, b].every((p) => t.map(weldKey).includes(weldKey(p))),
      ),
    ],
  ],
  ['reversed', [[a, m, c], [m, b, c], [m, b, a], ...rest]],
  ['ambiguous', [...split, ...rest]],
  ['absent split', cube()],
];
it.each(invalidEdges)('refuses an unsafe edge (%s)', async (_, mesh) => {
  const { raw, repairs } = fixture(mesh, plan);
  await expect(
    prepareSculpture(raw, { ...profile, repairs }, TRIANGLE_TARGETS.studio),
  ).rejects.toThrow(/ct-hull/);
});

it('refuses to change part offsets with a base cut', async () => {
  const { raw, repairs } = fixture(split, plan);
  await expect(
    prepareSculpture(
      raw,
      { ...profile, repairs, baseTop: -2 },
      TRIANGLE_TARGETS.board,
    ),
  ).rejects.toThrow(/base treatment/);
});

it('restores only the damaged shell when one name spans interleaved solids', () => {
  const left = cube();
  const right = mapVertices(left, ([x, y, z]) => [x + 4, y, z]);
  const { raw, repairs } = fixture(
    left.flatMap((face, i) => [face, right[i]]),
    {},
  );
  const source = repairSource(raw, repairs);
  const shell = (offset: number) =>
    left.map((_, i) => {
      const start = 6 * i + offset;
      return [...raw.indices.subarray(start, start + 3)];
    });
  const first = shell(0);
  const second = shell(3).reverse();
  for (const damaged of [
    [],
    first.slice(1),
    first.map(([i, j, k]) => [i, k, j]),
  ]) {
    const reduced = Uint32Array.from([...second, ...damaged].flat());
    const parts = repairedBoardParts(source, reduced, new Set([1]));
    expect(parts).toEqual([
      { corners: Uint32Array.from(first.flat()), fixed: false },
      { corners: Uint32Array.from(second.flat()), fixed: true },
    ]);
  }
  expect(() =>
    repairedBoardParts(
      source,
      Uint32Array.of(first[0][0], ...second[0].slice(1)),
    ),
  ).toThrow(/shell/);
});

it('holds the first-pass head rim and restores a contact at its source shape', () => {
  const head = cube();
  const contact = mapVertices(head, ([x, y, z]) => [x + 4, y, z]);
  const { bytes, sha256 } = encodeStl([...head, ...contact]);
  const raw = readStl(bytes);
  const { repairs } = sculptedBody(
    {
      original: 'rim.stl',
      sha256,
      parts: [
        ['hd-rim', head.length],
        ['la-contact', contact.length],
      ],
    },
    /^ll-/,
    [],
    { lock: ['la-contact'] },
  );
  const source = repairSource(raw, repairs!);
  const n = head.length * 3;
  // Distinct, valid face orders make it visible which pass supplied each shell.
  const pass = Uint32Array.from([
    ...raw.indices.slice(3, n),
    ...raw.indices.slice(0, 3),
    ...raw.indices.slice(n + 3),
    ...raw.indices.slice(n, n + 3),
  ]);
  expect(repairedBoardParts(source, pass)).toEqual([
    { corners: pass.slice(0, n), fixed: true },
    { corners: raw.indices.slice(n), fixed: true },
  ]);
  expect(() =>
    repairSource({ ...raw, indices: raw.indices.slice(3) }, repairs!),
  ).toThrow(/source triangles/);
});

it('restores a closed shell with a surviving line face before compaction', () => {
  const { raw, repairs } = fixture(split, plan);
  const source = repairSource(raw, repairs);
  expect(check(fromIndexed(raw)).open).toBe(0);
  expect(source.indices).not.toEqual(raw.indices);
  expect(repairedBoardParts(source, raw.indices)).toEqual([
    { corners: source.indices, fixed: false },
  ]);
});
