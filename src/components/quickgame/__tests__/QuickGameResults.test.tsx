import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';
import type { IGameOutcome } from '@/lib/battle-session';
import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { IQuickGameInstance } from '@/types/quickgame/QuickGameInterfaces';
import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import { OPEN_PLAINS } from '@/constants/scenario/mapPresets';
import { STANDUP_FIGHT_TEMPLATE } from '@/constants/scenario/templates';
import { useQuickGameStore } from '@/stores/useQuickGameStore';
import {
  GameStatus,
  GamePhase,
  GameEventType,
  GameSide,
} from '@/types/gameplay';
import { QuickGameStep } from '@/types/quickgame/QuickGameInterfaces';
import {
  createGameEndedEvent,
  createGameStartedEvent,
} from '@/utils/gameplay/gameEvents/lifecycle';
import {
  UnreadableStoredEventError,
  prepareEventForSerialization,
} from '@/utils/gameplay/gameEvents/serialization';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';

import { QuickGameResults } from '../QuickGameResults';
import { buildReplayLibraryPayload } from '../quickGameResults.derived';
import { BattleSummary, ResultBanner } from '../QuickGameResultsSections';

jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

// Save the original (jest.setup.js) fetch polyfill so per-suite overrides
// can be restored cleanly. Most tests do not assert the persist effect, so
// they install a pending fetch stub and the persist-specific suite replaces
// it with a typed jest.fn().
const originalFetch = global.fetch;

function createMockGame(): IQuickGameInstance {
  return {
    id: 'test-game-1',
    status: GameStatus.Completed,
    step: QuickGameStep.Results,
    playerForce: {
      name: 'Player Force',
      units: [
        {
          instanceId: 'unit-1',
          sourceUnitId: 'atlas-as7d',
          name: 'Atlas AS7-D',
          chassis: 'Atlas',
          variant: 'AS7-D',
          bv: 1897,
          tonnage: 100,
          gunnery: 4,
          piloting: 5,
          pilotName: 'John Smith',
          maxArmor: { head: 9 },
          maxStructure: { head: 3 },
          armor: { head: 0 },
          structure: { head: 0 },
          heat: 0,
          isDestroyed: true,
          isWithdrawn: false,
        },
        {
          instanceId: 'unit-2',
          sourceUnitId: 'centurion-cn9a',
          name: 'Centurion CN9-A',
          chassis: 'Centurion',
          variant: 'CN9-A',
          bv: 945,
          tonnage: 50,
          gunnery: 4,
          piloting: 5,
          pilotName: 'Jane Doe',
          maxArmor: { head: 9 },
          maxStructure: { head: 3 },
          armor: { head: 5 },
          structure: { head: 3 },
          heat: 0,
          isDestroyed: false,
          isWithdrawn: false,
        },
      ],
      totalBV: 2842,
      totalTonnage: 150,
    },
    opponentForce: {
      name: 'Opponent Force',
      units: [
        {
          instanceId: 'enemy-1',
          sourceUnitId: 'hunchback-hbk4g',
          name: 'Hunchback HBK-4G',
          chassis: 'Hunchback',
          variant: 'HBK-4G',
          bv: 1067,
          tonnage: 50,
          gunnery: 4,
          piloting: 5,
          pilotName: 'Enemy Pilot',
          maxArmor: { head: 9 },
          maxStructure: { head: 3 },
          armor: { head: 0 },
          structure: { head: 0 },
          heat: 0,
          isDestroyed: true,
          isWithdrawn: false,
        },
      ],
      totalBV: 1067,
      totalTonnage: 50,
    },
    scenarioConfig: {
      difficulty: 1.0,
      modifierCount: 2,
      allowNegativeModifiers: true,
      year: 3025,
    },
    scenario: {
      id: 'scenario-1',
      template: STANDUP_FIGHT_TEMPLATE,
      mapPreset: OPEN_PLAINS,
      opFor: {
        units: [],
        totalBV: 1067,
        targetBV: 1067,
        bvDeviation: 0,
        metadata: {
          faction: 'Mercenary',
          era: 'Late Succession Wars',
          difficultyMultiplier: 1,
          lanceCount: 1,
        },
      },
      modifiers: [],
      turnLimit: 10,
      generatedAt: '2025-01-01T00:00:00Z',
    },
    phase: GamePhase.End,
    turn: 5,
    events: [
      {
        id: 'event-1',
        type: GameEventType.GameStarted,
        gameId: 'test-game-1',
        turn: 1,
        phase: GamePhase.Initiative,
        sequence: 1,
        timestamp: '2025-01-01T00:00:00Z',
        // Replay tab mounts useSharedReplayPlayer which calls
        // `applyGameStarted(payload.firstSide)` — supply a minimal
        // payload so the reducer walk doesn't throw when the user
        // navigates to the Replay tab.
        payload: { firstSide: GameSide.Player },
      },
      {
        id: 'event-2',
        type: GameEventType.UnitDestroyed,
        gameId: 'test-game-1',
        turn: 3,
        phase: GamePhase.WeaponAttack,
        sequence: 2,
        timestamp: '2025-01-01T00:05:00Z',
        actorId: 'unit-1',
        payload: { unitId: 'unit-1', cause: 'damage' },
      },
      {
        id: 'event-3',
        type: GameEventType.GameEnded,
        gameId: 'test-game-1',
        turn: 5,
        phase: GamePhase.End,
        sequence: 3,
        timestamp: '2025-01-01T00:10:00Z',
        payload: { winner: GameSide.Player, reason: 'destruction' },
      },
    ],
    winner: 'player',
    victoryReason: 'all_enemies_destroyed',
    startedAt: '2025-01-01T00:00:00Z',
    endedAt: '2025-01-01T00:10:00Z',
  };
}

