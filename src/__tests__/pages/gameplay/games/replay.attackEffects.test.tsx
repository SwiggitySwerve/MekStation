/**
 * Standalone replay route — load recovery and AttackEffectsLayer integration
 * for `add-replay-step-and-effect-animations` (tactical-map-interface
 * delta — "Attack Effects Layer In Replay Surfaces"):
 *
 *   - Standalone replay route mounts the attack effects layer
 *
 * Like the quick-game replay test, `<HexMapDisplay>` forwards
 * `mapId='replay'` to its internal `<AttackEffectsLayer>` mount on
 * line 463 of HexMapDisplay.tsx. We mock HexMapDisplay so we can
 * assert the forwarding contract and a single layer mount when an
 * uploaded event log is active. The page's center-pane placeholder
 * (rendered when no upload + no DB events) intentionally does NOT
 * mount the layer, matching the spec's empty-state behavior.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import React from 'react';

import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  IGameCreatedPayload,
  IGameEvent,
  IGameUnit,
  MovementType,
} from '@/types/gameplay';
import {
  REPLAY_FIDELITY_READER_MAX_QUERY,
  REPLAY_FIDELITY_READER_MAX_VERSION,
} from '@/types/gameplay/ReplayFidelityVersion';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockAttack,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';
import { TURN_STAGE_NAMES } from '@/utils/gameplay/turnStageNames';

// =============================================================================
// Mocks — HexMapDisplay captures forwarded props with a stable testid
// for the `<AttackEffectsLayer>` mount inside it (HexMapDisplay.tsx
// line 463 forwards `mapId` + `events` + `tokens` to the layer).
// =============================================================================

jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: (props: {
    mapId?: string;
    projectionMode?: string;
    radius: number;
    tokens: readonly { unitId: string }[];
    events?: readonly { id: string }[];
  }) => (
    <div
      data-testid="hex-map-display-mock"
      data-projection={props.projectionMode}
      data-map-id={props.mapId}
      data-token-count={props.tokens.length}
    >
      <div
        data-testid="attack-effects-layer-mock"
        data-map-id={props.mapId}
        data-event-count={props.events?.length ?? 0}
      />
    </div>
  ),
}));

// Stub Next router so the page renders without a Next stack.
const mockRouterPush = jest.fn();
let mockGameId = 'g-replay-test';
const mockDemoRecording = jest.fn<Promise<readonly IGameEvent[]>, []>();
jest.mock('@/engine/demoBattle', () => ({
  createDemoRecording: () => mockDemoRecording(),
}));
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    query: { id: mockGameId },
    pathname: '/gameplay/games/[id]/replay',
    isReady: true,
  }),
}));

// A game replay must never open an independent local audit timeline.
jest.mock('@/hooks/audit', () => ({
  ...jest.requireActual('@/hooks/audit'),
  useGameTimeline: jest.fn(),
}));

// Stub the JsonlFileLoader so the test can synchronously promote
// uploaded events via the captured `onEventsLoaded` callback. The real
// loader's drag-drop UI is not the surface under test here.
const capturedLoader: {
  onEventsLoaded?: (events: readonly IGameEvent[], filename: string) => void;
} = {};
jest.mock('@/components/audit/replay', () => {
  const actual = jest.requireActual('@/components/audit/replay');
  return {
    ...actual,
    JsonlFileLoader: (props: {
      onEventsLoaded: (events: readonly IGameEvent[], filename: string) => void;
      onClearUpload: () => void;
      uploadedFilename: string | null;
      loadedLabel?: string;
      clearAriaLabel?: string;
    }) => {
      capturedLoader.onEventsLoaded = props.onEventsLoaded;
      return (
        <div
          data-testid="jsonl-loader-mock"
          data-source={props.loadedLabel}
          data-clear-name={props.clearAriaLabel}
        >
          {props.uploadedFilename && (
            <button onClick={props.onClearUpload}>
              Clear {props.uploadedFilename}
            </button>
          )}
        </div>
      );
    },
  };
});

// =============================================================================
// Fixture helpers
// =============================================================================

function makeUnit(
  overrides: Partial<IGameUnit> & Pick<IGameUnit, 'id' | 'name' | 'side'>,
): IGameUnit {
  return {
    unitRef: 'atlas-as7-d',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    ...overrides,
  };
}

function makeEvent(
  overrides: Partial<IGameEvent> &
    Pick<IGameEvent, 'type' | 'payload' | 'sequence'>,
): IGameEvent {
  return {
    id: `evt-${overrides.sequence}`,
    gameId: 'g-replay-test',
    timestamp: '2026-05-09T00:00:00.000Z',
    turn: 1,
    phase: GamePhase.Movement,
    side: GameSide.Player,
    ...overrides,
  };
}

function makeStandardEvents(): readonly IGameEvent[] {
  const gameCreated: IGameCreatedPayload = {
    config: {
      mapRadius: 17,
      turnLimit: 0,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    units: [
      makeUnit({ id: 'player-1', name: 'Atlas AS7-D', side: GameSide.Player }),
      makeUnit({
        id: 'opponent-1',
        name: 'Stalker STK-3F',
        side: GameSide.Opponent,
      }),
    ],
  };
  return [
    makeEvent({
      sequence: 0,
      type: GameEventType.GameCreated,
      payload: gameCreated,
      phase: GamePhase.Initiative,
    }),
  ];
}

// =============================================================================
// Tests
// =============================================================================

import GameReplayPage from '@/pages/gameplay/games/[id]/replay';

function matchResponse(status: number, log = makeStandardEvents()): Response {
  const response: Pick<Response, 'ok' | 'status' | 'json'> = {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue({ log }),
  };
  return response as Response;
}

function makeUploadedEvents(): readonly IGameEvent[] {
  return [
    ...makeStandardEvents(),
    makeEvent({ sequence: 1, type: GameEventType.TurnStarted, payload: {} }),
  ];
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mockGameId = 'g-replay-test';
  capturedLoader.onEventsLoaded = undefined;
  jest.spyOn(global, 'fetch').mockResolvedValue(matchResponse(404));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Standalone replay route — AttackEffectsLayer integration', () => {
  describe('spec scenario: Standalone replay route mounts the attack effects layer', () => {
    it('mounts exactly one AttackEffectsLayer element after an event log is uploaded', async () => {
      render(<GameReplayPage />);
      await screen.findByTestId('jsonl-loader-mock');

      // Upload-mode is off initially — placeholder renders, no layer.
      expect(
        screen.queryByTestId('attack-effects-layer-mock'),
      ).not.toBeInTheDocument();

      // Promote the captured upload callback to push the events into the
      // page's upload-mode state. The page's hex-map projection then has
      // tokens and the AttackEffectsLayer mount becomes visible.
      const events = makeStandardEvents();
      act(() => {
        capturedLoader.onEventsLoaded?.(events, 'sample.jsonl');
      });

      const layers = screen.getAllByTestId('attack-effects-layer-mock');
      expect(layers).toHaveLength(1);
    });

    it('passes a replay-scoped mapId that does NOT collide with live-play default-map', async () => {
      render(<GameReplayPage />);
      await screen.findByTestId('jsonl-loader-mock');

      const events = makeStandardEvents();
      act(() => {
        capturedLoader.onEventsLoaded?.(events, 'sample.jsonl');
      });

      const layer = screen.getByTestId('attack-effects-layer-mock');
      expect(layer).toHaveAttribute('data-map-id', 'replay');
      expect(layer.getAttribute('data-map-id')).not.toBe('default-map');
      expect(layer.getAttribute('data-map-id')).not.toBe('quickgame-replay');
    });

    it('forwards only events up to the replay cursor into AttackEffectsLayer and clears on rewind', async () => {
      render(<GameReplayPage />);
      await screen.findByTestId('jsonl-loader-mock');

      const events = makeUploadedEvents();
      act(() => {
        capturedLoader.onEventsLoaded?.(events, 'sample.jsonl');
      });

      const layer = screen.getByTestId('attack-effects-layer-mock');
      // Stopped at sequence 0: future sequence 1 event is not leaked.
      expect(layer).toHaveAttribute('data-event-count', '1');

      fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
      expect(layer).toHaveAttribute('data-event-count', '2');

      fireEvent.click(screen.getByRole('button', { name: /step backward/i }));
      expect(layer).toHaveAttribute('data-event-count', '1');
    });
  });
});

/** @spec openspec/specs/quick-session/spec.md */
describe('Standalone replay load recovery', () => {
  // @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
  it('counts visible events separately from the original sequence number', async () => {
    const log = makeUploadedEvents().map((event, index) => ({
      ...event,
      sequence: index === 0 ? 10 : 87,
    }));
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200, log));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    const detail = screen.getByRole('region', { name: 'Current event' });
    expect(detail).toHaveTextContent(/Event\s*1\s*\/\s*2/);
    expect(detail).toHaveTextContent('#10');
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    expect(detail).toHaveTextContent(/Event\s*2\s*\/\s*2/);
    expect(detail).toHaveTextContent('#87');
  });

  it('reports only the shot and mount known at this cursor, including after a rewind', async () => {
    const attack = {
      gameId: mockGameId,
      turn: 1,
      attackerId: 'player-1',
      targetId: 'opponent-1',
      toHitNumber: 7,
    };
    const mount = (sequence: number, weaponName: string, reverse = false) =>
      createAttackDeclaredEvent({
        ...attack,
        sequence,
        ...(reverse
          ? { attackerId: attack.targetId, targetId: attack.attackerId }
          : {}),
        weapons: ['mount'],
        modifiers: [],
        weaponAttacks: [{ weaponId: 'mount', weaponName, damage: 5, heat: 3 }],
      });
    const log = [
      ...makeStandardEvents(),
      mount(9, 'Medium Laser'),
      mount(12, 'Opposing weapon', true),
      createAttackResolvedEvent({
        ...attack,
        sequence: 47,
        weaponId: 'mount',
        hit: true,
        location: 'left_torso',
        damage: 5,
        roll: 9,
      }),
      mount(84, 'Later weapon'),
    ];
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200, log));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    const detail = screen.getByRole('region', { name: 'Current event' });
    const next = screen.getByRole('button', { name: /step forward/i });
    const checkShot = () => {
      expect(detail).toHaveTextContent('#47');
      expect(detail).toHaveTextContent(
        /Atlas AS7-D.*Medium Laser hit Stalker STK-3F/,
      );
      expect(detail).toHaveTextContent('rolled 9, needed 7+');
      expect(detail).toHaveTextContent('5 damage to Left Torso');
      expect(detail).not.toHaveTextContent(
        /attackerId|targetId|weaponId|Opposing|Later/,
      );
    };
    for (let i = 0; i < 3; i++) fireEvent.click(next);
    checkShot();
    fireEvent.click(next);
    expect(detail).toHaveTextContent('#84');
    expect(detail).not.toHaveTextContent('5 damage');
    fireEvent.click(screen.getByRole('button', { name: /step backward/i }));
    checkShot();
  });

  it('tells the battle in sentences and opens any event from the full list', async () => {
    // jsdom has no scrolling.
    Element.prototype.scrollIntoView = jest.fn();
    const log = [
      ...makeStandardEvents(),
      makeEvent({
        sequence: 60,
        type: GameEventType.MovementDeclared,
        payload: {
          unitId: 'player-1',
          from: { q: 0, r: -2 },
          to: { q: -1, r: 0 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 3,
          heatGenerated: 1,
        },
      }),
      makeEvent({
        sequence: 70,
        phase: GamePhase.Heat,
        type: GameEventType.HeatGenerated,
        payload: {
          unitId: 'opponent-1',
          amount: 2,
          source: 'movement',
          newTotal: 6,
        },
      }),
    ];
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200, log));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    fireEvent.click(screen.getByRole('button', { name: 'Battle Log' }));
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Atlas Walked 3 MP',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Current Event' }));
    const detail = screen.getByRole('region', { name: 'Current event' });
    expect(detail).toHaveTextContent('#60');
    expect(detail).toHaveTextContent('From 0,-2 to -1,0');
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    expect(detail).toHaveTextContent(
      'Stalker STK-3F Heat +2 from moving (total: 6)',
    );
    expect(detail).not.toHaveTextContent(/unitId|opponent-1|amount|source/);
  });

  it('uses only the chosen game recording, with no parallel browser audit reader', async () => {
    const audit = jest.requireMock('@/hooks/audit');
    audit.useGameTimeline.mockClear();
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    expect(audit.useGameTimeline).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('starts the new recording at its own opening after switching from a later event', async () => {
    jest
      .mocked(global.fetch)
      .mockResolvedValueOnce(matchResponse(200, makeUploadedEvents()));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    const next = () => screen.getByRole('button', { name: /step forward/i });
    fireEvent.click(next());
    expect(next()).toBeDisabled();
    act(() =>
      capturedLoader.onEventsLoaded?.(makeUploadedEvents(), 'second.jsonl'),
    );
    expect(next()).toBeEnabled();
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    fireEvent.click(next());
    fireEvent.click(screen.getByRole('button', { name: 'Clear second.jsonl' }));
    expect(next()).toBeEnabled();
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
  });

  it('does not carry a local file or a playing cursor across game routes', async () => {
    jest
      .mocked(global.fetch)
      .mockResolvedValueOnce(matchResponse(200, makeUploadedEvents()));
    const view = render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    act(() =>
      capturedLoader.onEventsLoaded?.(makeUploadedEvents(), 'private.jsonl'),
    );
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    mockGameId = 'missing-game';
    view.rerender(<GameReplayPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/not found/i);
    expect(screen.queryByTestId('replay-loaded-source')).toBeNull();
    expect(screen.queryByTestId('attack-effects-layer-mock')).toBeNull();
  });
  it('opens the current demo without a persisted match and supports stepping it', async () => {
    mockGameId = 'demo';
    mockDemoRecording.mockResolvedValue(makeUploadedEvents());
    render(<GameReplayPage />);
    const layer = await screen.findByTestId('attack-effects-layer-mock');
    expect(mockDemoRecording).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('jsonl-loader-mock')).toHaveAttribute(
      'data-clear-name',
      'Clear demo replay',
    );
    expect(screen.getByTestId('jsonl-loader-mock')).not.toHaveAttribute(
      'data-source',
      'Loaded from match log',
    );
    expect(screen.getByTestId('hex-map-display-mock')).toHaveAttribute(
      'data-projection',
      'tabletop',
    );
    expect(global.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/matches/demo'),
    );
    expect(layer).toHaveAttribute('data-event-count', '1');
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    expect(layer).toHaveAttribute('data-event-count', '2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  it('shows a missing banner and retry while keeping file upload available', async () => {
    render(<GameReplayPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/not found/i);
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(screen.getByTestId('jsonl-loader-mock')).toBeInTheDocument();
    expect(
      screen.queryByText('Loading game replay...'),
    ).not.toBeInTheDocument();
  });

  it.each(['HTTP 500', 'network rejection', 'invalid JSON'])(
    '%s shows a retryable error',
    async (failure) => {
      const request = jest.mocked(global.fetch);
      if (failure === 'network rejection') {
        request.mockRejectedValueOnce(new Error('offline'));
      } else {
        const response = matchResponse(failure === 'HTTP 500' ? 500 : 200);
        if (failure === 'invalid JSON') {
          jest
            .mocked(response.json)
            .mockRejectedValueOnce(new SyntaxError('invalid JSON'));
        }
        request.mockResolvedValueOnce(response);
      }
      render(<GameReplayPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /could not load/i,
      );
      expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    },
  );

  it('retries the recording once while pending and recovers playback', async () => {
    const pending = deferred<Response>();
    const request = jest.mocked(global.fetch);
    request
      .mockResolvedValueOnce(matchResponse(404))
      .mockReturnValueOnce(pending.promise);
    render(<GameReplayPage />);
    const retry = await screen.findByRole('button', { name: 'Retry' });

    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(screen.getByRole('button', { name: 'Retrying...' })).toBeDisabled();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(
      `/api/matches/g-replay-test?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );

    await act(async () => pending.resolve(matchResponse(200)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from match log',
    );
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
  });

  it('remains retryable when another attempt fails', async () => {
    const request = jest.mocked(global.fetch);
    request
      .mockResolvedValueOnce(matchResponse(404))
      .mockResolvedValueOnce(matchResponse(500));
    render(<GameReplayPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/could not load/i),
    );
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('lets an upload replace a failed match log and restores the warning on clear', async () => {
    render(<GameReplayPage />);
    await screen.findByRole('alert');
    act(() =>
      capturedLoader.onEventsLoaded?.(makeStandardEvents(), 'upload.jsonl'),
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from file',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear upload.jsonl' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/not found/i);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('preserves upload precedence and restores the persisted source on clear', async () => {
    const persisted = makeStandardEvents();
    jest
      .mocked(global.fetch)
      .mockResolvedValueOnce(matchResponse(200, persisted));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
    act(() =>
      capturedLoader.onEventsLoaded?.(makeUploadedEvents(), 'upload.jsonl'),
    );

    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from file',
    );
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '2',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear upload.jsonl' }));
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    expect(
      screen.getByRole('button', { name: /step forward/i }),
    ).toBeDisabled();
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from match log',
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps an upload active when a pending retry supplies persisted events', async () => {
    const pending = deferred<Response>();
    jest
      .mocked(global.fetch)
      .mockResolvedValueOnce(matchResponse(404))
      .mockReturnValueOnce(pending.promise);
    render(<GameReplayPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    const events = makeStandardEvents();
    act(() =>
      capturedLoader.onEventsLoaded?.(makeUploadedEvents(), 'upload.jsonl'),
    );
    await act(async () => pending.resolve(matchResponse(200, events)));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from file',
    );
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    fireEvent.click(screen.getByRole('button', { name: /step forward/i }));
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '2',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear upload.jsonl' }));
    expect(screen.getByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from match log',
    );
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    expect(
      screen.getByRole('button', { name: /step forward/i }),
    ).toBeDisabled();
  });

  it('ignores a previous game response whose JSON finishes after navigation', async () => {
    const stale = deferred<{ log: readonly IGameEvent[] }>();
    const response = matchResponse(200);
    jest.mocked(response.json).mockReturnValueOnce(stale.promise);
    jest
      .mocked(global.fetch)
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(matchResponse(404));
    const { rerender } = render(<GameReplayPage />);
    await waitFor(() => expect(response.json).toHaveBeenCalled());

    mockGameId = 'next-game';
    rerender(<GameReplayPage />);
    await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(2));
    await act(async () => stale.resolve({ log: makeStandardEvents() }));

    expect(
      screen.queryByTestId('replay-loaded-source'),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/not found/i);
  });
});

/**
 * Row 2.1.7 (D-8 reader side). The page declares this build's reader
 * maximum on the match-log request, and refuses a log stamped above it
 * before any replay state exists. The non-OK branch is not changed by
 * this row, so a 409 here is what every page since 0230bd7ec shows.
 */
describe('Standalone replay replay-fidelity reader gate', () => {
  function stampedLog(version: number): readonly IGameEvent[] {
    return makeStandardEvents().map((event) =>
      event.type === GameEventType.GameCreated
        ? ({
            ...event,
            payload: { replayFidelityVersion: version, ...event.payload },
          } as IGameEvent)
        : event,
    );
  }

  function expectNoReplayState(): void {
    expect(
      screen.queryByTestId('replay-loaded-source'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('attack-effects-layer-mock'),
    ).not.toBeInTheDocument();
  }

  it("sends this build's reader maximum on the match-log request", async () => {
    render(<GameReplayPage />);
    await screen.findByRole('alert');
    expect(global.fetch).toHaveBeenCalledWith(
      `/api/matches/g-replay-test?${REPLAY_FIDELITY_READER_MAX_QUERY}`,
    );
  });

  it('a 409 reload-required answer shows the existing load-failure banner and builds no state', async () => {
    const refused: Pick<Response, 'ok' | 'status' | 'json'> = {
      ok: false,
      status: 409,
      json: jest.fn().mockResolvedValue({
        error: 'reload-required: Reload this tab to open this match.',
      }),
    };
    jest.mocked(global.fetch).mockResolvedValueOnce(refused as Response);
    render(<GameReplayPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the replay. Retry or load a .jsonl file.',
    );
    expectNoReplayState();
  });

  it.each([3, 4, REPLAY_FIDELITY_READER_MAX_VERSION + 1])(
    'rejects incomplete or unsupported producer %i before building replay state',
    async (version) => {
      jest
        .mocked(global.fetch)
        .mockResolvedValueOnce(matchResponse(200, stampedLog(version)));
      render(<GameReplayPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not load the replay. Retry or load a .jsonl file.',
      );
      expectNoReplayState();
    },
  );

  function recordedLog(sequencedTurns: boolean) {
    const { config, units } = makeStandardEvents()[0]
      .payload as IGameCreatedPayload;
    return createGameSession({ ...config, seed: 91 }, units, {
      id: 'g-replay-test',
      sequencedTurns,
    }).events;
  }

  it.each([
    ['an unstamped v1 log', makeStandardEvents()],
    ['a v2 log', stampedLog(2)],
    ['a recorded v3 log', recordedLog(false)],
    ['an alternating v4 log', recordedLog(true)],
  ])('loads %s within the reader maximum', async (_label, log) => {
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200, log));
    render(<GameReplayPage />);

    expect(await screen.findByTestId('replay-loaded-source')).toHaveTextContent(
      'Loaded from match log',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
  });
});

/**
 * The readout names the cursor's own turn and player-facing stage
 * (TURN_STAGE_NAMES), never a later phase, at real v4 lock and reveal
 * events, and a stopped replay sent to its end no longer says to press Play.
 * @spec openspec/changes/version-battle-turn-sequence/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */
describe('Standalone replay turn and phase readout', () => {
  const STAGES = Object.values(TURN_STAGE_NAMES).join('|');
  const READOUT = new RegExp(`^Turn (\\d+)[^A-Za-z0-9]*(${STAGES})$`);

  // Same recipe as sequencedPhysical.test.ts: one walked turn, both sides
  // lock movement, then both lock (empty) attacks so the reveal is recorded.
  function playedV4Log(): readonly IGameEvent[] {
    const units = [turnUnit('p'), turnUnit('o')];
    const config = {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['elimination'],
      seed: 12,
    };
    let s = startGame(
      createGameSession(config, units, {
        id: 'g-replay-test',
        sequencedTurns: true,
      }),
      GameSide.Player,
    );
    s = rollInitiative(s, undefined, () => 4);
    s = advancePhase(chooseFirstMover(s, GameSide.Player, GameSide.Player));
    for (const { id } of units) {
      const to = { q: 0, r: id === 'p' ? 0 : -1 };
      const facing = id === 'p' ? Facing.North : Facing.South;
      const from = s.currentState.units[id].position;
      s = declareMovement(s, id, from, to, facing, MovementType.Walk, 3, 1);
      s = lockMovement(s, id);
    }
    s = advancePhase(lockAttack(lockAttack(advancePhase(s), 'p'), 'o'));
    return s.events;
  }

  function readout(): { turn: number; stage: string } {
    const [element] = screen.getAllByText(
      (_, el) =>
        !!el &&
        READOUT.test(el.textContent?.trim() ?? '') &&
        Array.from(el.children).every(
          (child) => !READOUT.test(child.textContent?.trim() ?? ''),
        ),
    );
    const [, turn, stage] = READOUT.exec(element.textContent!.trim())!;
    return { turn: Number(turn), stage };
  }

  function stepTo(from: number, to: number): void {
    const name = to > from ? /step forward/i : /step backward/i;
    for (let i = from; i !== to; i += to > from ? 1 : -1) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
  }

  function expectCursor(index: number, stage: string): void {
    expect(readout()).toEqual({ turn: 1, stage });
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      String(index + 1),
    );
  }

  async function renderLog(log: readonly IGameEvent[]): Promise<void> {
    jest.mocked(global.fetch).mockResolvedValueOnce(matchResponse(200, log));
    render(<GameReplayPage />);
    await screen.findByTestId('replay-loaded-source');
  }

  it('shows the cursor turn and stage at v4 lock and reveal events, and after seeking back', async () => {
    const log = playedV4Log();
    const at = (type: GameEventType) =>
      log.findIndex((event) => event.type === type);
    const moveLock = at(GameEventType.MovementLocked);
    const attackLock = at(GameEventType.AttackLocked);
    const reveal = at(GameEventType.AttacksRevealed);
    expect([moveLock, attackLock, reveal].every((i) => i > 0)).toBe(true);
    expect(moveLock < attackLock && attackLock < reveal).toBe(true);
    expect(log[reveal]).toMatchObject({
      turn: 1,
      phase: GamePhase.WeaponAttack,
    });
    await renderLog(log);

    const movement = TURN_STAGE_NAMES[GamePhase.Movement];
    const shooting = TURN_STAGE_NAMES[GamePhase.WeaponAttack];
    stepTo(0, moveLock);
    expectCursor(moveLock, movement);
    expect(screen.queryByText(new RegExp(shooting))).not.toBeInTheDocument();
    stepTo(moveLock, attackLock);
    expectCursor(attackLock, shooting);
    stepTo(attackLock, reveal);
    expectCursor(reveal, shooting);

    stepTo(reveal, moveLock);
    expectCursor(moveLock, movement);
    expect(screen.queryByText(new RegExp(shooting))).not.toBeInTheDocument();
  });

  it('stops telling a stopped replay sent to its last event to press Play', async () => {
    const log = playedV4Log();
    await renderLog(log);
    expect(screen.getByText('Press Play to start')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /go to end/i }));

    expect(screen.queryByText('Press Play to start')).not.toBeInTheDocument();
    const last = log[log.length - 1];
    expect(readout()).toEqual({
      turn: last.turn,
      stage: TURN_STAGE_NAMES[last.phase],
    });
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      String(log.length),
    );
  });

  // useSharedReplayPlayer.stop() resets to index 0 and 'stopped'; jumpToIndex keeps
  // the playback state. Both Stop and Go to start should reset the cursor.
  it('lets Stop return a stopped replay moved to its end back to the opening event', async () => {
    const log = playedV4Log();
    await renderLog(log);
    const stageText = () =>
      screen.queryByTestId('replay-current-stage')?.textContent ?? null;
    const opening = stageText();
    const stop = () => screen.getByRole('button', { name: /^stop$/i });
    expect(stop()).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /go to end/i }));
    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      String(log.length),
    );
    expect(stop()).toBeEnabled();

    fireEvent.click(stop());

    expect(screen.getByTestId('attack-effects-layer-mock')).toHaveAttribute(
      'data-event-count',
      '1',
    );
    expect(stageText()).toBe(opening);
    expect(screen.getByText('Press Play to start')).toBeInTheDocument();
    expect(screen.queryByText('Paused')).not.toBeInTheDocument();
    expect(stop()).toBeDisabled();
  });
});
