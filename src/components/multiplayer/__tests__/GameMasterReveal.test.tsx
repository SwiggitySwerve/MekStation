/** The host who runs a battle sees everything and reveals what they choose. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay';
import type { TeamLayout } from '@/types/multiplayer/Lobby';

import {
  fogBattle,
  severalSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { GameEventType } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

/** The first two events, of a match that hides information. */
function hiddenOpening([
  created,
  ...rest
]: readonly IGameEvent[]): readonly IGameEvent[] {
  const { config } = created!.payload as IGameCreatedPayload;
  return [
    {
      ...created!,
      payload: {
        ...created!.payload,
        config: { ...config, fogOfWar: true },
      } as IGameEvent['payload'],
    },
    rest[0]!,
  ];
}

const OPENING = hiddenOpening(fogBattle());
const [created] = OPENING;

const sessionOf = (events: readonly IGameEvent[]): IGameSession =>
  hydrateGameSessionFromEvents(events[0]!.gameId, events);

function board(
  events: readonly IGameEvent[],
  {
    playerId = 'master',
    status = 'ready' as 'ready' | 'paused',
    layout = '2v2' as TeamLayout,
    spectator = true,
  } = {},
) {
  const onRevealUnit = jest.fn();
  const onSendGameIntent = jest.fn(() => true);
  const session = sessionOf(events);
  const element = (
    <NetworkedGameSurface
      mirrorSession={session}
      mirrorEvents={session.events}
      seats={defaultSeats(layout)}
      playerId={playerId}
      hostPlayerId="master"
      status={status}
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      onRevealUnit={onRevealUnit}
      fitViewport
      spectator={spectator}
    />
  );
  return { element, onRevealUnit, onSendGameIntent };
}

const openPanel = () =>
  fireEvent.click(screen.getByRole('button', { name: /Reveal or Correct/ }));

const row = (
  unitId: string,
  learner = unitId === 'red-1' ? 'player' : 'opponent',
) => within(screen.getByTestId(`reveal-${learner}-${unitId}`));

describe('the board of the game master', () => {
  it('hides nothing', () => {
    render(board(OPENING).element);
    for (const id of ['blue-1', 'blue-2', 'red-1', 'red-2'])
      expect(screen.getByTestId(`unit-token-${id}`)).toBeInTheDocument();
  });

  it('tells what each side knows and reveals the chosen step', () => {
    const { element, onRevealUnit } = board(OPENING);
    render(element);
    expect(screen.getByTestId('compact-details-action')).toHaveTextContent(
      'GM Tools',
    );
    openPanel();
    expect(screen.getByText('What Alpha Knows')).toBeInTheDocument();
    expect(row('red-1').getByText('Not Found')).toBeInTheDocument();
    fireEvent.click(
      row('red-1').getByRole('button', { name: 'Rough Condition' }),
    );
    expect(onRevealUnit.mock.calls).toEqual([
      ['red-1', 'identified', 'player'],
    ]);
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
    const known = row('red-1').getByText('Seen on Round').closest('summary');
    expect(known).toHaveTextContent(`Seen on Round ${turn}: Rough Condition`);
    expect(known!.querySelector('[data-icon-name="clock"]')).not.toBeNull();
    expect(
      row('red-1')
        .getAllByRole('button')
        .map(({ textContent }) => textContent),
    ).toEqual(['Position', 'Everything']);
    // The unit's own side is not the one that learned something.
    expect(row('blue-1').getByText('Not Found')).toBeInTheDocument();
  });

  it('tells one side of three, each with a list of its own', () => {
    const { element, onRevealUnit } = board(
      hiddenOpening(severalSidedBattle(3)),
      {
        layout: 'ffa-3',
      },
    );
    render(element);
    openPanel();
    for (const name of ['Alpha', 'Bravo', 'Charlie'])
      expect(screen.getByText(`What ${name} Knows`)).toBeInTheDocument();
    expect(row('red-1', 'side-3').getByText('Not Found')).toBeInTheDocument();
    fireEvent.click(
      row('red-1', 'side-3').getByRole('button', { name: 'Position' }),
    );
    expect(onRevealUnit.mock.calls).toEqual([['red-1', 'contact', 'side-3']]);
  });
});

