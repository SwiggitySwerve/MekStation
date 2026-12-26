/**
 * Two sides played by one person at one computer: the board follows the turn,
 * and orders given in secret stay off the screen of the next side.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { createAttackDeclaredEvent } from '@/utils/gameplay/gameEvents/combat';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents/status';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  lockAttack,
  passPhaseActivation,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { useSharedScreen } from '../sharedScreen';
import { useNativeDialogStub } from './nativeDialog.test-support';

useNativeDialogStub();

const HOST = 'pid_host';
const ALPHA = 'alpha-atlas';
const BRAVO = 'bravo-atlas';

/** Both seats belong to the host. */
const SEATS: readonly IMatchSeat[] = defaultSeats('1v1').map((seat) => ({
  ...seat,
  occupant: { playerId: HOST, displayName: 'Hana' },
  ready: true,
}));

/** A battle at the first order of the phase, Alpha to go first. */
function battleAt(phase: GamePhase, teams = false): IGameSession {
  const dice = [6, 6, 1, 1];
  const unit = (id: string, side: GameSide) => ({
    id,
    name: id,
    side,
    unitRef: 'atlas-as7-d',
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  });
  let session = chooseFirstMover(
    rollInitiative(
      startGame(
        createGameSession(
          {
            mapRadius: 6,
            turnLimit: 0,
            victoryConditions: ['elimination'],
            optionalRules: [],
          },
          [
            unit(ALPHA, GameSide.Player),
            ...(teams ? [unit('ally', GameSide.Player)] : []),
            unit(BRAVO, GameSide.Opponent),
            ...(teams ? [unit('rival', GameSide.Opponent)] : []),
          ],
          {
            sequencedTurns: true,
            id: 'one-computer',
            createdAt: '2026-12-25T00:00:00.000Z',
          },
        ),
        GameSide.Player,
      ),
      undefined,
      () => dice.shift()!,
    ),
    GameSide.Player,
    GameSide.Player,
  );
  for (let guard = 0; session.currentState.phase !== phase; ) {
    if (++guard > 12) throw new Error(`never reached ${phase}`);
    const active = getActivePhaseUnitId(session);
    session = active
      ? passPhaseActivation(session, active)
      : advancePhase(session);
  }
  expect(getActivePhaseUnitId(session)).toBe(ALPHA);
  return session;
}

function shoot(session: IGameSession, from: string, at: string): IGameSession {
  return lockAttack(
    appendEvent(
      session,
      createAttackDeclaredEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        from,
        at,
        ['medium-laser-1'],
        8,
        [],
      ),
    ),
    from,
  );
}

/** The battle page of the host, and a way to show it the next state. */
function openBattle(first: IGameSession) {
  const send = jest.fn<boolean, [IGameIntent]>(() => true);
  const page = ({ events }: IGameSession) => (
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(events)}
      mirrorEvents={events}
      seats={SEATS}
      playerId={HOST}
      hostPlayerId={HOST}
      status="ready"
      fitViewport
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
    />
  );
  const { rerender } = render(page(first));
  return { send, show: (next: IGameSession) => rerender(page(next)) };
}

