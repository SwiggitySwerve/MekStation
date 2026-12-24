/**
 * Post-battle result links: the victory screen and the reload-safe match
 * report both offer "Watch Replay" at the durable replay route, and offer
 * "Quick Game Results" only when the persisted Quick Game's active tactical
 * session is this exact match.
 */

import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { matchReplayHref } from '@/components/gameplay/post-battle/PostBattleResultLinks';
import VictoryPage, {
  VictoryScreen,
} from '@/pages/gameplay/games/[id]/victory';
import MatchReportPage from '@/pages/gameplay/matches/[id]';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEndedPayload,
  type IGameSession,
} from '@/types/gameplay';
import { createQuickGameInstance } from '@/types/quickgame';

let mockRouteId = 'match-q1';
jest.mock('next/router', () => ({
  useRouter: () => ({
    replace: jest.fn(),
    push: jest.fn(),
    query: { id: mockRouteId },
    pathname: '/gameplay/x/[id]',
    isReady: true,
  }),
}));

function completedSession(id: string, contractId?: string): IGameSession {
  return {
    id,
    createdAt: '2026-04-17T00:00:00.000Z',
    updatedAt: '2026-04-17T00:00:00.000Z',
    config: {
      mapRadius: 10,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
      ...(contractId ? { contractId } : {}),
    },
    units: [],
    events: [
      {
        id: 'evt-ended',
        gameId: id,
        sequence: 0,
        timestamp: '2026-04-17T00:00:00.000Z',
        turn: 1,
        phase: GamePhase.End,
        type: GameEventType.GameEnded,
        payload: {
          winner: GameSide.Player,
          reason: 'destruction',
        } as IGameEndedPayload,
      },
    ],
    currentState: {
      phase: GamePhase.End,
      turn: 1,
      status: GameStatus.Completed,
      firstMover: GameSide.Player,
      units: {},
    } as unknown as IGameSession['currentState'],
  } as IGameSession;
}

/** Completed session whose player unit dealt damage, so it is the MVP. */
function sessionWithMvp(id: string): IGameSession {
  const base = completedSession(id);
  return {
    ...base,
    units: [
      { id: 'unit-p', name: 'Atlas AS7-D', side: GameSide.Player },
      { id: 'unit-o', name: 'Locust LCT-1V', side: GameSide.Opponent },
    ] as unknown as IGameSession['units'],
    events: [
      {
        id: 'evt-damage',
        gameId: id,
        sequence: 0,
        timestamp: '2026-04-17T00:00:00.000Z',
        turn: 1,
        phase: GamePhase.WeaponAttack,
        type: GameEventType.DamageApplied,
        payload: {
          unitId: 'unit-o',
          sourceUnitId: 'unit-p',
          location: 'center_torso',
          damage: 5,
          armorRemaining: 0,
          structureRemaining: 5,
          locationDestroyed: false,
        },
      },
      { ...base.events[0], sequence: 1 },
    ] as IGameSession['events'],
  };
}

function setActiveQuickGameMatch(id: string | null): void {
  const game = createQuickGameInstance();
  useQuickGameStore.setState({
    game: id
      ? { ...game, activeTacticalSession: { id, mode: 'interactive' } }
      : game,
  });
}

function mockReportFetch(matchId: string): void {
  (globalThis as { fetch?: unknown }).fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      version: 1,
      matchId,
      winner: GameSide.Player,
      reason: 'destruction',
      turnCount: 3,
      units: [
        {
          unitId: 'unit-p',
          side: GameSide.Player,
          designation: 'Atlas AS7-D',
          damageDealt: 5,
          damageReceived: 0,
          kills: 0,
          heatProblems: 0,
          physicalAttacks: 0,
          xpPending: true,
        },
      ],
      mvpUnitId: 'unit-p',
      log: [],
    }),
  }));
}

beforeEach(() => {
  mockRouteId = 'match-q1';
  useQuickGameStore.setState({ game: null });
  useGameplayStore.setState({ session: null });
});

describe('matchReplayHref', () => {
  it('builds the canonical replay route with an encoded id', () => {
    expect(matchReplayHref('match-q1')).toBe('/gameplay/games/match-q1/replay');
    expect(matchReplayHref('a/b c?d')).toBe(
      '/gameplay/games/a%2Fb%20c%3Fd/replay',
    );
  });
});

