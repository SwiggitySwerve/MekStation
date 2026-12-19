/**
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay';
import { createAttackDeclaredEvent } from '@/utils/gameplay/gameEvents';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';
import { ServerBattle } from '../ServerBattle';

jest.mock('../ServerBattle', () => ({ ServerBattle: jest.fn(() => null) }));

beforeEach(() => jest.mocked(ServerBattle).mockClear());

it('keeps the seedless mirror log on the hosted board when delivery has a gap', () => {
  const { session } = open({ sequencedTurns: true });
  // Omitted events leave their delivery numbers behind.
  const wire = session.events.map((event, index) =>
    index === 0 ? event : { ...event, sequence: event.sequence + 1 },
  );
  const mirror = buildMirrorSessionGated(wire);
  if (mirror.kind !== 'session') throw new Error(mirror.kind);
  expect(mirror.events[0].payload).toHaveProperty('config.seed');
  expect(mirror.session.events[0].payload).not.toHaveProperty('config.seed');
  render(
    <NetworkedGameSurface
      mirrorSession={mirror.session}
      mirrorEvents={mirror.events}
      seats={[]}
      verifiedLocalSide={GameSide.Player}
      playerId="local"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
    />,
  );
  const board = jest.mocked(ServerBattle).mock.calls.at(-1)?.[0];
  expect(board?.session.events[0].payload).not.toHaveProperty('config.seed');
  expect(board?.session).toBe(mirror.session);
});

it('keeps the campaign fold paired with its visible log and rejects a leaked order', () => {
  const battle = open({ sequencedTurns: true });
  const { session, activeUnitId, playerAdapted } = soloPlayerView(battle);
  const props = {
    session,
    activeUnitId,
    playerAdapted,
    busy: false,
    onAction: jest.fn(),
    onOpponent: jest.fn(),
    onSimulate: jest.fn(),
  };
  const { rerender } = render(<SoloBattleBoard {...props} />);
  const board = jest.mocked(ServerBattle).mock.calls.at(-1)?.[0];
  expect(board?.session.currentState).toBe(session.currentState);
  const sealed = createAttackDeclaredEvent({
    gameId: session.id,
    sequence: session.events.at(-1)!.sequence + 1,
    turn: session.currentState.turn,
    attackerId: opponentId,
    targetId: playerId,
    weapons: ['withheld'],
    toHitNumber: 6,
    modifiers: [],
  });
  jest.mocked(ServerBattle).mockClear();
  rerender(
    <SoloBattleBoard
      {...props}
      playerAdapted={[...playerAdapted, ...battle.deployment.opponentAdapted]}
      session={{ ...session, events: [...session.events, sealed] }}
    />,
  );
  expect(ServerBattle).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent(/reload/i);
  expect(board?.session.events).toBe(session.events);
});
