import { oneSeatPerPlayer } from '../playerLabel';

const seat = (slotId: string, side: string, playerId?: string) => ({
  slotId,
  side,
  occupant: playerId ? { playerId, displayName: playerId } : null,
});

it('names a player with several units once, friends at two sides twice', () => {
  const seats = [
    seat('alpha-1', 'Alpha', 'dana'),
    seat('alpha-2', 'Alpha', 'dana'),
    seat('alpha-3', 'Alpha', 'bea'),
    seat('bravo-1', 'Bravo', 'dana'),
    seat('bravo-2', 'Bravo'),
    seat('bravo-3', 'Bravo'),
  ];
  expect(oneSeatPerPlayer(seats).map(({ slotId }) => slotId)).toEqual([
    'alpha-1',
    'alpha-3',
    'bravo-1',
    'bravo-2',
    'bravo-3',
  ]);
});
