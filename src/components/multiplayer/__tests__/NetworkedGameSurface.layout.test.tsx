/**
 * NetworkedGameSurface layout + map target wiring.
 *
 * The hosted board must fill the viewport instead of a fixed 480px box,
 * keep the active command dock reachable while the page scrolls on short
 * screens, and push status / GM / feed detail into a side column so it no
 * longer stacks above the map. The map shows the scoped attack target the
 * action bar already holds.
 *
 * @spec openspec/specs/multiplayer-game-surface/spec.md
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
  return render(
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
      onSendGameIntent={jest.fn(() => true)}
      spectator={spectator}
      fitViewport={fitViewport}
    />,
  );
}

function lastMap(): ICapturedMapProps {
  const last = mapProps[mapProps.length - 1];
  if (!last) throw new Error('map never rendered');
  return last;
}

function precedes(a: Element, b: Element): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) > 0;
}

beforeEach(() => {
  mapProps.length = 0;
});

describe('NetworkedGameSurface — playing-area layout', () => {
  it('floats live controls over the map and opens room and exceptional orders only on demand', () => {
    renderSurface(1, false, true);
    const surface = screen.getByTestId('networked-game-surface');
    const dock = screen.getByTestId('networked-action-dock');
    const map = screen.getByTestId('hex-map-stub');
    expect(surface).toHaveAttribute('data-fit-viewport', 'true');
    expect(lastMap().edgeControls).toBe(true);
    expect(screen.getByTestId('networked-map-viewport')).toHaveClass('h-full');
    expect(map).toContainElement(dock);
    expect(map).toContainElement(screen.getByTestId('phase-banner'));
    expect(screen.getByTestId('phase-banner')).toHaveAttribute(
      'data-compact',
      'true',
    );
    expect(within(dock).queryByRole('button', { name: /Concede/i })).toBeNull();
    const menu = within(map).getByRole('button', { name: 'Battle menu' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('networked-surface-side')).not.toBeVisible();
    fireEvent.click(menu);
    const details = screen.getByTestId('networked-surface-side');
    expect(details).toBeVisible();
    expect(
      within(details).getByRole('button', { name: /Concede/i }),
    ).toBeVisible();
    fireEvent.keyDown(details, { key: 'Escape' });
    expect(menu).toHaveFocus();
    expect(details).not.toBeVisible();
    const log = within(map).getByRole('button', { name: 'Event log' });
    expect(log).toHaveTextContent(/^$/);
    fireEvent.click(log);
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('event-log-search'), {
      key: 'Escape',
    });
    expect(log).toHaveFocus();
  });
  // @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
  it('keeps the map read-only even for a spectator with the host ID', () => {
    renderSurface(2, true, true);
    expect(lastMap().onTokenClick).toBeUndefined();
    expect(lastMap().onHexClick).toBeUndefined();
    expect(lastMap().targetUnitId).toBeNull();
    expect(
      screen.queryByTestId('networked-action-bar'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Battle menu' }));
    expect(screen.getByTestId('networked-surface-side')).toBeVisible();
    expect(screen.queryByTestId('concede-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('eject-button')).not.toBeInTheDocument();
  });
  it('refers to the moving side by name when spectating', () => {
    renderSurface(1, true, true);
    expect(screen.getByTestId('turn-indicator')).toHaveTextContent(
      /^(Player|Opponent)'s turn$/,
    );
    expect(screen.getByTestId('spectator-indicator')).toBeVisible();
  });
  it('sizes the board from the viewport instead of a fixed 480px minimum', () => {
    renderSurface(1);
    const viewport = screen.getByTestId('networked-map-viewport');
    expect(viewport.className).not.toContain('min-h-[480px]');
    expect(viewport.className).toMatch(/svh/);
    // The board fills the sized box rather than its own aspect height.
    expect(lastMap().className).toContain('h-full');
    expect(lastMap().edgeControls).toBeFalsy();
  });

  it('pins the command dock to the bottom edge, directly under the board', () => {
    renderSurface(1);
    const dock = screen.getByTestId('networked-action-dock');
    expect(dock.className).toMatch(/\bsticky\b/);
    expect(dock.className).toMatch(/\bbottom-0\b/);
    expect(within(dock).getByTestId('advance-phase-button')).toBeVisible();
    expect(precedes(screen.getByTestId('networked-map-viewport'), dock)).toBe(
      true,
    );
  });

  it('moves status and feed detail out from above the board', () => {
    renderSurface(1);
    const map = screen.getByTestId('networked-map-viewport');
    const side = screen.getByTestId('networked-surface-side');
    const authority = screen.getByTestId(
      'network-command-authority-projection',
    );
    expect(side).toContainElement(authority);
    expect(precedes(map, authority)).toBe(true);
  });

  it('keeps lifecycle recovery beside the commands it gates', () => {
    renderSurface(1);
    const dock = screen.getByTestId('networked-action-dock');
    expect(dock).toContainElement(
      screen.getByTestId('tactical-lifecycle-state'),
    );
  });

  it('keeps a spectator dock free of intent controls', () => {
    renderSurface(1, true);
    const dock = screen.getByTestId('networked-action-dock');
    expect(
      within(dock).queryByTestId('advance-phase-button'),
    ).not.toBeInTheDocument();
    expect(within(dock).queryByTestId('concede-button')).toBeNull();
  });
});

describe('NetworkedGameSurface — map target wiring', () => {
  it('rings the chosen enemy on the board during weapon attack', () => {
    renderSurface(2);
    expect(lastMap().tokens.some((t) => t.isActiveTarget)).toBe(false);
    act(() => lastMap().onTokenClick?.('opponent-1'));
    const enemy = lastMap().tokens.find((t) => t.unitId === 'opponent-1');
    expect(enemy?.isActiveTarget).toBe(true);
    expect(lastMap().targetUnitId).toBe('opponent-1');
    expect(
      lastMap()
        .tokens.filter((t) => t.isActiveTarget)
        .map((t) => t.unitId),
    ).toEqual(['opponent-1']);
  });

  it('does not ring a target outside the attack phases', () => {
    renderSurface(1);
    act(() => lastMap().onTokenClick?.('opponent-1'));
    expect(lastMap().tokens.some((t) => t.isActiveTarget)).toBe(false);
  });

  it('marks the selected friendly unit, never an enemy', () => {
    renderSurface(1);
    act(() => lastMap().onTokenClick?.('player-1'));
    const selected = lastMap().tokens.filter((t) => t.isSelected);
    expect(selected.map((t) => t.unitId)).toEqual(['player-1']);
  });
});
