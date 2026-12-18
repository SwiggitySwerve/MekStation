/**
 * Hosted move order at phone width: a readable mode select whose caret
 * never overlaps the value, a compact six-button facing dial once a hex is
 * planned, the route group on its own row, and short visible labels that
 * keep full accessible names and 44px targets.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/specs/mobile-interaction-patterns/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import { useNativeDialogStub } from './nativeDialog.test-support';

function sequencedMovement(): IGameSession {
  const setup = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    {
      sequencedTurns: true,
      id: 'compact-row-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(setup, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

function renderBar(selectedHex: { q: number; r: number } | null) {
  const session = sequencedMovement();
  const onSendIntent = jest.fn();
  render(
    <NetworkedActionBar
      session={session}
      ownership={{
        localSide: GameSide.Player,
        activeSide: GameSide.Player,
        canAct: true,
        waitingForOpponent: false,
      }}
      selectedUnitId={getActivePhaseUnitId(session)}
      selectedHex={selectedHex}
      targetUnitId={null}
      paused={false}
      onSendIntent={onSendIntent}
    />,
  );
  return onSendIntent;
}

const classes = (el: Element) => el.className.split(/\s+/);

const FACINGS = ['N', 'NE', 'SE', 'S', 'SW', 'NW'] as const;

describe('hosted move order: compact phone row', () => {
  useNativeDialogStub();

  it('reserves caret room so the Movement mode value stays readable', () => {
    renderBar(null);
    const select = screen.getByRole('combobox', { name: 'Movement mode' });
    const cls = classes(select);
    // The native caret is replaced by a positioned one inside reserved
    // right padding, and the select may not shrink below its value.
    expect(cls).toContain('appearance-none');
    expect(cls).toContain('pr-7');
    expect(cls).not.toContain('min-w-0');
    expect(cls.some((c) => /^w-\[/.test(c))).toBe(true);
    expect(cls).toContain('min-h-11');
  });

  it('draws exactly one caret on the Movement mode select', () => {
    renderBar(null);
    const select = screen.getByRole('combobox', { name: 'Movement mode' });
    // The global select rule paints a background caret; the order select
    // clears it so only its own positioned caret shows.
    expect(classes(select)).toContain('bg-none');
    expect(select.parentElement!.querySelectorAll('svg')).toHaveLength(1);
  });

  it('offers no facing control before a destination hex is planned', () => {
    renderBar(null);
    expect(
      screen.queryByRole('group', { name: 'Facing direction' }),
    ).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Final facing' })).toBeNull();
    for (const name of FACINGS)
      expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('offers six live compact facing buttons once a hex is planned', () => {
    renderBar({ q: 0, r: 1 });
    expect(screen.queryByRole('combobox', { name: 'Final facing' })).toBeNull();
    const dial = screen.getByRole('group', { name: 'Facing direction' });
    const buttons = within(dial).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      ...FACINGS,
    ]);
    for (const button of buttons) {
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute('aria-describedby');
    }
    // Exactly one facing is the drafted one.
    expect(
      buttons.filter((b) => b.getAttribute('aria-pressed') === 'true'),
    ).toHaveLength(1);
  });

  it('declares the move with the facing picked on the dial', () => {
    const send = renderBar({ q: 0, r: 1 });
    const dial = screen.getByRole('group', { name: 'Facing direction' });
    fireEvent.click(within(dial).getByRole('button', { name: 'SW' }));
    expect(within(dial).getByRole('button', { name: 'SW' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Move to 0, 1' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].payload).toMatchObject({
      to: { q: 0, r: 1 },
      facing: 4,
    });
  });

  it('keeps the route controls together on their own phone row', () => {
    renderBar({ q: 0, r: 1 });
    const move = screen.getByRole('button', { name: 'Move to 0, 1' });
    const group = move.parentElement!;
    expect(group).toContainElement(
      screen.getByRole('combobox', { name: 'Movement mode' }),
    );
    expect(classes(group)).toEqual(
      expect.arrayContaining(['basis-full', 'sm:basis-auto']),
    );
    expect(classes(move)).toContain('flex-1');
  });

  it.each([
    ['Hold position', 'Hold'],
    ['Pass activation', 'Pass'],
  ])(
    'shows %s as a short phone label with the full accessible name',
    (name, short) => {
      renderBar(null);
      const button = screen.getByRole('button', { name });
      const phone = Array.from(button.querySelectorAll('span')).find(
        (s) => s.textContent === short,
      );
      expect(phone).toBeDefined();
      expect(classes(phone!)).toContain('sm:hidden');
      expect(classes(button)).toContain('min-h-[44px]');
      expect(classes(button)).toContain('px-3');
    },
  );

  it('keeps Pass activation a single immediate order', () => {
    const send = renderBar(null);
    fireEvent.click(screen.getByRole('button', { name: 'Pass activation' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].type).toBe('passActivation');
  });

  it('keeps Eject and Concede visible, compact and confirmed', () => {
    const send = renderBar(null);
    for (const testId of ['eject-button', 'concede-button']) {
      const trigger = screen.getByTestId(testId);
      expect(trigger).toBeVisible();
      expect(classes(trigger)).toContain('px-3');
      expect(
        classes(trigger).some((c) => /^min-h-(11|\[44px\])$/.test(c)),
      ).toBe(true);
      fireEvent.click(trigger);
      expect(send).not.toHaveBeenCalled();
      expect(screen.getByTestId(testId + '-confirm')).toBeVisible();
      fireEvent.click(screen.getByTestId(testId + '-cancel'));
    }
  });
});
