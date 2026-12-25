/** The host who runs a battle sees everything and reveals what they choose. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IGameEvent, IGameSession } from '@/types/gameplay';

import { fogBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

const [created, ...rest] = fogBattle();
const OPENING: readonly IGameEvent[] = [
  {
    ...created!,
    payload: {
      ...created!.payload,
      config: {
        ...(created!.payload as { readonly config: object }).config,
        fogOfWar: true,
      },
    } as IGameEvent['payload'],
  },
  rest[0]!,
];

const sessionOf = (events: readonly IGameEvent[]): IGameSession =>
  hydrateGameSessionFromEvents(created!.gameId, events);

function board(
  events: readonly IGameEvent[],
  { playerId = 'master', status = 'ready' as 'ready' | 'paused' } = {},
) {
  const onRevealUnit = jest.fn();
  const session = sessionOf(events);
  const element = (
    <NetworkedGameSurface
      mirrorSession={session}
      mirrorEvents={session.events}
      seats={defaultSeats('2v2')}
      playerId={playerId}
      hostPlayerId="master"
      status={status}
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      onRevealUnit={onRevealUnit}
      fitViewport
      spectator
    />
  );
  return { element, onRevealUnit };
}

const openPanel = () =>
  fireEvent.click(screen.getByRole('button', { name: /Reveal Units/ }));

const row = (unitId: string) => within(screen.getByTestId(`reveal-${unitId}`));

describe('the board of the game master', () => {
  it('hides nothing', () => {
    render(board(OPENING).element);
    for (const id of ['blue-1', 'blue-2', 'red-1', 'red-2'])
      expect(screen.getByTestId(`unit-token-${id}`)).toBeInTheDocument();
  });

  it('tells what each side knows and reveals the chosen step', () => {
    const { element, onRevealUnit } = board(OPENING);
    render(element);
    openPanel();
    expect(screen.getByText('What Alpha Knows')).toBeInTheDocument();
    expect(row('red-1').getByText('Not Found')).toBeInTheDocument();
    fireEvent.click(
      row('red-1').getByRole('button', { name: 'Rough Condition' }),
    );
    expect(onRevealUnit.mock.calls).toEqual([['red-1', 'identified']]);
  });

  it('offers only what is still news to the side', () => {
    const { turn, phase } = sessionOf(OPENING).currentState;
    const told = createUnitRevealedEvent(
      created!.gameId,
      OPENING.length,
      turn,
      phase,
      { unitId: 'red-1', detail: 'identified' },
    );
    expect(told.type).toBe(GameEventType.UnitRevealed);
    render(board([...OPENING, told]).element);
    openPanel();
    const known = row('red-1').getByText('Seen on Turn').closest('summary');
    expect(known).toHaveTextContent(`Seen on Turn ${turn}: Rough Condition`);
    expect(known!.querySelector('[data-icon-name="clock"]')).not.toBeNull();
    expect(
      row('red-1')
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['Position', 'Everything']);
    // The unit's own side is not the one that learned something.
    expect(row('blue-1').getByText('Not Found')).toBeInTheDocument();
  });
});