describe('victory page result links', () => {
  it('offers Watch Replay and Quick Game Results for the active quick match', async () => {
    useGameplayStore.setState({ session: completedSession('match-q1') });
    setActiveQuickGameMatch('match-q1');

    render(<VictoryPage />);

    expect(await screen.findByTestId('victory-watch-replay')).toHaveAttribute(
      'href',
      '/gameplay/games/match-q1/replay',
    );
    expect(screen.getByTestId('victory-quick-game-results')).toHaveAttribute(
      'href',
      '/gameplay/quick',
    );
    expect(screen.getByTestId('victory-back')).toHaveTextContent(
      'Back to Encounter Hub',
    );
  });

  it('hides Quick Game Results when the quick game tracks another match', async () => {
    useGameplayStore.setState({ session: completedSession('match-q1') });
    setActiveQuickGameMatch('match-other');

    render(<VictoryPage />);

    await screen.findByTestId('victory-watch-replay');
    expect(
      screen.queryByTestId('victory-quick-game-results'),
    ).not.toBeInTheDocument();
  });

  it('hides Quick Game Results when no quick game has a tactical session', async () => {
    useGameplayStore.setState({ session: completedSession('match-q1') });
    setActiveQuickGameMatch(null);

    render(<VictoryPage />);

    await screen.findByTestId('victory-watch-replay');
    expect(
      screen.queryByTestId('victory-quick-game-results'),
    ).not.toBeInTheDocument();
  });

  it('names the MVP unit without Unknown Pilot for the active quick match', async () => {
    useGameplayStore.setState({ session: sessionWithMvp('match-q1') });
    setActiveQuickGameMatch('match-q1');

    render(<VictoryPage />);

    const mvp = await screen.findByTestId('mvp-display');
    expect(screen.getByTestId('mvp-unit-name')).toHaveTextContent(
      'Atlas AS7-D',
    );
    expect(mvp).not.toHaveTextContent('Unknown Pilot');
    expect(screen.queryByTestId('mvp-pilot-name')).not.toBeInTheDocument();
  });

  it('names the MVP by its unit when no pilot name is known', async () => {
    useGameplayStore.setState({ session: sessionWithMvp('match-q1') });
    setActiveQuickGameMatch('match-other');

    render(<VictoryPage />);

    const mvp = await screen.findByTestId('mvp-display');
    expect(screen.getByTestId('mvp-unit-name')).toHaveTextContent(
      'Atlas AS7-D',
    );
    expect(mvp).not.toHaveTextContent('Unknown Pilot');
  });

  it('keeps Continue to Review for campaign-bound matches', async () => {
    useGameplayStore.setState({
      session: completedSession('match-q1', 'contract-1'),
    });

    render(<VictoryPage />);

    expect(
      await screen.findByTestId('victory-continue-to-review'),
    ).toHaveAttribute('href', '/gameplay/games/match-q1/review');
    expect(screen.getByTestId('victory-watch-replay')).toBeInTheDocument();
  });

  it('renders the presentational screen without quick-game state and keeps onBack', () => {
    const onBack = jest.fn();
    render(
      <VictoryScreen session={completedSession('match-q1')} onBack={onBack} />,
    );

    expect(screen.getByTestId('victory-watch-replay')).toHaveAttribute(
      'href',
      '/gameplay/games/match-q1/replay',
    );
    expect(
      screen.queryByTestId('victory-quick-game-results'),
    ).not.toBeInTheDocument();
    screen.getByTestId('victory-back').click();
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe('match report result links', () => {
  it('offers Watch Replay and Quick Game Results for the active quick match', async () => {
    mockReportFetch('match-q1');
    setActiveQuickGameMatch('match-q1');

    render(<MatchReportPage />);

    expect(
      await screen.findByTestId('match-report-watch-replay'),
    ).toHaveAttribute('href', '/gameplay/games/match-q1/replay');
    expect(
      screen.getByTestId('match-report-quick-game-results'),
    ).toHaveAttribute('href', '/gameplay/quick');
    expect(screen.getByTestId('match-report-back')).toHaveAttribute(
      'href',
      '/gameplay/encounters',
    );
  });

  it('hides Quick Game Results when the quick game tracks another match', async () => {
    mockReportFetch('match-q1');
    setActiveQuickGameMatch('match-other');

    render(<MatchReportPage />);

    await screen.findByTestId('match-report-watch-replay');
    expect(
      screen.queryByTestId('match-report-quick-game-results'),
    ).not.toBeInTheDocument();
  });

  it('names the MVP unit and omits the pending XP column for the active quick match', async () => {
    mockReportFetch('match-q1');
    setActiveQuickGameMatch('match-q1');

    render(<MatchReportPage />);

    await screen.findByTestId('match-report-units');
    expect(screen.getByTestId('mvp-unit-name')).toHaveTextContent(
      'Atlas AS7-D',
    );
    expect(screen.getByTestId('mvp-display')).not.toHaveTextContent(
      'Unknown Pilot',
    );
    expect(screen.queryByTestId('mvp-pilot-name')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'XP' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('match-report-xp-unit-p'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('pending campaign integration'),
    ).not.toBeInTheDocument();
  });

  it('names the MVP by its unit and keeps the pending XP column for an unrelated match', async () => {
    mockReportFetch('match-q1');
    setActiveQuickGameMatch('match-other');

    render(<MatchReportPage />);

    await screen.findByTestId('match-report-units');
    expect(screen.getByTestId('mvp-unit-name')).toHaveTextContent(/\S/);
    expect(screen.getByTestId('mvp-display')).not.toHaveTextContent(
      'Unknown Pilot',
    );
    expect(
      screen.getByRole('columnheader', { name: 'XP' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('match-report-xp-unit-p')).toHaveTextContent(
      'pending campaign integration',
    );
  });

  it('encodes the route id in the replay link', async () => {
    mockRouteId = 'match q/1';
    mockReportFetch('match q/1');

    render(<MatchReportPage />);

    expect(
      await screen.findByTestId('match-report-watch-replay'),
    ).toHaveAttribute('href', '/gameplay/games/match%20q%2F1/replay');
  });
});
