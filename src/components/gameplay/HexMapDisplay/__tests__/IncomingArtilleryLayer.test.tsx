/** The map marks the player's own shells, never an enemy's. */
import { render, screen } from '@testing-library/react';

import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';

import { withoutEnemyFireMissions } from '../../GameplayLayout.fogEvents';
import { IncomingArtilleryLayer } from '../IncomingArtilleryLayer';

const event = (
  type: GameEventType,
  actorId: string,
  payload: object,
  turn = 3,
) => ({ type, actorId, turn, payload }) as unknown as IGameEvent;

/** One indirect Arrow IV of the unit at the hex, landing in turn 5. */
const fires = (attackerId: string, q: number) => [
  event(GameEventType.HexAttackDeclared, attackerId, {
    attackerId,
    hex: { q, r: 0 },
    targetKind: 'artillery',
    weaponAttacks: [{ weaponId: 'arrow', landsTurn: 5 }],
  }),
  event(GameEventType.ArtilleryFired, attackerId, {
    attackerId,
    weaponId: 'arrow',
    landsTurn: 5,
  }),
];

const units = [
  { id: 'mine', side: GameSide.Player },
  { id: 'theirs', side: GameSide.Opponent },
] as unknown as Parameters<typeof withoutEnemyFireMissions>[1];

const draw = (events: readonly IGameEvent[]) =>
  render(
    <svg>
      <IncomingArtilleryLayer
        events={withoutEnemyFireMissions(events, units, GameSide.Player)}
      />
    </svg>,
  );

it('marks the hex of an own shell with the turn it lands', () => {
  draw([...fires('mine', 1), ...fires('theirs', 2)]);
  const mark = screen.getByRole('img', {
    name: 'Artillery lands on hex 1, 0 in turn 5',
  });
  expect(mark).toHaveTextContent('T5');
  // A line icon, not a black blob.
  expect(mark.querySelector('[data-icon-name]')).toHaveAttribute(
    'fill',
    'none',
  );
  expect(screen.queryByTestId('incoming-artillery-2,0')).toBeNull();
});

it('takes the mark away when the shell has landed', () => {
  draw([
    ...fires('mine', 1),
    event(
      GameEventType.HexAttackResolved,
      'mine',
      { attackerId: 'mine', weaponId: 'arrow', firedTurn: 3 },
      5,
    ),
  ]);
  expect(screen.queryByTestId('incoming-artillery-layer')).toBeNull();
});

it('leaves every other event of an enemy in the log', () => {
  const events = fires('theirs', 2);
  expect(withoutEnemyFireMissions(events, units, GameSide.Player)).toEqual([
    events[1],
  ]);
});
