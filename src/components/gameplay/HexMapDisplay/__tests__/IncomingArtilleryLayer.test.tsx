/** The map marks the player's own shells, never an enemy's. */
import { render, screen } from '@testing-library/react';

import { GameEventType, GameSide, type IGameEvent } from '@/types/gameplay';

import { withoutEnemySecrets } from '../../GameplayLayout.fogEvents';
import { IncomingArtilleryLayer } from '../IncomingArtilleryLayer';

const event = (
  type: GameEventType,
  actorId: string,
  payload: object,
  turn = 3,
) => ({ type, actorId, turn, payload }) as unknown as IGameEvent;

/** One indirect Arrow IV of the unit at the hex, landing in round 5. */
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
] as unknown as Parameters<typeof withoutEnemySecrets>[1];

const draw = (events: readonly IGameEvent[]) =>
  render(
    <svg>
      <IncomingArtilleryLayer
        events={withoutEnemySecrets(events, units, GameSide.Player)}
      />
    </svg>,
  );

it('marks the hex of an own shell with the round it lands', () => {
  draw([...fires('mine', 1), ...fires('theirs', 2)]);
  const mark = screen.getByRole('img', {
    name: 'Artillery lands on hex 1, 0 in round 5',
  });
  expect(mark).toHaveTextContent('R5');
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
  expect(withoutEnemySecrets(events, units, GameSide.Player)).toEqual([
    events[1],
  ]);
});

it('keeps nothing of an enemy back once the battle is over', () => {
  const events = [
    ...fires('theirs', 2),
    event(GameEventType.GameEnded, 'mine', {}),
  ];
  expect(withoutEnemySecrets(events, units, GameSide.Player)).toEqual(events);
});

it("leaves an enemy's demolition orders out of the log, and no others", () => {
  const order = (unitId: string, name: string) =>
    event(GameEventType.UnitOrderGiven, unitId, { unitId, order: name });
  const kept = [
    order('mine', 'lay-charges'),
    order('mine', 'detonate-charges'),
    order('theirs', 'shut-down'),
  ];
  expect(
    withoutEnemySecrets(
      [
        ...kept,
        order('theirs', 'lay-charges'),
        order('theirs', 'set-charges'),
        order('theirs', 'detonate-charges'),
      ],
      units,
      GameSide.Player,
    ),
  ).toEqual(kept);
});

it("leaves an enemy's find of hidden mines out of the log, not one's own", () => {
  const find = (detectingSide: GameSide) =>
    event(GameEventType.MinefieldChanged, 'probe', {
      operation: 'detect',
      reason: 'detection',
      hex: { q: 1, r: 2 },
      minefield: { damagePerLeg: 0, hidden: true },
      detectingSide,
    });
  const events = [find(GameSide.Player), find(GameSide.Opponent)];
  expect(withoutEnemySecrets(events, units, GameSide.Player)).toEqual([
    events[0],
  ]);
  const own = events.slice(0, 1);
  expect(withoutEnemySecrets(own, units, GameSide.Player)).toEqual(own);
});
