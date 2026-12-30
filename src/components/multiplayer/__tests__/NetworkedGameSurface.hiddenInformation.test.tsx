/** The hosted board of a battle that arrives as a view of what one knows. */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import {
  framesFor,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { foggedContactOf } from '@/lib/battle-session/fogView/foggedContact';
import { KnowledgeTrail } from '@/lib/battle-session/fogView/knowledgeTrail';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { FOG_FRAME_TYPE, type FogAudience } from '@/types/gameplay/FogView';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';

import type { INetworkedGameSurfaceProps } from '../NetworkedGameSurface';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

const RECORD = hostedFogBattle('fog-match');
const endOf = (record: readonly IGameEvent[]): number =>
  record.findIndex(({ type }) => type === GameEventType.GameEnded);
const END = endOf(RECORD);

/** The frames of the whole battle: each one depends only on what came before. */
const FRAMES = new Map<FogAudience, ReturnType<typeof framesFor>>();
function battleFrames(audience: FogAudience): ReturnType<typeof framesFor> {
  const frames = FRAMES.get(audience) ?? framesFor(audience, RECORD);
  FRAMES.set(audience, frames);
  return frames;
}

/**
 * The battle on the device of `audience` after `steps` recorded events. The
 * last one brings the full record, in which every event has its recorded id.
 */
function mirror(
  audience: FogAudience,
  steps: number,
  record = RECORD,
): IGameSession {
  const end = endOf(record);
  const frames =
    record === RECORD ? battleFrames(audience) : framesFor(audience, record);
  const events = frames.slice(0, steps).flatMap((frame, sequence) =>
    frame
      ? [
          {
            ...record[sequence]!,
            sequence,
            type: FOG_FRAME_TYPE,
            payload:
              sequence === end
                ? { ...frame, record: record.slice(0, end + 1) }
                : frame,
          } as unknown as IGameEvent,
        ]
      : [],
  );
  const result = buildMirrorSessionGated(events);
  if (result.kind !== 'view' && result.kind !== 'session')
    throw new Error(result.kind);
  return result.session;
}

/** The first moment at which `is` holds for what the audience knows. */
function firstWhen(
  audience: FogAudience,
  is: (session: IGameSession) => boolean,
): IGameSession {
  for (let steps = 2; steps < END; steps += 1) {
    const session = mirror(audience, steps);
    if (is(session)) return session;
  }
  throw new Error('It never happens in this battle.');
}

function board(
  session: IGameSession,
  audience: FogAudience,
  send = jest.fn<boolean, [IGameIntent]>(() => true),
  seats: INetworkedGameSurfaceProps['seats'] = [],
) {
  const spectator = audience === 'watcher';
  return (
    <NetworkedGameSurface
      mirrorSession={session}
      mirrorEvents={session.events}
      seats={seats}
      playerId={spectator ? 'watcher' : 'blue'}
      verifiedLocalSide={spectator ? undefined : audience}
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      fitViewport
      spectator={spectator}
    />
  );
}

function show(session: IGameSession, audience: FogAudience) {
  return render(board(session, audience));
}

const tokenIds = () =>
  screen
    .queryAllByTestId(/^unit-token-/)
    .map((token) => token.getAttribute('data-testid')!.slice(11));

describe('the board of a battle with hidden information', () => {
  it.each([
    [GamePhase.Movement, 'Lock Movement'],
    [GamePhase.WeaponAttack, 'Lock Shooting'],
  ] as const)(
    'waits for an unseen opponent before %s can close',
    (phase, label) => {
      const side = GameSide.Player;
      const waiting = firstWhen(
        side,
        ({ currentState: state }) =>
          state.phase === phase &&
          state.fogView?.activeSide === GameSide.Opponent &&
          state.fogView.activeUnitId === null,
      );
      expect(canAdvancePhase(waiting)).toBe(false);
      const send = jest.fn<boolean, [IGameIntent]>(() => true);
      const { rerender } = render(board(waiting, side, send));
      expect(screen.getByTestId('compact-pending')).toBeVisible();
      const action = screen.getByTestId('sp-advance-phase-button');
      fireEvent.click(action);
      expect(send).not.toHaveBeenCalled();
      expect(action).toBeDisabled();
      expect(action).toHaveAccessibleName('Waiting for opponent');
      expect(action.closest('[role="status"]')).toBeVisible();
      expect(screen.getByTestId('compact-status')).toHaveAccessibleDescription(
        /The enemy acts next/,
      );

      const done = firstWhen(
        side,
        (session) =>
          session.currentState.phase === phase && canAdvancePhase(session),
      );
      rerender(board(done, side, send));
      const lock = screen.getByRole('button', { name: label });
      expect(lock).toBeEnabled();
      fireEvent.click(lock);
      expect(send).toHaveBeenCalledTimes(1);
      expect(toServerIntent(send.mock.calls[0][0])).toEqual({
        kind: 'AdvancePhase',
      });
    },
  );

  it('clears the count when the phase closes with contacts out of sight', () => {
    const side = GameSide.Player;
    const done = firstWhen(
      side,
      ({ currentState: state }) =>
        state.phase === GamePhase.WeaponAttack &&
        state.fogView?.activeSide === null &&
        Object.values(state.fogView.contacts).some((contact) => !contact.seen),
    );
    // The same contacts and locks can precede the last unseen order.
    // Only the side named by the host distinguishes these views.
    const waiting: IGameSession = {
      ...done,
      currentState: {
        ...done.currentState,
        fogView: {
          ...done.currentState.fogView!,
          activeSide: GameSide.Opponent,
        },
      },
    };
    expect(canAdvancePhase(waiting)).toBe(false);
    const { rerender } = show(waiting, side);
    expect(screen.getByTestId('compact-pending')).toBeVisible();
    expect(canAdvancePhase(done)).toBe(true);
    rerender(board(done, side));
    expect(screen.queryByTestId('compact-pending')).toBeNull();
  });

  it('names the one player across from the seat list, also while unseen', () => {
    const side = GameSide.Player;
    const waiting = firstWhen(
      side,
      ({ currentState: state }) =>
        state.phase === GamePhase.Movement &&
        state.fogView?.activeSide === GameSide.Opponent &&
        state.fogView.activeUnitId === null,
    );
    const seat = (
      name: string,
      playerId: string,
      displayName: string,
      kind: 'human' | 'ai' = 'human',
    ) => ({
      slotId: `${name.toLowerCase()}-1`,
      side: name,
      seatNumber: 1,
      occupant: { playerId, displayName },
      kind,
      ready: true,
    });
    const mine = seat('Alpha', 'blue', 'Cal');
    const { rerender } = render(
      board(waiting, side, undefined, [mine, seat('Bravo', 'red', 'Dana')]),
    );
    const action = screen.getByTestId('sp-advance-phase-button');
    expect(action).toHaveAccessibleName('Waiting for Dana');
    expect(action).toHaveTextContent('Dana’s Turn');

    rerender(
      board(waiting, side, undefined, [mine, seat('Bravo', 'next', 'Robin')]),
    );
    expect(action).toHaveAccessibleName('Waiting for Robin');

    rerender(
      board(waiting, side, undefined, [mine, seat('Bravo', 'bot', 'X', 'ai')]),
    );
    // The lobby side is public. The AI seat's name and the unseen unit are not.
    expect(action).toHaveTextContent(/^Bravo’s Turn$/);
    expect(action).toHaveAccessibleName('Waiting for Bravo');
    expect(action).toHaveAttribute('title', 'Waiting for Bravo');
  });

  it('waits even after the last visible unit acts while another opponent is unseen', () => {
    const side = GameSide.Opponent;
    const waiting = firstWhen(
      side,
      ({ currentState: state }) =>
        state.phase === GamePhase.WeaponAttack &&
        state.fogView?.activeSide === GameSide.Player &&
        state.fogView.activeUnitId === null &&
        Object.values(state.fogView.contacts).some((contact) => contact.seen),
    );
    show(waiting, side);
    expect(screen.queryByTestId('compact-pending')).toBeNull();
    expect(screen.getByTestId('sp-advance-phase-button')).toBeDisabled();
    expect(screen.getByTestId('compact-status')).toHaveAccessibleDescription(
      /The enemy acts next/,
    );
  });

  it('keeps the initiative roll available before the first movement order', () => {
    const side = GameSide.Player;
    const opening = firstWhen(
      side,
      ({ currentState: state }) =>
        state.status === GameStatus.Active &&
        state.phase === GamePhase.Initiative &&
        !state.initiativeWinner,
    );
    const send = jest.fn<boolean, [IGameIntent]>(() => true);
    render(board(opening, side, send));
    fireEvent.click(screen.getByRole('button', { name: 'Roll Initiative' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'AdvancePhase',
    });
  });

  it('keeps the local movement order available under fog', () => {
    const side = GameSide.Player;
    const own = firstWhen(
      side,
      ({ currentState: state }) =>
        state.phase === GamePhase.Movement &&
        state.fogView?.activeSide === side,
    );
    const send = jest.fn<boolean, [IGameIntent]>(() => true);
    render(board(own, side, send));
    expect(screen.queryByTestId('sp-advance-phase-button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'Pass',
      unitId: own.currentState.fogView!.activeUnitId,
    });
  });

  it('shows a watcher the shared board with only what both sides know', () => {
    show(mirror('watcher', 3), 'watcher');
    expect(screen.queryByTestId('unit-token-red-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('unit-token-blue-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('spectator-indicator')).toBeInTheDocument();
  });

  it('shows a watcher the units once both sides know them', () => {
    const met = firstWhen(
      'watcher',
      ({ currentState }) => Object.keys(currentState.units).length > 1,
    );
    show(met, 'watcher');
    expect(new Set(tokenIds())).toEqual(
      new Set(Object.keys(met.currentState.units)),
    );
  });

  it('gives a card, not a record sheet, until a unit is known exactly', () => {
    const steps = new Map<string, ReturnType<typeof foggedContactOf>>();
    for (let step = 2; step < END; step += 1) {
      const { currentState } = mirror(GameSide.Player, step);
      const contact = currentState.fogView!.contacts['red-1'];
      if (!contact?.seen || steps.has(contact.detail)) continue;
      steps.set(contact.detail, foggedContactOf(currentState, 'red-1'));
    }
    expect(steps.get('contact')).toEqual({
      lastKnown: expect.anything(),
      inSight: { identified: false, armorPercent: null },
    });
    expect(steps.get('identified')).toMatchObject({
      inSight: { identified: true },
    });
    expect(steps.get('exact')).toBeNull();
  });
});

describe('the page of a co-op mission with hidden information', () => {
  /** The host in Command HQ holds the open record; a guest there does not. */
  function showMission(
    session: IGameSession,
    over: Partial<INetworkedGameSurfaceProps> = {},
  ) {
    const reveal = jest.fn();
    render(
      <NetworkedGameSurface
        mirrorSession={session}
        mirrorEvents={session.events}
        seats={[]}
        playerId="gm"
        hostPlayerId="gm"
        status="ready"
        pausedInfo={null}
        closedInfo={null}
        intentError={null}
        onClearIntentError={jest.fn()}
        onSendGameIntent={jest.fn(() => true)}
        unitOwners={new Map([['blue-1', 'blue']])}
        spectator
        onRevealUnit={reveal}
        {...over}
      />,
    );
    openMatchDetails();
    return reveal;
  }

  it('lets the game master reveal an enemy to the company', () => {
    const open = buildMirrorSessionGated(RECORD.slice(0, 3));
    if (open.kind !== 'session') throw new Error(open.kind);
    const reveal = showMission(open.session);
    expect(screen.getByText('What Your Company Knows')).toBeInTheDocument();
    expect(screen.getByText('What The Enemy Knows')).toBeInTheDocument();
    const row = screen.getByTestId(`reveal-${GameSide.Player}-red-1`);
    fireEvent.click(
      within(row).getByRole('button', {
        name: 'Rough Condition',
        hidden: true,
      }),
    );
    expect(reveal).toHaveBeenCalledWith('red-1', 'identified', GameSide.Player);
  });

  it('lets the game master correct a value', () => {
    const open = buildMirrorSessionGated(RECORD.slice(0, 3));
    if (open.kind !== 'session') throw new Error(open.kind);
    showMission(open.session);
    expect(
      screen.getByRole('button', { name: 'Correct a Value' }),
    ).toBeInTheDocument();
  });

  it('warns the game master what the company will remember of a rewind', async () => {
    const open = buildMirrorSessionGated(RECORD.slice(0, 3));
    if (open.kind !== 'session') throw new Error(open.kind);
    showMission(open.session, {
      onPreviewRewind: jest.fn().mockResolvedValue({
        kind: 'preview',
        matchId: 'fog-match',
        targetRevision: 2,
        priorHead: { branchId: 'root', revision: 3, effectiveGeneration: 1 },
        changedViewerIds: [],
        entries: [],
        learned: [
          {
            side: GameSide.Player,
            units: [{ unitId: 'red-1', then: null, now: 'contact' }],
            secrets: [],
          },
        ],
      }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Rewind Battle…' }));
    // Rendering the hosted board with the preview can take over a second in CI.
    const warning = await screen.findByTestId(
      'gm-rewind-learned',
      {},
      { timeout: 10_000 },
    );
    expect(warning).toHaveTextContent('Your Company');
    expect(warning).toHaveTextContent(/Found 1 unit: \w/);
    expect(warning).not.toHaveTextContent(/red-1|Unidentified/);
  });

  it('offers no rewind to a host who plays a side', () => {
    const own = mirror(GameSide.Player, 3);
    showMission(own, {
      spectator: false,
      verifiedLocalSide: GameSide.Player,
      onPreviewRewind: jest.fn(),
    });
    expect(screen.queryByRole('button', { name: 'Rewind Battle…' })).toBeNull();
  });

  it('offers none of it to anybody who holds only a view', () => {
    showMission(mirror('watcher', 3), { onPreviewRewind: jest.fn() });
    expect(screen.queryByRole('button', { name: 'Rewind Battle…' })).toBeNull();
    expect(screen.queryByTestId('game-master-reveal')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Correct a Value' }),
    ).toBeNull();
  });
});

describe('the end of a battle with hidden information', () => {
  let played: string[];
  let unsubscribe: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    act(() => useAnimationQueue.getState().reset());
    played = [];
    unsubscribe = useAnimationQueue.subscribe((state, before) => {
      for (const { id } of state.active)
        if (!before.active.some((other) => other.id === id)) played.push(id);
    });
  });

  afterEach(() => {
    unsubscribe();
    act(() => useAnimationQueue.getState().reset());
    jest.useRealTimers();
  });

  const settle = () => act(() => void jest.advanceTimersByTime(10_000));
  const flashes = () =>
    document.querySelectorAll(
      '[data-testid="damage-floater-entry"], [data-testid^="hit-location-flash-"], [data-testid="crit-hit-burst"], [data-testid="pilot-wound-pulse"], [data-testid="debris-cloud-burst"], [data-screen-shake-active]',
    ).length;
  const drawnShots = () =>
    screen
      .queryAllByTestId(/^attack-effect-(?!s-layer)/)
      .map((shot) => shot.getAttribute('data-testid'));
  const spoken = () =>
    screen.getByTestId('battle-event-announcer').textContent ?? '';
  /** The first shot of the volley that decides the battle. */
  const VOLLEY =
    1 +
    RECORD.findLastIndex(({ type }) => type === GameEventType.AttacksRevealed);

  /** The battle as the server tells it: one recorded event at a time. */
  function openBeforeVolley(audience: FogAudience) {
    const { rerender, unmount } = show(mirror(audience, VOLLEY), audience);
    settle();
    expect(played).toEqual([]);
    const tell = (upTo: number, from = upTo) => {
      for (let steps = from; steps <= upTo; steps += 1)
        rerender(board(mirror(audience, steps), audience));
    };
    return { tell, unmount };
  }

  it.each([
    ['the winner', GameSide.Opponent],
    ['the loser', GameSide.Player],
    ['a watcher', 'watcher'],
  ] as const)('plays nothing again for %s', (_who, audience) => {
    const { rerender } = show(mirror(audience, END), audience);
    settle();
    rerender(board(mirror(audience, END + 1), audience));
    const said = spoken();
    act(() => void jest.advanceTimersByTime(60));
    const marks = flashes();
    settle();
    expect({ said, marks, played }).toEqual({ said: '', marks: 0, played: [] });
  });

  it.each([
    ['the winner', GameSide.Opponent],
    ['the loser', GameSide.Player],
    ['a watcher', 'watcher'],
  ] as const)(
    'lets the last volley play on for %s when the end comes right behind it',
    (_who, audience) => {
      const { tell } = openBeforeVolley(audience);
      tell(END, VOLLEY + 1);
      act(() => void jest.advanceTimersByTime(60));
      const shots = drawnShots();
      const started = [...played];
      const marks = flashes();
      const said = spoken();
      expect(started.length).toBeGreaterThan(0);
      expect(marks).toBeGreaterThan(0);
      expect(said).not.toBe('');

      // The end shows every unit, so a shot at one that just fell out of view
      // is seen again for the rest of its flight.
      tell(END + 1);
      expect(drawnShots()).toEqual(expect.arrayContaining(shots));
      expect(flashes()).toBeGreaterThanOrEqual(marks);
      expect(spoken()).toBe(said);
      settle();
      expect(played).toEqual(started);
      expect(drawnShots()).toEqual([]);
      expect(flashes()).toBe(0);
    },
  );

  it('plays what arrives together with the end, and nothing older', () => {
    const half = VOLLEY + 8;
    const { tell } = openBeforeVolley(GameSide.Opponent);
    tell(half, VOLLEY + 1);
    const first = [...played];
    expect(first.length).toBeGreaterThan(0);
    tell(END + 1);
    settle();
    const rest = RECORD.slice(half, END).filter(
      ({ type }) => type === GameEventType.AttackResolved,
    );
    expect(rest.length).toBeGreaterThan(0);
    expect(played).toEqual([
      ...first,
      ...rest.map(({ id }) => `attack-effect:fog-match:${id}`),
    ]);
  });

  it('keeps the log whole when a side gives up while a unit still moves', () => {
    const seen = GameSide.Player;
    // The other side's move is told with the lock that commits it.
    const move = battleFrames(seen).findIndex((frame) =>
      frame?.events.some(
        ({ type, payload }) =>
          type === GameEventType.MovementDeclared &&
          (payload as IMovementDeclaredPayload).unitId.startsWith('red'),
      ),
    );
    expect(move).toBeGreaterThan(0);
    const last = RECORD[move]!;
    const record = [
      ...RECORD.slice(0, move + 1),
      {
        ...last,
        id: 'given-up',
        sequence: move + 1,
        type: GameEventType.GameEnded,
        payload: { winner: GameSide.Opponent, reason: 'concede' },
      } as IGameEvent,
    ];
    const { rerender } = show(mirror(seen, move, record), seen);
    settle();
    rerender(board(mirror(seen, move + 1, record), seen));
    expect(played).toEqual([expect.stringMatching(/^movement-/)]);

    rerender(board(mirror(seen, move + 2, record), seen));
    const told = () => screen.getByTestId('event-log-toggle').title;
    // What the side found itself is in its log too.
    const logged = new KnowledgeTrail().withFinds(record, record, seen);
    expect(told()).toContain(`(${logged.length} events so far)`);
    settle();
    expect(told()).toContain(`(${logged.length} events so far)`);
  });
});
