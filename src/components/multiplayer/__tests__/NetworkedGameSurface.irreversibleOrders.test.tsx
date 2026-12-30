/**
 * Eject and Concede in Match Details cannot be undone: each asks before it
 * sends, once, and a refusal or another match closes the question.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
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

const REASON = 'The projection is being rebuilt from authoritative history.';
const REFUSED: CommandAvailability = { available: false, reason: REASON };

function sequencedMovementSetup(): IGameSession {
  return createGameSession(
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
      id: 'turn-orders-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
}

function sequencedMovement(): IGameSession {
  const session = startGame(sequencedMovementSetup(), GameSide.Player);
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(session, undefined, () => dice.shift()!);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

function renderLiveBar(session: IGameSession, gate?: CommandAvailability) {
  const onSendIntent = jest.fn();
  const view = (s: IGameSession, g?: CommandAvailability) => (
    <NetworkedActionBar
      session={s}
      ownership={deriveTurnOwnership(s, GameSide.Player)}
      paused={false}
      commandGate={g}
      onSendIntent={onSendIntent}
    />
  );
  const { rerender } = render(view(session, gate));
  return {
    send: onSendIntent,
    rerender: (s: IGameSession, g?: CommandAvailability) =>
      rerender(view(s, g)),
  };
}

const IRREVERSIBLE = [
  {
    trigger: 'Eject Atlas',
    dialog: 'Eject Atlas?',
    confirm: 'Eject pilot',
    wire: { kind: 'Eject', unitId: 'player-1' },
  },
  {
    trigger: 'Concede',
    dialog: 'Concede Match?',
    confirm: 'Concede Match',
    wire: { kind: 'Concede', side: 'player' },
  },
] as const;

describe('hosted irreversible orders ask before they send', () => {
  useNativeDialogStub();

  it.each(IRREVERSIBLE)(
    'a single tap on $trigger opens a confirmation instead of sending',
    ({ trigger, dialog }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      expect(send).not.toHaveBeenCalled();
      const modal = screen.getByRole('dialog', { name: dialog });
      expect(modal).toContainElement(document.activeElement as HTMLElement);
      expect(modal).toHaveAccessibleDescription(/cannot be undone/i);
    },
  );

  it.each(IRREVERSIBLE)(
    'cancelling $trigger closes the dialog and sends nothing',
    ({ trigger, dialog }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      fireEvent.click(
        within(screen.getByRole('dialog', { name: dialog })).getByRole(
          'button',
          { name: 'Cancel' },
        ),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.keyDown(screen.getByRole('button', { name: trigger }), {
        key: 'Escape',
      });
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each(IRREVERSIBLE)(
    'confirming $trigger sends exactly one intent, even on a double tap',
    ({ trigger, dialog, confirm, wire }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      const button = within(
        screen.getByRole('dialog', { name: dialog }),
      ).getByRole('button', { name: confirm });
      // Both taps land before React re-renders the dialog away.
      act(() => {
        button.click();
        button.click();
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(toServerIntent(send.mock.calls[0][0])).toMatchObject(wire);
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it.each(IRREVERSIBLE)(
    'a gate refusal arriving while $trigger is open closes it without sending',
    ({ trigger }) => {
      const session = sequencedMovement();
      const { send, rerender } = renderLiveBar(session, { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      rerender(session, REFUSED);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: trigger })).toBeDisabled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('a session change while Concede is open closes it without sending', () => {
    const session = sequencedMovement();
    const { send, rerender } = renderLiveBar(session, { available: true });
    fireEvent.click(screen.getByRole('button', { name: 'Concede' }));
    rerender({ ...session, id: 'another-match' }, { available: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps irreversible triggers and dialog actions at a 44px touch target', () => {
    renderLiveBar(sequencedMovement(), { available: true });
    for (const { trigger, dialog, confirm } of IRREVERSIBLE) {
      const opener = screen.getByRole('button', { name: trigger });
      expect(opener).toBeVisible();
      expect(opener).toHaveAccessibleName(trigger);
      expect(opener).toHaveAttribute('title', trigger);
      expect(opener).toHaveClass('action');
      const css = readFileSync(
        'src/components/gameplay/compactBattle/BattleWindow.module.css',
        'utf8',
      );
      expect(css).toMatch(/\.action\s*\{[^}]*min-height: 44px/);
      expect(css).toMatch(/\.action\s*\{[^}]*min-width: 44px/);
      fireEvent.click(opener);
      const modal = screen.getByRole('dialog', { name: dialog });
      for (const name of ['Cancel', confirm])
        expect(within(modal).getByRole('button', { name })).toHaveClass(
          'action',
        );
      fireEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
    }
  });
});
