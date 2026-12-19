import type { IMountRecipe } from '../mounts/contract';

/**
 * Shell enumeration and removal selectors on a synthetic print.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { stripSource } from '../mounts/assemble';
import { BODY_DIRECTORY, readBodyRecipe } from '../mounts/bodies';
import { enumerateShells, type ILoadedSource } from '../mounts/source';

// Four disconnected triangles, the last two sharing an edge: three shells.
const positions = Float32Array.from([
  0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 2, 9, 9, 9, 10, 9, 9, 9,
  10, 9, 10, 10, 11,
]);
const indices = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 9, 8]);
const sha = 'a'.repeat(64);

function synthetic(): ILoadedSource {
  return {
    modelId: 'synthetic',
    sha256: sha,
    positions,
    indices,
    shells: enumerateShells(positions, indices),
    recipe: undefined as never,
    model: undefined as never,
    tonnage: 20,
    treatment: {
      forward: '-y',
      waist: 50,
      height: 50,
      paint: [],
      pivot: [0, 0],
    },
  };
}

function recipe(
  change: (body: Record<string, unknown>) => void = () => {},
): IMountRecipe {
  const r = JSON.parse(
    JSON.stringify(readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json')),
  );
  r.body.source = { ...r.body.source, sha256: sha, shells: 3, triangles: 4 };
  r.body.remove = [{ shell: 2, triangles: 2, last: true }];
  r.body.supports = [{ shell: 1, triangles: 1 }];
  change(r.body);
  return r;
}

it('enumerates shells in first-triangle order with bounds', () => {
  expect(enumerateShells(positions, indices)).toEqual([
    { id: 0, triangles: [0], lo: [0, 0, 0], hi: [1, 1, 0] },
    { id: 1, triangles: [1], lo: [5, 0, 0], hi: [6, 1, 2] },
    { id: 2, triangles: [2, 3], lo: [9, 9, 9], hi: [10, 10, 11] },
  ]);
});

it('removes only the selected shell', () => {
  expect([...stripSource(recipe(), synthetic())]).toEqual([0, 1, 2, 3, 4, 5]);
});

it('rejects a changed source hash', () => {
  expect(() =>
    stripSource(
      recipe((b) => ((b.source as { sha256: string }).sha256 = 'b'.repeat(64))),
      synthetic(),
    ),
  ).toThrow('Changed source hash');
});

it('rejects a changed shell count', () => {
  expect(() =>
    stripSource(
      recipe((b) => ((b.source as { shells: number }).shells = 4)),
      synthetic(),
    ),
  ).toThrow('Source shell layout changed');
});

it('rejects a changed triangle count for a removed or supporting shell', () => {
  expect(() =>
    stripSource(
      recipe((b) => (b.remove = [{ shell: 2, triangles: 3 }])),
      synthetic(),
    ),
  ).toThrow('Shell 2 triangles changed');
  expect(() =>
    stripSource(
      recipe((b) => (b.supports = [{ shell: 1, triangles: 2 }])),
      synthetic(),
    ),
  ).toThrow('Shell 1 triangles changed');
  expect(() =>
    stripSource(
      recipe((b) => ((b.source as { triangles: number }).triangles = 5)),
      synthetic(),
    ),
  ).toThrow('Source triangle count changed');
});

it('rejects a selector marked last that is not the final part', () => {
  expect(() =>
    stripSource(
      recipe((b) => (b.remove = [{ shell: 0, triangles: 1, last: true }])),
      synthetic(),
    ),
  ).toThrow('Shell 0 is not the final part of the print');
});

it('never removes triangles from the fixed lower part of an assembly', () => {
  const s = {
    ...synthetic(),
    treatment: { ...synthetic().treatment, baseTriangles: 3 },
  };
  expect(() =>
    stripSource(
      recipe((b) => (b.remove = [{ shell: 1, triangles: 1 }])),
      s,
    ),
  ).toThrow('Removal would change the fixed lower part');
});
