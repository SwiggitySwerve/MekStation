/**
 * A paused match names why its controls are disabled, next to them.
 *
 * The pause overlay sits over the map; the action dock sits below it and
 * is not covered. Before this, a pause disabled every control in the
 * dock - the initiative decision included - with no description, so a
 * screen-reader user met dead buttons and no reason. The lifecycle gate
 * already had a resolvable refusal description; a pause now uses it.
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
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import {
  buildActionControlContext,
  NETWORKED_ACTION_REFUSAL_ID,
  NETWORKED_PAUSE_REASON,
  networkedOrderAvailability,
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
  return advancePhase(rollInitiative(started, GameSide.Player));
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
      pickedUnitId="player-1"
      paused={opts.paused}
      commandGate={opts.commandGate}
      onSendIntent={onSendIntent}
    />,
  );
  return onSendIntent;
}

describe('networked action bar pause reason', () => {
  it('names the pause on every disabled control', () => {
    const send = renderBar(legacyMovement(), { paused: true });
    for (const testId of ['eject-button', 'concede-button']) {
      const control = screen.getByTestId(testId);
      expect(control).toBeDisabled();
      // The board keeps the reason; see the status and command gate tests.
      expect(control).toHaveAttribute(
        'aria-describedby',
        NETWORKED_ACTION_REFUSAL_ID,
      );
      fireEvent.click(control);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the lifecycle reason when the gate also refuses', () => {
    const refused = { available: false, reason: LIFECYCLE_REASON } as const;
    expect(networkedOrderAvailability(refused, true)).toEqual(refused);
    expect(networkedOrderAvailability({ available: true }, true)).toEqual({
      available: false,
      reason: NETWORKED_PAUSE_REASON,
    });
  });

  it('names no pause while the match runs', () => {
    renderBar(legacyMovement(), {
      paused: false,
      commandGate: { available: true },
    });
    const eject = screen.getByTestId('eject-button');
    expect(eject).toBeEnabled();
    expect(eject).not.toHaveAttribute('aria-describedby');
  });

  it('leaves the sender and lifecycle refusal untouched while paused', () => {
    // The pause description is presentation only: who may send is still
    // decided by the disabled controls and the lifecycle gate.
    const onSendIntent = jest.fn();
    const context = buildActionControlContext({
      session: legacyMovement(),
      enabled: false,
      paused: true,
      authorPeerId: 'pid_host',
      unitId: null,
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
