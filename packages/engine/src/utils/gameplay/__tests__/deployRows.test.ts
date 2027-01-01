import { hexagonOf } from '../boardShape';
import { startRowOf } from '../deployRows';

describe('startRowOf', () => {
  it.each([
    [3, 3, -3],
    [5, 5, -5],
    [8, 5, -5],
    [17, 5, -5],
  ])(
    'on radius %i starts the player on row %i and the opponent on row %i',
    (radius, player, opponent) => {
      expect(startRowOf('player', hexagonOf(radius))).toBe(player);
      expect(startRowOf('opponent', hexagonOf(radius))).toBe(opponent);
    },
  );

  it('gives 0, not -0, on a board of one hex', () => {
    expect(startRowOf('opponent', hexagonOf(0))).toBe(0);
  });
});
