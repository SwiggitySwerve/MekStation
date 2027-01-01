import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { goalDistance } from '../AIMissionGoal';

it.each([
  ['north', 12],
  ['south', 26],
] as const)('counts the rows to the %s edge of Long', (edge, rows) => {
  const goal = { edge, size: RECTANGLE_SIZES.long };
  expect(goalDistance(goal, { q: 9, r: -7 })).toBe(rows);
});