function setMockGameState(game: IQuickGameInstance | null) {
  act(() => {
    useQuickGameStore.setState({
      game,
      isLoading: false,
      error: null,
      isDirty: false,
    });
  });
}

function makeOutcome(overrides: Partial<IGameOutcome> = {}): IGameOutcome {
  return {
    winner: 'draw',
    reason: 'turn_limit',
    description: 'Turn limit reached.',
    playerUnitsDestroyed: 0,
    opponentUnitsDestroyed: 0,
    playerUnitsSurviving: 1,
    opponentUnitsSurviving: 1,
    playerDamageDealt: 10,
    opponentDamageDealt: 10,
    turnsPlayed: 10,
    durationMs: 600000,
    ...overrides,
  };
}

function makeKeyMoment(
  id: string,
  tier: IKeyMoment['tier'],
  description: string,
): IKeyMoment {
  return {
    id,
    type: tier === 2 ? 'head-shot' : 'heat-crisis',
    tier,
    turn: Number(id.replace(/\D/g, '')) || 1,
    phase: GamePhase.WeaponAttack,
    description,
    relatedUnitIds: [],
    timestamp: Date.now(),
  };
}

describe('QuickGameResults', () => {
  beforeEach(() => {
    global.fetch = jest.fn(
      () => new Promise<Response>(() => {}),
    ) as typeof fetch;
    setMockGameState(createMockGame());
  });

  afterEach(() => {
    setMockGameState(null);
    global.fetch = originalFetch;
  });

  describe('Tab Navigation', () => {
    it('renders all five tabs', () => {
      render(<QuickGameResults />);

      expect(screen.getByRole('tab', { name: 'Summary' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Units' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Damage' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Timeline' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Replay' })).toBeInTheDocument();
    });

    it('starts with Summary tab selected', () => {
      render(<QuickGameResults />);

      const summaryTab = screen.getByRole('tab', { name: 'Summary' });
      expect(summaryTab).toHaveAttribute('aria-selected', 'true');
    });

    it('switches to Units tab when clicked', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      const unitsTab = screen.getByRole('tab', { name: 'Units' });
      await user.click(unitsTab);

      expect(unitsTab).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByRole('tab', { name: 'Summary' })).toHaveAttribute(
        'aria-selected',
        'false',
      );
    });

    it('has correct ARIA attributes for tabs', () => {
      render(<QuickGameResults />);

      const summaryTab = screen.getByRole('tab', { name: 'Summary' });
      const panel = screen.getByRole('tabpanel', { name: 'Summary' });
      expect(summaryTab).toHaveAttribute('aria-controls', panel.id);
    });

    it('has tablist role on tab container', () => {
      render(<QuickGameResults />);
      expect(screen.getByRole('tablist')).toBeInTheDocument();
    });
  });

  describe('Keyboard Navigation', () => {
    it('navigates to next tab with ArrowRight', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      const summaryTab = screen.getByRole('tab', { name: 'Summary' });
      summaryTab.focus();

      await user.keyboard('{ArrowRight}');

      const unitsTab = screen.getByRole('tab', { name: 'Units' });
      expect(unitsTab).toHaveAttribute('aria-selected', 'true');
    });

    it('navigates to previous tab with ArrowLeft', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      const unitsTab = screen.getByRole('tab', { name: 'Units' });
      await user.click(unitsTab);

      await user.keyboard('{ArrowLeft}');

      const summaryTab = screen.getByRole('tab', { name: 'Summary' });
      expect(summaryTab).toHaveAttribute('aria-selected', 'true');
    });

    it('wraps from last to first tab with ArrowRight', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      const replayTab = screen.getByRole('tab', { name: 'Replay' });
      await user.click(replayTab);

      await user.keyboard('{ArrowRight}');

      const summaryTab = screen.getByRole('tab', { name: 'Summary' });
      expect(summaryTab).toHaveAttribute('aria-selected', 'true');
    });
  });

  describe('Summary Tab Content', () => {
    it('displays battle statistics', () => {
      render(<QuickGameResults />);
      expect(screen.getByText('Battle Statistics')).toBeInTheDocument();
    });

    it('explains the result end condition and destroyed-unit basis', () => {
      render(
        <BattleSummary
          outcome={makeOutcome({
            winner: 'player',
            description: 'all enemies destroyed',
            playerUnitsDestroyed: 1,
            opponentUnitsDestroyed: 1,
            turnsPlayed: 5,
          })}
          combatStats={null}
          keyMoments={[]}
        />,
      );

      expect(screen.getByText('Result Explanation')).toBeInTheDocument();
      expect(
        screen.getByText(
          /Victory after 5 turns\. End condition: all enemies destroyed\./,
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Destroyed Units').parentElement,
      ).toHaveTextContent('1 friendly / 1 enemy');
    });

    it('displays scenario information', () => {
      render(<QuickGameResults />);
      expect(screen.getByText('Standup Fight')).toBeInTheDocument();
    });

    it('renders an explicit empty message when no key moments exist', () => {
      render(
        <BattleSummary outcome={null} combatStats={null} keyMoments={[]} />,
      );

      expect(screen.getByText('Key Moments')).toBeInTheDocument();
      expect(screen.getByText('No key moments recorded.')).toBeInTheDocument();
      expect(
        screen.getByText(
          'Outcome recorded on turn 5: all enemies destroyed. No higher-priority tactical swing was detected in the event log.',
        ),
      ).toBeInTheDocument();
    });

    it('shows initial key moments before the show-more affordance', async () => {
      const user = userEvent.setup();
      render(
        <BattleSummary
          outcome={null}
          combatStats={null}
          keyMoments={[
            makeKeyMoment('moment-1', 2, 'First tactical swing'),
            makeKeyMoment('moment-2', 2, 'Second tactical swing'),
            makeKeyMoment('moment-3', 3, 'Third routine moment'),
            makeKeyMoment('moment-4', 3, 'Fourth routine moment'),
          ]}
        />,
      );

      expect(screen.getByText('First tactical swing')).toBeInTheDocument();
      expect(screen.getByText('Second tactical swing')).toBeInTheDocument();
      expect(screen.queryByText('Third routine moment')).toBeNull();

      await user.click(screen.getByRole('button', { name: /show 2 more/i }));

      expect(screen.getByText('Third routine moment')).toBeInTheDocument();
      expect(screen.getByText('Fourth routine moment')).toBeInTheDocument();
    });

    it('matches the turn-limit banner turn count to Battle Statistics', () => {
      const outcome = makeOutcome({ turnsPlayed: 10 });
      render(
        <>
          <ResultBanner
            winner="draw"
            reason="turn_limit"
            outcome={outcome}
            turnLimit={10}
          />
          <BattleSummary outcome={outcome} combatStats={null} keyMoments={[]} />
        </>,
      );

      expect(
        screen.getByText('Turn limit reached (10/10)'),
      ).toBeInTheDocument();
      expect(
        screen
          .getAllByText('Turns Played')
          .some((node) => node.parentElement?.textContent?.includes('10')),
      ).toBe(true);
    });
  });

  describe('Units Tab Content', () => {
    it('shows all units from both forces', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      await user.click(screen.getByRole('tab', { name: 'Units' }));

      expect(screen.getByText('Atlas AS7-D')).toBeInTheDocument();
      expect(screen.getByText('Centurion CN9-A')).toBeInTheDocument();
      expect(screen.getByText('Hunchback HBK-4G')).toBeInTheDocument();
    });

    it('shows unit status - Destroyed in red', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      await user.click(screen.getByRole('tab', { name: 'Units' }));

      const destroyedStatus = screen.getAllByText('Destroyed');
      expect(destroyedStatus.length).toBeGreaterThan(0);
    });

    it('shows unit status - Survived in green', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      await user.click(screen.getByRole('tab', { name: 'Units' }));

      expect(screen.getByText('Survived')).toBeInTheDocument();
    });

    it('shows pilot names when available', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      await user.click(screen.getByRole('tab', { name: 'Units' }));

      expect(screen.getByText('John Smith')).toBeInTheDocument();
      expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    });
  });

  describe('Damage Tab Content', () => {
    it('shows empty state when no damage events', async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);

      await user.click(screen.getByRole('tab', { name: 'Damage' }));

      expect(screen.getByText('No Damage Dealt')).toBeInTheDocument();
    });
  });

  describe('Timeline Tab Content', () => {
    const openTimeline = async () => {
      const user = userEvent.setup();
      render(<QuickGameResults />);
      await user.click(screen.getByRole('tab', { name: 'Timeline' }));
      return screen.getByRole('tabpanel', { name: 'Timeline' });
    };

    it('tells the battle by turns, as the battle log does', async () => {
      const panel = await openTimeline();

      expect(panel).toHaveTextContent(/Atlas AS7-D destroyed/);
      expect(panel).toHaveTextContent(/Game ended · Player wins/);
      expect(screen.getByRole('heading', { name: 'Turn 3' })).toBeVisible();
      expect(screen.getByRole('heading', { name: 'Turn 5' })).toBeVisible();
    });

    it('shows no event name of the code and no unit id', async () => {
      const game = createMockGame();
      useQuickGameStore.setState({
        game: {
          ...game,
          events: [
            ...game.events,
            {
              ...game.events[0],
              id: 'event-4',
              sequence: 4,
              type: GameEventType.InitiativeRolled,
              payload: {
                playerRoll: 9,
                opponentRoll: 4,
                winner: GameSide.Player,
                movesFirst: GameSide.Opponent,
              },
            },
            {
              ...game.events[0],
              id: 'event-5',
              sequence: 5,
              type: GameEventType.InitiativeOrderSet,
              payload: {
                winner: GameSide.Player,
                firstMover: GameSide.Opponent,
                secondMover: GameSide.Player,
              },
            },
          ] as IGameEvent[],
        },
      });
      const panel = await openTimeline();

      expect(panel).toHaveTextContent(/Initiative 9 vs 4\s*Opponent first/);
      expect(panel).not.toHaveTextContent(/[a-z]+_[a-z]+|unit-1/);
    });
  });

  describe('Result Banner', () => {
    it('shows Victory for player wins', () => {
      render(<QuickGameResults />);
      expect(screen.getByText('Victory!')).toBeInTheDocument();
    });

    it('shows victory reason', () => {
      render(<QuickGameResults />);
      expect(
        screen.getAllByText('all enemies destroyed').length,
      ).toBeGreaterThan(0);
    });
  });

  describe('Action Buttons', () => {
    it('renders play again buttons', () => {
      render(<QuickGameResults />);

      expect(screen.getByTestId('play-again-same-btn')).toBeInTheDocument();
      expect(screen.getByTestId('play-again-new-btn')).toBeInTheDocument();
      expect(screen.getByTestId('exit-btn')).toBeInTheDocument();
    });
  });

  describe('No Game State', () => {
    it('shows message when no game available', () => {
      useQuickGameStore.setState({ game: null });

      render(<QuickGameResults />);

      expect(
        screen.getByText('No game results to display.'),
      ).toBeInTheDocument();
    });
  });

  // ===========================================================================
  // Replay Library persist effect (Council-approved wire-up).
  //
  // The effect POSTs to `/api/replay-library/quick` once per `endedAt`
  // transition. The route + persist pipeline are exercised by their own
  // suites — these tests assert ONLY the component contract: fired once
  // with the right body, footer status reflects the POST result.
  // ===========================================================================
  describe('Replay Library persist effect', () => {
    let fetchMock: jest.MockedFunction<typeof fetch>;

    beforeEach(() => {
      fetchMock = jest
        .fn()
        .mockResolvedValue({ ok: true, status: 200 } as Response);
      global.fetch = fetchMock as typeof fetch;
    });

    afterEach(() => {
      global.fetch = originalFetch;
    });

    it('POSTs to /api/replay-library/quick exactly once with the correct body', async () => {
      render(<QuickGameResults />);

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/replay-library/quick',
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      // Body is a JSON string — parse and assert shape (gameId, events
      // array length, winner, aiVariant). The aiVariant source is
      // `game.scenarioConfig.enemyFaction` per Phase 2 Explore-Deep
      // verification — the mock game above doesn't define it, so we
      // expect the empty-string fallback.
      const callArgs = fetchMock.mock.calls[0];
      const init = callArgs[1] as RequestInit;
      const parsed = JSON.parse(init.body as string) as {
        gameId: string;
        events: unknown[];
        winner: string;
        aiVariant: string;
        bvTotal: number;
      };
      expect(parsed.gameId).toBe('test-game-1');
      expect(Array.isArray(parsed.events)).toBe(true);
      expect(parsed.events).toHaveLength(3);
      expect(parsed.winner).toBe('player');
      expect(parsed.aiVariant).toBe('');
      expect(parsed.bvTotal).toBe(3909);
    });

    function completedBattleSession(battleId: string): IGameSession {
      const created = createGameSession(
        {
          mapRadius: 10,
          turnLimit: 10,
          victoryConditions: ['destruction'],
          optionalRules: [],
        },
        [],
        { id: battleId, createdAt: '2026-05-08T00:00:00.000Z' },
      );
      const events = [
        ...created.events,
        createGameStartedEvent(battleId, 1, GameSide.Player),
        createGameEndedEvent(
          battleId,
          2,
          5,
          GamePhase.End,
          GameSide.Player,
          'destruction',
        ),
      ];
      return {
        ...created,
        events,
        currentState: {
          ...created.currentState,
          status: GameStatus.Completed,
          result: { winner: GameSide.Player, reason: 'destruction' },
        },
      } as IGameSession;
    }

    async function sentBody(): Promise<{ gameId: string; events: unknown[] }> {
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
      const init = fetchMock.mock.calls[0][1] as RequestInit;
      return JSON.parse(init.body as string) as {
        gameId: string;
        events: unknown[];
      };
    }

    it('sends the recording battle id after a linked tactical completion', async () => {
      const session = completedBattleSession('battle-linked-1');
      setMockGameState({
        ...createMockGame(),
        id: 'quick-wrapper-linked',
        status: GameStatus.Active,
        step: QuickGameStep.Playing,
        events: [],
        endedAt: null,
        activeTacticalSession: { id: 'battle-linked-1', mode: 'interactive' },
      });
      act(() => {
        useQuickGameStore
          .getState()
          .reconcileTacticalCompletion('quick-wrapper-linked', session);
      });
      expect(useQuickGameStore.getState().game?.endedAt).toBeTruthy();

      render(<QuickGameResults />);

      const body = await sentBody();
      expect(body.gameId).toBe('battle-linked-1');
      expect(body.events).toEqual(
        JSON.parse(
          JSON.stringify(
            session.events.map((event) => prepareEventForSerialization(event)),
          ),
        ),
      );
    });

    it('sends the recording battle id for an auto-resolved battle', async () => {
      const session = completedBattleSession('battle-auto-1');
      // Auto-resolve stores the engine session's events under the wrapper.
      setMockGameState({
        ...createMockGame(),
        id: 'quick-wrapper-auto',
        events: [...session.events],
      });

      render(<QuickGameResults />);

      const body = await sentBody();
      expect(body.gameId).toBe('battle-auto-1');
      expect(JSON.stringify(body.events)).toBe(
        JSON.stringify(
          session.events.map((event) => prepareEventForSerialization(event)),
        ),
      );
    });

    it('keeps the wrapper id for legacy history without a rules-bearing opening', async () => {
      const game = createMockGame();
      setMockGameState({
        ...game,
        events: [
          {
            ...game.events[0],
            id: 'legacy-created',
            type: GameEventType.GameCreated,
            gameId: 'legacy-battle',
            sequence: 0,
            payload: {
              config: {
                mapRadius: 10,
                turnLimit: 10,
                victoryConditions: ['destruction'],
                optionalRules: [],
              },
              units: [],
            },
          },
          ...game.events,
        ],
      });

      render(<QuickGameResults />);

      expect((await sentBody()).gameId).toBe('test-game-1');
    });

    /** Session storage restores history as untyped JSON, so a malformed
     * opening reaches the request builder exactly as stored. */
    function restoredOpening(fields: Record<string, unknown>): IGameEvent {
      return JSON.parse(
        JSON.stringify({
          id: 'restored-created',
          type: GameEventType.GameCreated,
          gameId: 'restored-battle',
          sequence: 0,
          timestamp: '2025-01-01T00:00:00Z',
          turn: 0,
          phase: GamePhase.Initiative,
          ...fields,
        }),
      );
    }

    // The request id falls back to the wrapper id, so the serializer's own
    // refusal of the opening is what the caller sees, never a lookup crash.
    it.each([
      ['a null opening payload', { payload: null }],
      ['a missing opening payload', { payload: undefined }],
      ['a null opening config', { payload: { config: null, units: [] } }],
    ])(
      'refuses %s through the serializer',
      (_label, fields: Record<string, unknown>) => {
        const game = createMockGame();
        const events = [restoredOpening(fields), ...game.events];

        const build = () => buildReplayLibraryPayload({ ...game, events });

        expect(build).toThrow(UnreadableStoredEventError);
        expect(build).toThrow(/restored-created/);
      },
    );

    it('does NOT fire when the game is null (no game terminal state)', async () => {
      setMockGameState(null);

      render(<QuickGameResults />);

      // Wait one render-tick worth of microtasks so a stray fetch would
      // surface — then assert the mock was never called.
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('renders the saved status copy after a successful persist', async () => {
      render(<QuickGameResults />);

      await waitFor(() => {
        expect(
          screen.getByTestId('quick-game-persist-status'),
        ).toHaveTextContent(/saved to/i);
      });
    });

    it('renders the saved status copy after StrictMode replays the persist effect', async () => {
      let resolveFetch: ((response: Response) => void) | undefined;
      fetchMock.mockImplementation(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          }),
      );

      render(
        <React.StrictMode>
          <QuickGameResults />
        </React.StrictMode>,
      );

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });

      expect(resolveFetch).toBeDefined();
      await act(async () => {
        resolveFetch?.({ ok: true, status: 200 } as Response);
      });

      await waitFor(() => {
        expect(
          screen.getByTestId('quick-game-persist-status'),
        ).toHaveTextContent(/saved to/i);
      });
    });

    it('renders the failed status copy when the API returns non-OK', async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500 } as Response);

      render(<QuickGameResults />);

      await waitFor(() => {
        expect(
          screen.getByTestId('quick-game-persist-status'),
        ).toHaveTextContent(/replay save failed/i);
      });
    });
  });
});

describe('BattleSummary without a session', () => {
  it('claims no loss count it cannot know', () => {
    setMockGameState(createMockGame());
    render(<BattleSummary outcome={null} combatStats={null} keyMoments={[]} />);

    for (const label of ['Your Losses', 'Enemy Losses', 'Destroyed Units']) {
      expect(screen.getByText(label).parentElement).not.toHaveTextContent(/\d/);
    }
  });
});
