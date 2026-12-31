/** From which population the screens call applicants rare. */
import { recruitsAreRare } from '../recruitShare';

it.each([
  [0, true],
  [3_749_999, true],
  [3_750_000, false],
  [7_300_000, false],
])('calls recruiting on %i people rare: %s', (population, rare) => {
  expect(recruitsAreRare(population, new Date('3025-06-15'))).toBe(rare);
});