it('offers the watching host of an open battle its corrections', async () => {
  const open = fogBattle().slice(0, 2);
  const { rerender } = render(board(open).element);
  const button = () =>
    screen.queryByRole('button', { name: /Correct a Value/ });
  expect(button()).toHaveAccessibleName(/Correct a Value.*GM Tools/);
  fireEvent.click(button()!);
  fireEvent.click(screen.getByRole('button', { name: 'Correct a Value' }));
  expect(await screen.findByLabelText('Correction')).toBeInTheDocument();
  rerender(board(open, { playerId: 'somebody' }).element);
  expect(button()).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Correction')).not.toBeInTheDocument();
});

describe('the corrections of the game master in a hidden battle', () => {
  const openForm = async (): Promise<void> => {
    openPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Correct a Value' }));
    await screen.findByLabelText('Correction');
  };
  const pick = (label: string, value: string): void => {
    const field = screen.getByLabelText(label);
    if (field.tagName === 'INPUT') {
      fireEvent.change(field, { target: { value } });
      return;
    }
    fireEvent.click(field);
    const option = within(
      screen.getByRole('group', { name: label + ' choices' }),
    )
      .getAllByRole('button')
      .find((button) => button.getAttribute('value') === value);
    if (!option) throw new Error('Missing choice ' + value);
    fireEvent.click(option);
  };
  const correct = () => screen.getByRole('button', { name: 'Correct' });
  const status = () => screen.getByTestId('gm-correction-status');
  const ENDS = /This ends the battle/;

  /** The opening with these units gone from the board. */
  const without = (...unitIds: readonly string[]): readonly IGameEvent[] =>
    unitIds.reduce<readonly IGameEvent[]>(
      (events, unitId) => [
        ...events,
        createGmCorrectionAppliedEvent(sessionOf(events), {
          family: 'rescue',
          unitId,
        }),
      ],
      OPENING,
    );

  it('sends a value and does not say that everybody sees it', async () => {
    const { element, onSendGameIntent } = board(OPENING);
    const { rerender } = render(element);
    await openForm();
    pick('Correction', 'gm.set-heat-ammo');
    pick('Unit', 'red-1');
    pick('Heat', '9');
    fireEvent.click(correct());
    expect(onSendGameIntent).toHaveBeenCalledTimes(1);
    const heat = { family: 'heat', unitId: 'red-1', heat: 9 } as const;
    const event = createGmCorrectionAppliedEvent(sessionOf(OPENING), heat);
    rerender(board([...OPENING, event]).element);
    expect(status()).toHaveTextContent(
      'Corrected. Each side is told only what it may know.',
    );
  });

  it('says beforehand that every side is told of the initiative', async () => {
    render(board(OPENING).element);
    await openForm();
    const note = 'Every side is told this at once.';
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    pick('Correction', 'gm.set-initiative');
    expect(screen.getByText(note)).toBeInTheDocument();
    pick('Correction', 'gm.set-objective');
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('warns of a rescue only when it ends the battle', async () => {
    const { rerender } = render(board(OPENING).element);
    await openForm();
    pick('Correction', 'gm.set-lifecycle');
    pick('Unit', 'red-1');
    expect(correct()).toBeEnabled();
    expect(screen.queryByText(ENDS)).not.toBeInTheDocument();
    rerender(board(without('red-2')).element);
    expect(screen.getByText(ENDS)).toHaveTextContent(
      'Everybody then sees everything that was hidden.',
    );
    pick('Unit', 'blue-1');
    expect(screen.queryByText(ENDS)).not.toBeInTheDocument();
  });

  it('counts every side of three', async () => {
    const three = hiddenOpening(severalSidedBattle(3));
    render(board(three, { layout: 'ffa-3' }).element);
    await openForm();
    pick('Correction', 'gm.set-lifecycle');
    for (const id of Object.keys(sessionOf(three).currentState.units)) {
      pick('Unit', id);
      expect(screen.queryByText(ENDS)).not.toBeInTheDocument();
    }
  });

  it('goes away when the host plays, and is never there for a watcher', async () => {
    const { rerender } = render(board(OPENING).element);
    await openForm();
    expect(screen.getByLabelText('Correction')).toBeInTheDocument();
    rerender(board(OPENING, { spectator: false }).element);
    expect(screen.queryByLabelText('Correction')).not.toBeInTheDocument();
    rerender(board(OPENING, { playerId: 'somebody' }).element);
    expect(
      screen.queryByRole('button', { name: 'Correct a Value' }),
    ).not.toBeInTheDocument();
  });
});
