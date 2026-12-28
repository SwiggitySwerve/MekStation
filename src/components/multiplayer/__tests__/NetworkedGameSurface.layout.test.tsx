/** The hosted board in a match without alternating turns. */

import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

interface ICapturedMapProps {
  readonly tokens: readonly IUnitToken[];
  readonly targetUnitId?: string | null;
  readonly edgeControls?: boolean;
  readonly overlayChildren?: React.ReactNode;
  readonly className?: string;
  readonly onHexClick?: (hex: { q: number; r: number }) => void;
  readonly onTokenClick?: (unitId: string) => void;
}

const mapProps: ICapturedMapProps[] = [];
jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: (props: ICapturedMapProps) => {
    mapProps.push(props);
    return (
      <div data-testid="hex-map-stub" className={props.className}>
        {props.overlayChildren}
      </div>
    );
  },
}));

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

function buildSession(phases: number): IGameSession {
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
    { id: 'match-layout-fixture', createdAt: '2026-05-19T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player);
  for (let i = 0; i < phases; i++) session = advancePhase(session);
  return session;
}

const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
];

function renderSurface(phases: number, spectator = false, fitViewport = false) {
  const authoritative = buildSession(phases);
  const send = jest.fn(() => true);
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(authoritative.events)}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      spectator={spectator}
      fitViewport={fitViewport}
    />,
  );
  return send;
}

function lastMap(): ICapturedMapProps {
  const last = mapProps[mapProps.length - 1];
  if (!last) throw new Error('map never rendered');
  return last;
}

beforeEach(() => {
  mapProps.length = 0;
});

describe('the hosted board without alternating turns', () => {
  it('fills the room, and keeps Concede in Match Details', () => {
    renderSurface(1, false, true);
    expect(screen.getByTestId('networked-game-surface')).toHaveAttribute(
      'data-fit-viewport',
      'true',
    );
    expect(screen.queryByTestId('concede-button')).toBeNull();
    expect(
      within(openMatchDetails()).getByRole('button', { name: /Concede/i }),
    ).toBeVisible();
  });

  it('takes no order from a spectator, even one with the host ID', () => {
    const send = renderSurface(2, true, true);
    expect(screen.getByTestId('spectator-indicator')).toBeVisible();
    act(() => lastMap().onTokenClick?.('player-1'));
    act(() => lastMap().onTokenClick?.('opponent-1'));
    act(() => lastMap().onHexClick?.({ q: 0, r: 0 }));
    for (const id of ['compact-pass', 'compact-orders', 'volley-fire-button'])
      expect(screen.queryByTestId(id)).toBeNull();
    openMatchDetails();
    expect(screen.queryByTestId('concede-button')).toBeNull();
    expect(screen.queryByTestId('eject-button')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('marks the unit the player picked, never an enemy', () => {
    renderSurface(1);
    act(() => lastMap().onTokenClick?.('player-1'));
    const selected = lastMap().tokens.filter((t) => t.isSelected);
    expect(selected.map((t) => t.unitId)).toEqual(['player-1']);
    expect(lastMap().tokens.some((t) => t.isActiveTarget)).toBe(false);
  });
});
