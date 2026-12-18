/**
 * Immersive hosted match: the irreversible orders (Concede and the
 * sequenced Eject) move into a host-supplied menu outlet, once each, with
 * their confirmations intact, while every acting control stays in the bar.
 * Without a host the bar is unchanged.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/complete-multiplayer-game-surface/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import {
  FACING_LABELS,
  FACING_ORDER,
} from '@/components/gameplay/FacingPicker.model';
import { SHOTS_LOCK_GUIDANCE } from '@/components/gameplay/turnSequence/turnPresentation';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GameEventType, type IGameEvent } from '@/types/gameplay';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import { useNativeDialogStub } from './nativeDialog.test-support';

function sequencedMovement(): IGameSession {
  const setup = createGameSession(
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
    {
      sequencedTurns: true,
      id: 'menu-outlet-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(setup, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

function inPhase(phase: GamePhase): IGameSession {
  const session = sequencedMovement();
  const state = session.currentState;
  const entry = {
    id: 'phase-entry',
    gameId: session.id,
    sequence: 999,
    timestamp: '2026-05-19T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: state.turn,
    phase,
    payload: { fromPhase: GamePhase.Movement, toPhase: phase },
  } as unknown as IGameEvent;
  return {
    ...session,
    currentState: {
      ...state,
      phase,
      turnEvents: [...state.turnEvents, entry],
    },
  };
}

const ENEMY_TOKEN = {
  unitId: 'opponent-1',
  name: 'Marauder',
  side: GameSide.Opponent,
  position: { q: 0, r: 2 },
  facing: 0,
  isSelected: false,
  isValidTarget: true,
  isDestroyed: false,
  designation: 'M',
} as unknown as IUnitToken;

interface IRenderOptions {
  readonly session?: IGameSession;
  readonly viewer?: GameSide;
  readonly targetUnitId?: string | null;
  readonly menuHost?: HTMLElement | null;
  readonly selectedHex?: IHexCoordinate | null;
}

function renderBar(options: IRenderOptions = {}) {
  const session = options.session ?? sequencedMovement();
  const onSendIntent = jest.fn();
  const props = {
    session,
    ownership: deriveTurnOwnership(session, options.viewer ?? GameSide.Player),
    selectedUnitId: null,
    selectedHex:
      options.selectedHex === undefined ? { q: 0, r: 1 } : options.selectedHex,
    targetUnitId: options.targetUnitId ?? null,
    tokens: [ENEMY_TOKEN],
    paused: false,
    commandGate: { available: true } as const,
    onSendIntent,
  };
  const view = render(
    'menuHost' in options ? (
      <NetworkedActionBar {...props} menuHost={options.menuHost} />
    ) : (
      <NetworkedActionBar {...props} />
    ),
  );
  return {
    send: onSendIntent,
    bar: screen.getByTestId('networked-action-bar'),
    view,
  };
}

function makeHost(): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute('data-testid', 'menu-host');
  document.body.appendChild(host);
  return host;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('networked action bar: embedded (no menu host)', () => {
  useNativeDialogStub();

  it('keeps Concede and Eject inside the bar', () => {
    const { bar } = renderBar();
    expect(within(bar).getByTestId('concede-button')).toBeVisible();
    expect(within(bar).getByTestId('eject-button')).toBeVisible();
  });

  it('keeps the full shots label and the shots-lock guidance', () => {
    const { bar } = renderBar({
      session: inPhase(GamePhase.WeaponAttack),
      targetUnitId: 'opponent-1',
    });
    const declare = within(bar).getByTestId('declare-attack-button');
    expect(declare).toHaveTextContent('Declare all available shots');
    expect(declare).not.toHaveAttribute('aria-label');
    expect(within(bar).getByText(SHOTS_LOCK_GUIDANCE)).toBeVisible();
  });
});

describe('networked action bar: immersive menu outlet', () => {
  useNativeDialogStub();

  it('moves Concede and Eject into the host, once each', () => {
    const host = makeHost();
    const { bar } = renderBar({ menuHost: host });
    expect(within(host).getByTestId('concede-button')).toBeVisible();
    expect(within(host).getByTestId('eject-button')).toBeVisible();
    expect(within(bar).queryByTestId('concede-button')).toBeNull();
    expect(within(bar).queryByTestId('eject-button')).toBeNull();
    expect(screen.getAllByTestId('concede-button')).toHaveLength(1);
    expect(screen.getAllByTestId('eject-button')).toHaveLength(1);
  });

  it('keeps Pass, Hold and the move order in the bar', () => {
    const host = makeHost();
    const { bar } = renderBar({ menuHost: host });
    for (const name of ['Pass activation', 'Hold position', 'Move to 0, 1']) {
      expect(within(bar).getByRole('button', { name })).toBeVisible();
    }
    expect(
      within(host).queryByRole('button', { name: 'Pass activation' }),
    ).toBeNull();
  });

  it('renders neither order while the host is still mounting', () => {
    const { bar } = renderBar({ menuHost: null });
    expect(screen.queryByTestId('concede-button')).toBeNull();
    expect(screen.queryByTestId('eject-button')).toBeNull();
    expect(
      within(bar).getByRole('button', { name: 'Pass activation' }),
    ).toBeVisible();
  });

  it('keeps the outlet Eject confirmed before it is sent', () => {
    const host = makeHost();
    const { send } = renderBar({ menuHost: host });
    fireEvent.click(within(host).getByTestId('eject-button'));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('eject-button-confirm'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].type).toBe('eject');
  });

  it('keeps the outlet Concede confirmed before it is sent', () => {
    const host = makeHost();
    const { send } = renderBar({ menuHost: host });
    fireEvent.click(within(host).getByTestId('concede-button'));
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('concede-button-confirm'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0].type).toBe('concede');
  });

  it('offers only Concede in the host while waiting for the opponent', () => {
    const host = makeHost();
    const { bar } = renderBar({ menuHost: host, viewer: GameSide.Opponent });
    expect(within(bar).queryByTestId('concede-button')).toBeNull();
    expect(within(host).getByTestId('concede-button')).toBeVisible();
    expect(screen.queryByTestId('eject-button')).toBeNull();
  });

  it('shows that the server will declare all available shots', () => {
    const host = makeHost();
    const { bar } = renderBar({
      menuHost: host,
      session: inPhase(GamePhase.WeaponAttack),
      targetUnitId: 'opponent-1',
    });
    const declare = within(bar).getByRole('button', {
      name: 'Declare all available shots',
    });
    expect(declare).toHaveTextContent(/^Declare all shots$/);
    expect(screen.queryByText(SHOTS_LOCK_GUIDANCE)).toBeNull();
  });
});

describe('networked action bar: layout hooks', () => {
  useNativeDialogStub();

  it('marks the acting unit and the movement inputs', () => {
    const { bar } = renderBar({ menuHost: makeHost() });
    expect(within(bar).getByTestId('networked-actor')).toHaveTextContent(
      'Atlas',
    );
    expect(within(bar).getByTestId('networked-actor').tagName).toBe('STRONG');
    const group = within(bar).getByTestId('networked-move-inputs');
    expect(within(group).getByText('Mode')).toBeVisible();
    expect(
      within(group).getByRole('combobox', { name: 'Movement mode' }),
    ).toBeVisible();
    expect(
      within(group).queryByRole('combobox', { name: 'Final facing' }),
    ).toBeNull();
    const dial = within(group).getByRole('group', { name: 'Facing direction' });
    expect(dial).toBeVisible();
    const buttons = within(dial).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(
      FACING_ORDER.map((f) => FACING_LABELS[f]),
    );
    const initial = sequencedMovement().currentState.units['player-1'].facing;
    for (const f of FACING_ORDER)
      expect(
        within(dial).getByRole('button', { name: FACING_LABELS[f] }),
      ).toHaveAttribute('aria-pressed', f === initial ? 'true' : 'false');
  });

  it('offers no facing dial until a destination hex is picked', () => {
    const { bar } = renderBar({ menuHost: makeHost(), selectedHex: null });
    const group = within(bar).getByTestId('networked-move-inputs');
    expect(
      within(group).getByRole('combobox', { name: 'Movement mode' }),
    ).toBeVisible();
    expect(
      within(group).queryByRole('group', { name: 'Facing direction' }),
    ).toBeNull();
    expect(
      within(group).queryByRole('combobox', { name: 'Final facing' }),
    ).toBeNull();
    expect(within(group).getByTestId('declare-movement-button')).toBeDisabled();
  });

  it('marks the target input wrapper', () => {
    const { bar } = renderBar({
      session: inPhase(GamePhase.WeaponAttack),
      targetUnitId: 'opponent-1',
    });
    const wrapper = within(bar).getByTestId('networked-target-input');
    expect(
      within(wrapper).getByRole('combobox', { name: 'Target' }),
    ).toBeVisible();
  });
});
