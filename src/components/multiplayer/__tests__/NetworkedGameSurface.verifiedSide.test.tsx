/**
 * A hosted co-op mission has no lobby seats: the server records each
 * participant's side in its match metadata instead. The encounter page
 * reads that side through the authenticated match route and hands it to
 * the surface, which must use it rather than reading an empty seat list
 * as "spectator".
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';

function buildAuthoritativeSession(): IGameSession {
  let session = createGameSession(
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
    { id: 'coop-fixture', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  return advancePhase(session); // -> Movement, the player side moves first
}

function renderSurface(verifiedLocalSide?: GameSide): void {
  const authoritative = buildAuthoritativeSession();
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(authoritative.events)}
      mirrorEvents={authoritative.events}
      seats={[]}
      playerId="pid_guest"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
      verifiedLocalSide={verifiedLocalSide}
    />,
  );
}

describe('NetworkedGameSurface verified local side', () => {
  it('lets a seatless co-op participant command on the server-assigned side', () => {
    renderSurface(GameSide.Player);
    expect(screen.getByTestId('advance-phase-button')).not.toBeDisabled();
  });

  it('gives a seatless viewer with no verified side no commands', () => {
    renderSurface(undefined);
    const control = screen.queryByTestId('advance-phase-button');
    if (control) expect(control).toBeDisabled();
  });

  it('does not command when the verified side is not the acting side', () => {
    renderSurface(GameSide.Opponent);
    const control = screen.queryByTestId('advance-phase-button');
    if (control) expect(control).toBeDisabled();
  });
});
