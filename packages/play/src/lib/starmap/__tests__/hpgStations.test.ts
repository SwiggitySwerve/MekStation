/** HPG stations of the committed map, and the planet panel's row for them. */
import { planetFactLines } from '../planetFactLines';
import { loadStarMap, starMap } from '../starMap';

const on = (date: string): Date => new Date(`${date}T00:00:00.000Z`);
const BEFORE = on('3132-08-06');
const BLACKOUT = on('3132-08-07');

beforeAll(loadStarMap);

it('takes 1,820 worlds’ stations away on 7 August 3132', () => {
  const map = starMap();
  // Every system, discovered or not. The source names the day for 1,835
  // worlds; 15 of them had no station before it either.
  const dark = map
    .systemsOn(BLACKOUT)
    .filter(
      ({ id }) =>
        map.hpgOn(id, BEFORE).planet !== 'none' &&
        map.hpgOn(id, BLACKOUT).planet === 'none',
    );
  expect(dark).toHaveLength(1820);
});

it('knows a world’s station before the blackout and after it', () => {
  expect(starMap().hpgOn('terra', BEFORE)).toEqual({
    planet: 'A',
    system: 'A',
    published: true,
  });
  expect(starMap().hpgOn('terra', BLACKOUT)).toEqual({
    planet: 'none',
    system: 'none',
    published: true,
  });
  // Northwind keeps its station.
  expect(starMap().hpgOn('northwind', BLACKOUT).planet).toBe('B');
});

it('says none, unpublished, where the source names no station', () => {
  expect(starMap().hpgOn('black-brian', BEFORE)).toEqual({
    planet: 'none',
    system: 'none',
    published: false,
  });
  // A bare value is not from a book (Aalzorg).
  expect(starMap().hpgOn('aalzorg', on('2700-01-01'))).toEqual({
    planet: 'B',
    system: 'B',
    published: false,
  });
});

it.each([
  ['3132-08-06', 'Class A'],
  ['3132-08-07', 'None'],
])('rows the station of Terra on %s as %s', (day, text) => {
  const date = on(day);
  const rows = planetFactLines(
    starMap().planetOn('terra', date),
    { atmosphere: 'standard' },
    starMap().hpgOn('terra', date),
  );
  expect(rows.at(-1)).toEqual({
    label: 'HPG Station',
    text,
    unpublished: false,
  });
});

it('marks a station no book publishes', () => {
  const rows = planetFactLines(
    {},
    { atmosphere: 'standard' },
    { planet: 'B', system: 'B', published: false },
  );
  expect(rows.at(-1)).toEqual({
    label: 'HPG Station',
    text: 'Class B',
    unpublished: true,
  });
});
