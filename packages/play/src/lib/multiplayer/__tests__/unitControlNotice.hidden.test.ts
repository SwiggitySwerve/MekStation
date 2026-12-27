/** In a hidden battle the change names no unit of the other side. */
import type {
  IGameSession,
  IUnitControlChangedPayload,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { unitControlMessages } from '../unitControlNotice';

const seats = defaultSeats('1v1').map((seat, index) => ({
  ...seat,
  occupant: { playerId: `pid_${index}`, displayName: ['Dana', 'Cal'][index] },
}));

const change = (
  controllerPlayerId: string,
  reason: IUnitControlChangedPayload['reason'],
) => ({
  type: GameEventType.UnitControlChanged,
  payload: { ownerPlayerId: 'pid_1', controllerPlayerId, reason },
});

const read = (...events: readonly ReturnType<typeof change>[]) =>
  unitControlMessages({
    session: {
      currentState: { units: {}, fogView: {} },
      events,
    } as unknown as IGameSession,
    owners: new Map(),
    seats,
    playerId: 'pid_0',
    hostPlayerId: 'pid_0',
    unitName: () => 'a unit',
  }).map(({ text }) => text);

it('says who plays for the other side, until they are back', () => {
  const given = change('computer', 'given-to-computer');
  expect(read(given)).toEqual([
    'The computer plays for Cal. Cal regains control next phase after returning.',
  ]);
  expect(read(given, change('pid_1', 'owner-returned'))).toEqual([]);
});
