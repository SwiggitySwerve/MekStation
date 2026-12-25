/**
 * The shelf of designs shared through the home door.
 *
 * @jest-environment node
 */
import { createDesignShelf } from '../homeDoorDesigns';

const design = (unitId: string, text = 'chassis:Archer\n') => ({
  unitId,
  version: 1,
  name: `Archer ${unitId}`,
  filename: `Archer ${unitId}.mtf`,
  text,
});

it('gives nothing for a token it did not make', () => {
  const shelf = createDesignShelf();
  const token = shelf.put(design('a'))!;
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(shelf.take('')).toBeUndefined();
  expect(shelf.take(token.slice(0, -1))).toBeUndefined();
  expect(shelf.take('__proto__')).toBeUndefined();
  expect(shelf.take(token)).toEqual(design('a'));
});

it('keeps the link of a design shared again and takes its new text', () => {
  const shelf = createDesignShelf();
  const token = shelf.put(design('a'));
  expect(shelf.put(design('a', 'newer'))).toBe(token);
  expect(shelf.take(token!)?.text).toBe('newer');
  expect(shelf.list()).toEqual([
    { unitId: 'a', version: 1, name: 'Archer a', token },
  ]);
});

it('keeps the text as it was shared', () => {
  const shelf = createDesignShelf();
  const shared = design('a', 'as shared');
  const token = shelf.put(shared)!;
  shared.text = 'edited later';
  expect(shelf.take(token)?.text).toBe('as shared');
});

it('refuses the 51st design but still refreshes a shared one', () => {
  const shelf = createDesignShelf();
  const tokens = Array.from({ length: 50 }, (_, i) =>
    shelf.put(design(`${i}`)),
  );
  expect(new Set(tokens).size).toBe(50);
  expect(shelf.put(design('50'))).toBeUndefined();
  expect(shelf.list()).toHaveLength(50);
  expect(shelf.put(design('0', 'newer'))).toBe(tokens[0]);
});

it('ends the link of a removed design', () => {
  const shelf = createDesignShelf();
  const token = shelf.put(design('a'))!;
  shelf.remove('a');
  shelf.remove('never shared');
  expect(shelf.take(token)).toBeUndefined();
  expect(shelf.list()).toEqual([]);
  expect(shelf.put(design('a'))).not.toBe(token);
});
