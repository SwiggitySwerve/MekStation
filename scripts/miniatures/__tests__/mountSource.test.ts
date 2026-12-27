import type { IMountRecipe } from '../mounts/contract';

/**
 * Shell enumeration and removal selectors on a synthetic print.
 */
import { stripSource } from '../mounts/assemble';
import { BODY_DIRECTORY, readBodyRecipe } from '../mounts/bodies';
import { enumerateShells } from '../mounts/source';
import { onSynthetic, synthetic } from './mountSynthetic.test-support';

function recipe(
  change: (body: IMountRecipe['body']) => void = () => {},
): IMountRecipe {
  const r = onSynthetic(readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json'));
  change(r.body);
  return r;
}

it('enumerates shells in first-triangle order with bounds', () => {
  const { positions, indices } = synthetic();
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
      recipe((b) => (b.source.sha256 = 'b'.repeat(64))),
      synthetic(),
    ),
  ).toThrow('Changed source hash');
});

it('rejects a changed shell count', () => {
  expect(() =>
    stripSource(
      recipe((b) => (b.source.shells = 4)),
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
      recipe((b) => (b.source.triangles = 5)),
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
  const base = synthetic();
  const s = { ...base, treatment: { ...base.treatment, baseTriangles: 3 } };
  expect(() =>
    stripSource(
      recipe((b) => (b.remove = [{ shell: 1, triangles: 1 }])),
      s,
    ),
  ).toThrow('Removal would change the fixed lower part');
});
