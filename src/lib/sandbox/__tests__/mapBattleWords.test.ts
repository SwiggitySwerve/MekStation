import { battleWords } from '../mapBattleWords';

const result = (southWins: number, northWins: number, more: object = {}) => ({
  recipe: 'mekmap1-a',
  battles: southWins + northWins,
  southWins,
  northWins,
  draws: 0,
  stopped: 0,
  medianTurns: 11,
  yourWins: southWins,
  enemyWins: northWins,
  ...more,
});
const last = (south: number, north: number) =>
  battleWords(result(south, north), false).at(-1);

it('says how each end did, and the middle length', () => {
  expect(
    battleWords(result(54, 43, { draws: 3, battles: 100 }), false),
  ).toEqual([
    'South won 54, north 43, 3 drawn. Median 11 turns.',
    'No clear side.',
  ]);
});

it('names an end from 60% of the decided battles on, never below', () => {
  expect(last(599, 401)).toBe('No clear side.');
  expect(last(600, 400)).toBe(
    'South may have the better end (60%). With 1000 battles about 3 points are chance.',
  );
  expect(last(38, 62)).toBe(
    'North may have the better end (62%). With 100 battles about 10 points are chance.',
  );
  // Too few decided battles name no end.
  expect(last(40, 0)).toBe('No clear side.');
  expect(last(60, 0)).toContain('South may have the better end (100%).');
});

it('counts wins by force where the sides differ', () => {
  expect(
    battleWords(result(50, 50, { yourWins: 96, enemyWins: 4 }), true),
  ).toContain('Your units won 96, enemy units 4.');
});

it('says how many battles stopped with an error', () => {
  expect(
    battleWords(result(50, 48, { battles: 100, stopped: 2 }), false),
  ).toContain('2 of 100 battles stopped with an error.');
});

it('names the ends of a long map as it lies on the screen', () => {
  const long = { radius: 19, halfWidth: 11 };
  expect(battleWords(result(54, 43, { draws: 3 }), false, long)[0]).toBe(
    'West won 54, east 43, 3 drawn. Median 11 turns.',
  );
  expect(battleWords(result(62, 38), false, long).at(-1)).toContain(
    'West may have the better end (62%).',
  );
  expect(battleWords(result(38, 62), false, long).at(-1)).toContain(
    'East may have the better end (62%).',
  );
});
