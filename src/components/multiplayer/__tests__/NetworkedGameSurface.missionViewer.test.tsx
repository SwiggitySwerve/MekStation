/**
 * Somebody who watches a co-op mission without a side gets the board of the
 * players. They order no unit, and see nothing the server kept from them.
 */
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

import type { IGameIntent, IGameSession } from '@/types/gameplay';

import {
  framesFor,
  hostedFogBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';
import { FOG_FRAME_TYPE } from '@/types/gameplay/FogView';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { INetworkedGameSurfaceProps } from '../NetworkedGameSurface';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

// jsdom has no modal dialogs.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    this.open = false;
  };
});

const RECORD = hostedFogBattle('mission-viewer');
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
const OWNERS = new Map([['blue-1', 'blue']]);

function mirrored(events: readonly IGameEvent[]): IGameSession {
  const result = buildMirrorSessionGated(events);
  if (result.kind !== 'session' && result.kind !== 'view')
    throw new Error(result.kind);
  return result.session;
}

/** The whole record, which only the game master is sent. */
const openRecord = (steps: number) => mirrored(RECORD.slice(0, steps));

/** What the server composed for somebody who holds no side. */
function watcherView(steps: number): IGameSession {
  const frames = framesFor('watcher', RECORD).slice(0, steps);
  return mirrored(
    frames.flatMap((frame, sequence) =>
      frame
        ? [
            {
              ...RECORD[sequence]!,
              sequence,
              type: FOG_FRAME_TYPE,
              payload: frame,
            } as unknown as IGameEvent,
          ]
        : [],
    ),
  );
}

function firstOpen(is: (session: IGameSession) => boolean): IGameSession {
  for (let steps = 2; steps < END; steps += 1) {
    const session = openRecord(steps);
    if (is(session)) return session;
  }
  throw new Error('It never happens in this battle.');
}

function watch(
  session: IGameSession,
  over: Partial<INetworkedGameSurfaceProps> = {},
) {
  const send = jest.fn<boolean, [IGameIntent]>(() => true);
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
      onSendGameIntent={send}
      unitOwners={OWNERS}
      spectator
      {...over}
    />,
  );
  return send;
}

const boards = () => document.querySelectorAll('[data-battle-root]').length;
const tokenIds = () =>
  new Set(
    screen
      .queryAllByTestId(/^unit-token-/)
      .map((token) => token.getAttribute('data-testid')!.slice(11)),
  );

const phase = (wanted: GamePhase, side: GameSide) => (session: IGameSession) =>
  session.currentState.phase === wanted &&
  Object.values(session.currentState.units).some(
    (unit) => unit.side === side && unit.lockState === 'pending',
  );

const MOMENTS = [
  [
    'the initiative roll',
    (session: IGameSession) =>
      session.currentState.phase === GamePhase.Initiative,
  ],
  [
    'the choice of who goes first',
    (session: IGameSession) => pendingInitiativeWinner(session) !== null,
  ],
  ['a move of the players', phase(GamePhase.Movement, GameSide.Player)],
  ['a move of the enemy', phase(GamePhase.Movement, GameSide.Opponent)],
  ['the shooting', phase(GamePhase.WeaponAttack, GameSide.Player)],
] as const;

describe('watching a co-op mission without a side', () => {
  it('shows the board the players have, at the same place and size', () => {
    const session = openRecord(3);
    watch(session, { spectator: false, verifiedLocalSide: GameSide.Player });
    const player = boards();
    const frame = screen.getByTestId('networked-game-surface').className;
    cleanup();

    watch(session);
    expect(player).toBe(1);
    expect(boards()).toBe(player);
    expect(screen.getByTestId('networked-game-surface').className).toBe(frame);
  });

  it.each(MOMENTS)('gives no orders at %s', (_moment, is) => {
    const session = firstOpen(is);
    const send = watch(session);
    expect(boards()).toBe(1);

    const { units } = session.currentState;
    for (const [id, unit] of Object.entries(units)) {
      const token = screen.queryByTestId(`unit-token-${id}`);
      if (token) fireEvent.click(token);
      const hex = screen.queryByTestId(
        `hex-${unit.position.q + 1}-${unit.position.r}`,
      );
      if (hex) fireEvent.click(hex);
    }
    for (const key of ['Enter', ' ', 'p', 'f', 'Backspace'])
      fireEvent.keyDown(document.body, { key });

    // Nothing on the board may send an order, whatever it is called.
    const outside = new Set(['Match Details', 'GM Tools', 'Reveal or Correct']);
    for (const button of screen.queryAllByRole('button')) {
      if (button.closest('[data-testid="networked-surface-side"]')) continue;
      if (outside.has(button.textContent ?? '')) continue;
      if (button.isConnected && !(button as HTMLButtonElement).disabled)
        fireEvent.click(button);
    }
    expect(send).not.toHaveBeenCalled();
    for (const id of [
      'sp-advance-phase-button',
      'movement-lock-in-btn',
      'volley-fire-button',
      'volley-hold-fire-button',
      'compact-pass',
      'compact-hold',
      'compact-orders',
    ])
      expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Go first' })).toBeNull();
  });

  it('shows the game master both sides, as before', () => {
    const session = openRecord(3);
    watch(session);
    expect(tokenIds()).toEqual(
      new Set(Object.keys(session.currentState.units)),
    );
  });

  it('shows anybody else only what the server sent them', () => {
    const session = watcherView(3);
    watch(session, { playerId: 'other' });
    expect(boards()).toBe(1);
    expect(tokenIds()).toEqual(
      new Set(Object.keys(session.currentState.units)),
    );
    for (const id of ['blue-1', 'red-1']) {
      expect(tokenIds()).not.toContain(id);
      expect(document.body.innerHTML).not.toContain(id);
    }
    openMatchDetails();
    expect(screen.queryByTestId('game-master-reveal')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Correct a Value' }),
    ).toBeNull();
    expect(screen.queryByTestId('concede-button')).toBeNull();
  });

  it('shows the same board for a match without alternating turns', () => {
    const session = openRecord(3);
    const { sequencedTurns: _, ...currentState } = session.currentState;
    watch({ ...session, currentState });
    expect(boards()).toBe(1);
  });
});
