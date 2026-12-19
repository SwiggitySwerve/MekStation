/**
 * A paused match names why its controls are disabled, next to them.
 *
 * The pause overlay sits over the map; the action dock sits below it and
 * is not covered. Before this, a pause disabled every control in the
 * dock - the initiative decision included - with no description, so a
 * screen-reader user met dead buttons and no reason. The lifecycle gate
 * already had a resolvable refusal description; a pause now uses it.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative as rollLegacyInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { rollInitiative } from '@/utils/gameplay/turnSequence';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import {
  buildActionControlContext,
  NETWORKED_PAUSE_REASON,
} from '../NetworkedGameSurface.actionContext';

const LIFECYCLE_REASON =
  'The projection is being rebuilt from authoritative history.';

function setup(sequencedTurns: boolean): IGameSession {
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
      ...(sequencedTurns ? { sequencedTurns: true } : {}),
      id: 'pause-reason-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
}

/** Legacy bar in Movement, the local side to move. */
function legacyMovement(): IGameSession {
  const started = startGame(setup(false), GameSide.Player);
  return advancePhase(rollLegacyInitiative(started, GameSide.Player));
}

/** Sequenced match, initiative won by the Player side, mover unchosen. */
function pendingInitiative(): IGameSession {
  const dice = [6, 6, 1, 1];
  return rollInitiative(
    startGame(setup(true), GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
}

function renderBar(
  session: IGameSession,
  opts: {
    readonly paused: boolean;
    readonly commandGate?: CommandAvailability;
  },
) {
  const onSendIntent = jest.fn();
  render(
    <NetworkedActionBar
      session={session}
      ownership={deriveTurnOwnership(session, GameSide.Player)}
      selectedUnitId={null}
      selectedHex={null}
      targetUnitId={null}
      paused={opts.paused}
      commandGate={opts.commandGate}
      onSendIntent={onSendIntent}
    />,
  );
  return onSendIntent;
}

function descriptionOf(control: HTMLElement): string | null {
  const id = control.getAttribute('aria-describedby');
  if (id === null) return null;
  return document.getElementById(id)?.textContent ?? null;
}

describe('networked action bar pause reason', () => {
  it('names the pause on every disabled legacy control', () => {
    const send = renderBar(legacyMovement(), { paused: true });
    for (const testId of [
      'advance-phase-button',
      'concede-button',
      'stand-button',
      'declare-movement-button',
    ]) {
      const control = screen.getByTestId(testId);
      expect(control).toBeDisabled();
      expect(descriptionOf(control)).toBe(NETWORKED_PAUSE_REASON);
      fireEvent.click(control);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('names the pause on the initiative decision buttons', () => {
    const send = renderBar(pendingInitiative(), { paused: true });
    for (const name of ['Go first', 'Let the enemy go first']) {
      const control = screen.getByRole('button', { name });
      expect(control).toBeDisabled();
      expect(descriptionOf(control)).toBe(NETWORKED_PAUSE_REASON);
      fireEvent.click(control);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the lifecycle reason when the gate also refuses', () => {
    renderBar(legacyMovement(), {
      paused: true,
      commandGate: { available: false, reason: LIFECYCLE_REASON },
    });
    const control = screen.getByTestId('advance-phase-button');
    expect(descriptionOf(control)).toBe(LIFECYCLE_REASON);
    expect(screen.queryByText(NETWORKED_PAUSE_REASON)).not.toBeInTheDocument();
  });

  it('does not call a missing selection a pause', () => {
    renderBar(legacyMovement(), {
      paused: false,
      commandGate: { available: true },
    });
    const move = screen.getByTestId('declare-movement-button');
    expect(move).toBeDisabled();
    expect(move).not.toHaveAttribute('aria-describedby');
    expect(screen.getByTestId('advance-phase-button')).toBeEnabled();
    expect(screen.queryByText(NETWORKED_PAUSE_REASON)).not.toBeInTheDocument();
  });

  it('leaves the sender and lifecycle refusal untouched while paused', () => {
    // The pause description is presentation only: who may send is still
    // decided by the disabled controls and the lifecycle gate.
    const onSendIntent = jest.fn();
    const context = buildActionControlContext({
      session: legacyMovement(),
      enabled: false,
      canAdvancePhase: false,
      paused: true,
      authorPeerId: 'pid_host',
      selectedUnitId: null,
      selectedHex: null,
      targetUnitId: null,
      onSendIntent,
      commandGate: { available: true },
    });
    expect(context.refused).toBe(false);
    expect(context.refusalReason).toBe(NETWORKED_PAUSE_REASON);
    const intent = {
      type: 'endPhase' as const,
      payload: {},
      authorPeerId: 'pid_host',
    };
    context.onSendIntent(intent);
    expect(onSendIntent).toHaveBeenCalledWith(intent);
  });
});