const cover = () => screen.queryByTestId('pass-screen');
const board = () => screen.getByTestId('networked-map-viewport');
const takeOver = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Continue as ${name}` }));

/** The ids of the events on the board, and the way past the cover. */
function Probe({ events }: { readonly events: readonly IGameEvent[] }) {
  const shared = useSharedScreen({
    session: buildMirrorSession(events),
    events,
    seats: SEATS,
    playerId: HOST,
    spectator: false,
  });
  return (
    <output data-side={shared?.side}>
      {shared?.view.events.map(({ id }) => id).join(' ')}
    </output>
  );
}

it('changes hands without a cover while moves are open', () => {
  const start = battleAt(GamePhase.Movement);
  const { show } = openBattle(start);
  expect(screen.getByTestId('shared-turn')).toHaveTextContent("Alpha's Turn");
  expect(cover()).toBeNull();

  show(passPhaseActivation(start, ALPHA));
  expect(screen.getByTestId('shared-turn')).toHaveTextContent("Bravo's Turn");
  expect(cover()).toBeNull();
  expect(screen.getByRole('button', { name: 'Pass Activation' })).toBeEnabled();
});

it('keeps the current side at the screen when orders become sealed', () => {
  const { show } = openBattle(battleAt(GamePhase.Movement));
  const shooting = battleAt(GamePhase.WeaponAttack);
  show(shooting);
  expect(cover()).toBeNull();
  show(passPhaseActivation(shooting, ALPHA));
  expect(cover()).toHaveTextContent('Pass to Bravo');
});

it('covers the board until the next side has taken over the screen', () => {
  const start = battleAt(GamePhase.WeaponAttack);
  const { show } = openBattle(start);
  // Also after a reload: nobody knows who is looking.
  expect(cover()).toHaveTextContent('Pass to Alpha');
  expect(board()).toHaveAttribute('inert');
  takeOver('Alpha');
  expect(cover()).toBeNull();
  expect(board()).not.toHaveAttribute('inert');

  const alphaShot = shoot(start, ALPHA, BRAVO);
  show(alphaShot);
  expect(cover()).toHaveTextContent('Pass to Bravo');
  takeOver('Bravo');
  expect(cover()).toBeNull();

  // All orders are open now, so the phase ends without another hand-over.
  show(shoot(alphaShot, BRAVO, ALPHA));
  expect(cover()).toBeNull();
  expect(screen.getByRole('button', { name: 'Lock Shooting' })).toBeEnabled();
});

it('keeps the order of one side from the board of the next', () => {
  const alphaShot = shoot(battleAt(GamePhase.WeaponAttack), ALPHA, BRAVO);
  const secret = alphaShot.events.find(
    ({ type }) => type === 'attack_declared',
  )!;
  const { rerender } = render(<Probe events={alphaShot.events} />);
  const shown = screen.getByRole('status');
  expect(shown).toHaveAttribute('data-side', GameSide.Opponent);
  expect(shown.textContent!.split(' ')).not.toContain(secret.id);

  rerender(<Probe events={shoot(alphaShot, BRAVO, ALPHA).events} />);
  expect(shown.textContent!.split(' ')).toContain(secret.id);
});

it('keeps the mines one side found from the board of the next', () => {
  const start = battleAt(GamePhase.Movement);
  const found = appendEvent(
    start,
    createMinefieldChangedEvent(
      start.id,
      start.events.length,
      start.currentState.turn,
      GamePhase.Movement,
      {
        operation: 'detect',
        hex: { q: 1, r: 0 },
        minefield: {
          type: 'conventional',
          damagePerLeg: 0,
          density: 10,
          hidden: true,
        },
        detectingSide: GameSide.Player,
        reason: 'detection',
      },
    ),
  );
  const { id } = found.events.at(-1)!;
  const { rerender } = render(<Probe events={found.events} />);
  const shown = screen.getByRole('status');
  expect(shown).toHaveAttribute('data-side', GameSide.Player);
  expect(shown.textContent!.split(' ')).toContain(id);

  rerender(<Probe events={passPhaseActivation(found, ALPHA).events} />);
  expect(shown).toHaveAttribute('data-side', GameSide.Opponent);
  expect(shown.textContent!.split(' ')).not.toContain(id);
});

it('concedes for the side whose board it is', () => {
  const start = battleAt(GamePhase.Movement);
  const { send, show } = openBattle(start);
  show(passPhaseActivation(start, ALPHA));
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
  const concede = screen.getByTestId('concede-button');
  expect(concede).toHaveTextContent('Concede for Bravo');
  fireEvent.click(concede);
  fireEvent.click(screen.getByTestId('concede-button-confirm'));
  expect(send).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'concede',
      payload: { side: GameSide.Opponent },
    }),
  );
});

it('shows a player with one side none of this', () => {
  const start = battleAt(GamePhase.WeaponAttack);
  render(
    <NetworkedGameSurface
      mirrorSession={start}
      mirrorEvents={start.events}
      seats={SEATS.map((seat, index) =>
        index === 0
          ? seat
          : { ...seat, occupant: { playerId: 'pid_b', displayName: 'Ben' } },
      )}
      playerId={HOST}
      hostPlayerId={HOST}
      status="ready"
      fitViewport
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={jest.fn(() => true)}
    />,
  );
  expect(cover()).toBeNull();
  expect(screen.queryByTestId('shared-turn')).toBeNull();
});

it.each([
  { side: 'Alpha', lobbyFirst: false },
  { side: 'Bravo', lobbyFirst: false },
  { side: 'Alpha', lobbyFirst: true },
  { side: 'Bravo', lobbyFirst: true },
])(
  'keeps a paused $side vote private until Continue (lobby first: $lobbyFirst)',
  ({ side, lobbyFirst }) => {
    const alpha = side === 'Alpha';
    const start = battleAt(GamePhase.WeaponAttack, true);
    const session = alpha ? start : passPhaseActivation(start, ALPHA);
    const seats = defaultSeats('2v2').map((seat, i) => ({
      ...seat,
      ready: true,
      occupant: {
        playerId: [HOST, 'pid_bea', HOST, 'pid_cal'][i],
        displayName: ['Hana', 'Bea', 'Hana', 'Cal'][i],
      },
    }));
    const pending = alpha ? 'bravo-2' : 'alpha-2';
    const send = jest.fn(() => true);
    const answer = jest.fn();
    const page = (mirror: IGameSession | null) => (
      <NetworkedGameSurface
        mirrorSession={mirror}
        mirrorEvents={mirror?.events ?? []}
        seats={seats}
        playerId={HOST}
        hostPlayerId={HOST}
        status="paused"
        fitViewport
        pausedInfo={{
          reason: 'peer-pending',
          pendingSlots: [pending],
          graceRemainingMs: 0,
          pendingExpiresAtMs: null,
        }}
        closedInfo={null}
        intentError={null}
        onClearIntentError={jest.fn()}
        onSendGameIntent={send}
        onAway={answer}
        disconnectedSlots={[pending]}
        away={{
          marked: [],
          votes: [
            {
              slotId: alpha ? 'alpha-2' : 'bravo-2',
              by: alpha ? 'pid_bea' : 'pid_cal',
              standIn: 'gives-up',
              proposalNumber: 2,
            },
          ],
        }}
      />
    );
    const { rerender } = render(page(lobbyFirst ? null : session));
    if (lobbyFirst) rerender(page(session));
    const pause = () => screen.getByTestId('match-pause-overlay');
    expect(pause()).toHaveTextContent(
      alpha ? 'Waiting for Cal' : 'Waiting for Bea',
    );
    expect(screen.queryByText(/wants to concede/)).toBeNull();
    expect(
      screen.queryByRole('button', {
        name: /Decline|Concede|Take Over|Computer/,
      }),
    ).toBeNull();
    expect(pause()).toContainElement(cover());
    expect(board()).toHaveAttribute('inert');
    expect(send).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    takeOver(side);
    expect(cover()).toBeNull();
    expect(pause()).toHaveFocus();
    expect(pause()).toHaveTextContent(
      alpha ? 'Bea wants to concede' : 'Cal wants to concede',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Agree to Concede' }));
    const dialog = screen.getByRole('dialog', { name: 'Agree to Concede?' });
    expect(dialog).toHaveAccessibleDescription(/your side loses immediately/);
    fireEvent.click(screen.getByTestId('concede-button-cancel'));
    expect(dialog).not.toBeInTheDocument();
    expect(send).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    expect(answer).toHaveBeenCalledTimes(1);
    expect(answer).toHaveBeenCalledWith({
      kind: 'DeclineConcede',
      side: alpha ? 'player' : 'opponent',
      proposalNumber: 2,
    });
  },
);
