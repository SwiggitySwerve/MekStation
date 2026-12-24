/** The host GM's value corrections on the hosted battle surface. */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IGameEvent } from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

const unit = (id: string, name: string, side: GameSide) => ({
  id,
  name,
  side,
  unitRef: 'atlas-as7-d',
  pilotRef: 'pilot',
  gunnery: 4,
  piloting: 5,
});

function battle() {
  const started = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        unit('player-1', 'Atlas', GameSide.Player),
        unit('opponent-1', 'Marauder', GameSide.Opponent),
      ],
      { id: 'match-correction', createdAt: '2026-09-02T00:00:00.000Z' },
    ),
    GameSide.Player,
  );
  return advancePhase(rollInitiative(started, GameSide.Player));
}

const seat = (
  slotId: string,
  side: IMatchSeat['side'],
  playerId: string,
): IMatchSeat => ({
  slotId,
  side,
  seatNumber: 1,
  occupant: { playerId, displayName: playerId },
  kind: 'human',
  ready: true,
});

const SEATS = [
  seat('alpha-1', 'Alpha', 'pid_host'),
  seat('bravo-1', 'Bravo', 'pid_guest'),
];

const onSendGameIntent = jest.fn(() => true);

function surface(
  events: readonly IGameEvent[],
  overrides: { playerId?: string; status?: 'ready' | 'paused' } = {},
) {
  return (
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(events)}
      mirrorEvents={events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      {...overrides}
    />
  );
}

beforeEach(() => onSendGameIntent.mockClear());

it('sends the value the host entered for a unit of the other side', async () => {
  const user = userEvent.setup();
  const session = battle();
  const { rerender } = render(surface(session.events));
  await user.click(screen.getByText('Correct a Value'));
  await user.selectOptions(screen.getByLabelText('Correction'), 'Heat or Ammo');
  await user.selectOptions(screen.getByLabelText('Unit'), 'opponent-1');
  const apply = screen.getByRole('button', { name: 'Correct' });
  const status = screen.getByTestId('gm-correction-status');
  expect(apply).toBeDisabled();

  const heat = screen.getByLabelText('Heat');
  await user.clear(heat);
  await user.type(heat, '9');
  await user.click(apply);

  const correction = { family: 'heat', unitId: 'opponent-1', heat: 9 } as const;
  expect(onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
    kind: 'GmCorrection',
    correction,
  });

  const corrected = appendEvent(
    session,
    createGmCorrectionAppliedEvent(session, correction),
  );
  rerender(surface(corrected.events));
  expect(status).toHaveTextContent(
    'Corrected. Every player sees the new value.',
  );
  expect(apply).toBeDisabled();
});

it('says why the battle does not take a value', async () => {
  const user = userEvent.setup();
  render(surface(battle().events));
  await user.click(screen.getByText('Correct a Value'));
  await user.selectOptions(
    screen.getByLabelText('Correction'),
    'Position and Facing',
  );
  const column = screen.getByLabelText('Hex q');
  await user.clear(column);
  await user.type(column, '40');
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'is not on the map',
  );
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
});

it('offers no correction to another player, and sends none while paused', async () => {
  const { events } = battle();
  const { rerender } = render(surface(events, { playerId: 'pid_guest' }));
  expect(screen.queryByText('Correct a Value')).not.toBeInTheDocument();
  rerender(surface(events, { status: 'paused' }));
  await userEvent.click(screen.getByText('Correct a Value'));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'The battle is paused.',
  );
});
