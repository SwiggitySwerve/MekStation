import {
  countMapMarks,
  readMapMark,
  removeMapMark,
  saveMapMark,
} from '../mapMarks';

const KEY = 'mekstation.sandbox.marks';

beforeEach(() => localStorage.clear());

it('brings a mark back by its recipe text', () => {
  saveMapMark({ recipe: 'mekmap1-a', mark: 'bad', note: 'all woods' });
  saveMapMark({ recipe: 'mekmap1-b', mark: 'good' });

  expect(readMapMark('mekmap1-a')).toEqual({
    recipe: 'mekmap1-a',
    mark: 'bad',
    note: 'all woods',
  });
  expect(readMapMark('mekmap1-b')?.mark).toBe('good');
  expect(readMapMark('mekmap1-c')).toBeUndefined();
});

it('keeps one mark for a map, and none after it is taken away', () => {
  saveMapMark({ recipe: 'x', mark: 'bad' });
  saveMapMark({ recipe: 'x', mark: 'good' });
  expect(readMapMark('x')?.mark).toBe('good');
  expect(JSON.parse(localStorage.getItem(KEY)!)).toHaveLength(1);

  removeMapMark('x');
  expect(readMapMark('x')).toBeUndefined();
});

it('keeps the newest 500: the 501st pushes out the oldest', () => {
  for (let i = 0; i < 500; i++) saveMapMark({ recipe: `m${i}`, mark: 'good' });
  expect(readMapMark('m0')).toBeDefined();
  // Marked again, so it is no longer the oldest.
  saveMapMark({ recipe: 'm0', mark: 'bad' });
  saveMapMark({ recipe: 'm500', mark: 'good' });

  expect(readMapMark('m1')).toBeUndefined();
  expect(readMapMark('m0')?.mark).toBe('bad');
  expect(readMapMark('m500')).toBeDefined();
});

it.each([
  ['not JSON', '{'],
  ['another shape', '{"recipe":"x"}'],
  ['a mark of another word', '[{"recipe":"x","mark":"fine"}]'],
  [
    'a note over 200 letters',
    `[{"recipe":"x","mark":"good","note":"${'a'.repeat(201)}"}]`,
  ],
])('reads %s as no marks', (_what, stored) => {
  localStorage.setItem(KEY, stored);
  expect(readMapMark('x')).toBeUndefined();
});

it('does without storage that cannot be read or written', () => {
  const read = jest
    .spyOn(Storage.prototype, 'getItem')
    .mockImplementation(() => {
      throw new Error('blocked');
    });
  const write = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('full');
    });
  expect(() => saveMapMark({ recipe: 'x', mark: 'good' })).not.toThrow();
  expect(readMapMark('x')).toBeUndefined();
  read.mockRestore();
  write.mockRestore();
});

it('counts the rated maps', () => {
  expect(countMapMarks()).toBe(0);
  saveMapMark({ recipe: 'a', mark: 'good' });
  saveMapMark({ recipe: 'b', mark: 'bad' });
  saveMapMark({ recipe: 'a', mark: 'bad' });
  expect(countMapMarks()).toBe(2);
});

it('says whether a mark was saved or taken away', () => {
  expect(saveMapMark({ recipe: 'a', mark: 'good' })).toBe(true);
  const write = jest
    .spyOn(Storage.prototype, 'setItem')
    .mockImplementation(() => {
      throw new Error('full');
    });
  expect(saveMapMark({ recipe: 'b', mark: 'good' })).toBe(false);
  expect(removeMapMark('a')).toBe(false);
  write.mockRestore();
  expect(removeMapMark('a')).toBe(true);
  expect(countMapMarks()).toBe(0);
});
