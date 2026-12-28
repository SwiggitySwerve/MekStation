/**
 * Only the host gives up a co-op mission: at any time, and also when the host
 * commands no unit and only watches.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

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

const unit = (id: string, name: string, side: GameSide) => ({
  id,
  name,
  side,
  unitRef: name.toLowerCase(),
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
});

/** Movement, with the guest's Atlas as the active unit. */
function missionBattle() {
  const created = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      unit('player-1', 'Atlas', GameSide.Player),
      unit('player-2', 'Awesome', GameSide.Player),
      unit('opponent-1', 'Marauder', GameSide.Opponent),
    ],
    {
      sequencedTurns: true,
      id: 'mission-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(created, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

const OWNERS = new Map([
  ['player-1', 'pid_guest'],
  ['player-2', 'pid_host'],
]);

function show(
  playerId: string,
  side: GameSide | undefined,
  owners = OWNERS,
  status: 'ready' | 'error' = 'ready',
  noticeSide?: GameSide,
) {
  const session = missionBattle();
  const send = jest.fn(() => true);
  render(
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(session.events)}
      mirrorEvents={session.events}
      seats={[]}
      playerId={playerId}
      hostPlayerId="pid_host"
      status={status}
      pausedInfo={null}
      closedInfo={null}
      intentError={
        noticeSide
          ? { side: noticeSide, code: 'MATCH_PAUSED', order: 'Concede' }
          : null
      }
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      verifiedLocalSide={side}
      spectator={!side}
      unitOwners={owners}
    />,
  );
  return send;
}

function concede() {
  fireEvent.click(screen.getByTestId('concede-button'));
  fireEvent.click(screen.getByTestId('concede-button-confirm'));
}

const CONCEDED = expect.objectContaining({
  type: 'concede',
  payload: { side: GameSide.Player },
});

describe('conceding a co-op mission', () => {
  it("lets the host concede while a teammate's unit is active", () => {
    const send = show('pid_host', GameSide.Player);
    openMatchDetails();
    expect(screen.getByTestId('concede-button')).toBeEnabled();
    concede();
    expect(send).toHaveBeenCalledWith(CONCEDED);
  });

  it('lets a host who commands no unit concede', () => {
    const send = show(
      'pid_host',
      undefined,
      new Map([
        ['player-1', 'pid_guest'],
        ['player-2', 'pid_guest'],
      ]),
    );
    openMatchDetails();
    concede();
    expect(send).toHaveBeenCalledWith(CONCEDED);
  });

  it('closes it while the connection is gone', () => {
    show('pid_host', undefined, OWNERS, 'error');
    openMatchDetails();
    expect(screen.getByTestId('concede-button')).toBeDisabled();
  });

  it('gives somebody else who watches no such control', () => {
    show('pid_other', undefined);
    openMatchDetails();
    expect(screen.queryByTestId('concede-button')).toBeNull();
  });
});

it.each([
  ['pid_host', GameSide.Player, GameSide.Player, true],
  ['pid_host', undefined, GameSide.Player, true],
  ['pid_host', undefined, GameSide.Opponent, false],
  ['pid_guest', GameSide.Player, GameSide.Player, false],
] as const)(
  'limits the mission refusal to the verified host (%s, %s, %s)',
  (who, side, noticeSide, visible) => {
    show(who, side, OWNERS, 'ready', noticeSide);
    expect(!!screen.queryByTestId('intent-error-toast')).toBe(visible);
  },
);
