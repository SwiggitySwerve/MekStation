/**
 * Hosted alternating-turn orders under the lifecycle gate (umbrella 19.2).
 *
 * The gate rows in `NetworkedGameSurface.commandGate.test.tsx` drive the
 * legacy simultaneous bar only. A sequenced match mounts
 * `NetworkedTurnOrders` instead, whose order pickers (mode, the six
 * facing dial buttons, target) are gated controls too: a picker that is disabled without the
 * reason leaves a screen-reader user with a dead field and no answer.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/complete-multiplayer-game-surface/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import type { IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { CommandAvailability } from '@/types/gameplay/TacticalCommandInterfaces';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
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

const REASON = 'The projection is being rebuilt from authoritative history.';
const REFUSED: CommandAvailability = { available: false, reason: REASON };

function sequencedMovementSetup(): IGameSession {
  return createGameSession(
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
      id: 'turn-orders-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
}

function sequencedMovement(): IGameSession {
  const session = startGame(sequencedMovementSetup(), GameSide.Player);
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(session, undefined, () => dice.shift()!);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

/** Initiative rolled for the Player side, first mover not yet chosen. */
function pendingInitiative(): IGameSession {
  const dice = [6, 6, 1, 1];
  return rollInitiative(
    startGame(sequencedMovementSetup(), GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
}

/** The same activation, moved to the shooting window. */
function sequencedShooting(): IGameSession {
  const session = sequencedMovement();
  return {
    ...session,
    currentState: { ...session.currentState, phase: GamePhase.WeaponAttack },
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

function renderBar(
  session: IGameSession,
  commandGate?: CommandAvailability,
  side: GameSide = GameSide.Player,
  selectedHex: { q: number; r: number } | null = { q: 0, r: 1 },
) {
  const onSendIntent = jest.fn();
  render(
    <NetworkedActionBar
      session={session}
      ownership={deriveTurnOwnership(session, side)}
      selectedUnitId={null}
      selectedHex={selectedHex}
      targetUnitId={null}
      tokens={[ENEMY_TOKEN]}
      paused={false}
      commandGate={commandGate}
      onSendIntent={onSendIntent}
    />,
  );
  return onSendIntent;
}

const ORDER_CONTROLS = [
  ['combobox', 'Movement mode'],
  // The six compact facing dial buttons, shown once a hex is planned.
  ['button', 'N'],
  ['button', 'NE'],
  ['button', 'SE'],
  ['button', 'S'],
  ['button', 'SW'],
  ['button', 'NW'],
  ['button', 'Move to 0, 1'],
  ['button', 'Pass activation'],
  ['button', 'Eject'],
  ['button', 'Concede'],
] as const;

describe('hosted turn orders under the command gate', () => {
  it('disables every order control and names the refusal on each', () => {
    const send = renderBar(sequencedMovement(), REFUSED);
    for (const [role, name] of ORDER_CONTROLS) {
      const control = screen.getByRole(role, { name });
      expect(control).toBeDisabled();
      const describedBy = control.getAttribute('aria-describedby');
      expect(describedBy).not.toBeNull();
      expect(document.getElementById(describedBy!)).toHaveTextContent(REASON);
      fireEvent.click(control);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('offers no facing dial before a destination hex is planned', () => {
    renderBar(sequencedMovement(), REFUSED, GameSide.Player, null);
    expect(
      screen.queryByRole('group', { name: 'Facing direction' }),
    ).toBeNull();
    for (const name of ['N', 'NE', 'SE', 'S', 'SW', 'NW'])
      expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Final facing' })).toBeNull();
  });

  it('names the refusal on the shooting target picker', () => {
    const send = renderBar(sequencedShooting(), REFUSED);
    const target = screen.getByRole('combobox', { name: 'Target' });
    expect(target).toBeDisabled();
    expect(
      document.getElementById(target.getAttribute('aria-describedby') ?? ''),
    ).toHaveTextContent(REASON);
    expect(send).not.toHaveBeenCalled();
  });

  it('shows a visible Target label and the enemy name without a coordinate', () => {
    renderBar(sequencedShooting(), { available: true });
    const target = screen.getByRole('combobox', { name: 'Target' });
    const label = screen.getByText('Target', { selector: 'label' });
    expect(label).toBeVisible();
    expect(label).not.toHaveClass('sr-only');
    expect(label).toHaveAttribute('for', target.id);
    const option = within(target).getByRole('option', { name: 'Marauder' });
    expect(option).toHaveAttribute('title', 'Marauder at hex 0, 2');
    // One caret in reserved padding: the global background caret is cleared.
    const cls = target.className.split(/\s+/);
    expect(cls).toEqual(
      expect.arrayContaining([
        'bg-none',
        'appearance-none',
        'pr-7',
        'min-h-11',
      ]),
    );
    expect(target.parentElement!.querySelectorAll('svg')).toHaveLength(1);
  });

  it('keeps same-named targets distinct and sends the chosen unit id', () => {
    const base = sequencedShooting();
    const twin = base.currentState.units['opponent-1'];
    const session: IGameSession = {
      ...base,
      currentState: {
        ...base.currentState,
        units: {
          ...base.currentState.units,
          'opponent-2': { ...twin, id: 'opponent-2', position: { q: 1, r: 2 } },
        },
      },
    };
    const onTargetChange = jest.fn();
    render(
      <NetworkedActionBar
        session={session}
        ownership={deriveTurnOwnership(session, GameSide.Player)}
        selectedUnitId={null}
        selectedHex={null}
        targetUnitId={null}
        tokens={[
          ENEMY_TOKEN,
          { ...ENEMY_TOKEN, unitId: 'opponent-2', position: { q: 1, r: 2 } },
        ]}
        paused={false}
        commandGate={{ available: true }}
        onSendIntent={jest.fn()}
        onTargetChange={onTargetChange}
      />,
    );
    const target = screen.getByRole('combobox', { name: 'Target' });
    const names = within(target)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(names).toEqual([
      'Choose target',
      'Marauder · 0, 2',
      'Marauder · 1, 2',
    ]);
    fireEvent.change(target, { target: { value: 'opponent-2' } });
    expect(onTargetChange).toHaveBeenCalledWith('opponent-2');
  });

  it('keeps the active unit orders live and undescribed when the gate allows', () => {
    const send = renderBar(sequencedMovement(), { available: true });
    for (const [role, name] of ORDER_CONTROLS) {
      const control = screen.getByRole(role, { name });
      expect(control).toBeEnabled();
      expect(control).not.toHaveAttribute('aria-describedby');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Move to 0, 1' }));
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: 0, r: 1 },
    });
  });

  const INITIATIVE = ['Go first', 'Let the enemy go first'] as const;

  it('names the refusal on the initiative winner order buttons', () => {
    const send = renderBar(pendingInitiative(), REFUSED);
    for (const name of INITIATIVE) {
      const control = screen.getByRole('button', { name });
      expect(control).toBeDisabled();
      expect(
        document.getElementById(control.getAttribute('aria-describedby') ?? ''),
      ).toHaveTextContent(REASON);
      fireEvent.click(control);
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('offers the opposing owner no initiative buttons while refused', () => {
    renderBar(pendingInitiative(), REFUSED, GameSide.Opponent);
    expect(screen.getByTestId('waiting-for-opponent')).toBeVisible();
    for (const name of INITIATIVE)
      expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('keeps the initiative choice live and undescribed when the gate allows', () => {
    const send = renderBar(pendingInitiative(), { available: true });
    for (const name of INITIATIVE) {
      const control = screen.getByRole('button', { name });
      expect(control).toBeEnabled();
      expect(control).not.toHaveAttribute('aria-describedby');
    }
    fireEvent.click(screen.getByRole('button', { name: 'Go first' }));
    expect(send).toHaveBeenCalledTimes(1);
  });
});

// =============================================================================
// Irreversible orders: Eject and Concede confirm before they send
// =============================================================================

function renderLiveBar(session: IGameSession, gate?: CommandAvailability) {
  const onSendIntent = jest.fn();
  const view = (s: IGameSession, g?: CommandAvailability) => (
    <NetworkedActionBar
      session={s}
      ownership={deriveTurnOwnership(s, GameSide.Player)}
      selectedUnitId={null}
      selectedHex={{ q: 0, r: 1 }}
      targetUnitId={null}
      tokens={[ENEMY_TOKEN]}
      paused={false}
      commandGate={g}
      onSendIntent={onSendIntent}
    />
  );
  const { rerender } = render(view(session, gate));
  return {
    send: onSendIntent,
    rerender: (s: IGameSession, g?: CommandAvailability) =>
      rerender(view(s, g)),
  };
}

const IRREVERSIBLE = [
  {
    trigger: 'Eject',
    dialog: 'Eject Atlas?',
    confirm: 'Eject pilot',
    wire: { kind: 'Eject', unitId: 'player-1' },
  },
  {
    trigger: 'Concede',
    dialog: 'Concede match?',
    confirm: 'Concede match',
    wire: { kind: 'Concede', side: 'player' },
  },
] as const;

describe('hosted irreversible orders ask before they send', () => {
  useNativeDialogStub();

  it.each(IRREVERSIBLE)(
    'a single tap on $trigger opens a confirmation instead of sending',
    ({ trigger, dialog }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      expect(send).not.toHaveBeenCalled();
      const modal = screen.getByRole('dialog', { name: dialog });
      expect(modal).toContainElement(document.activeElement as HTMLElement);
      expect(modal).toHaveAccessibleDescription(/cannot be undone/i);
    },
  );

  it.each(IRREVERSIBLE)(
    'cancelling $trigger closes the dialog and sends nothing',
    ({ trigger, dialog }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      fireEvent.click(
        within(screen.getByRole('dialog', { name: dialog })).getByRole(
          'button',
          { name: 'Cancel' },
        ),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      fireEvent.keyDown(screen.getByRole('button', { name: trigger }), {
        key: 'Escape',
      });
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each(IRREVERSIBLE)(
    'confirming $trigger sends exactly one intent, even on a double tap',
    ({ trigger, dialog, confirm, wire }) => {
      const { send } = renderLiveBar(sequencedMovement(), { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      const button = within(
        screen.getByRole('dialog', { name: dialog }),
      ).getByRole('button', { name: confirm });
      // Both taps land before React re-renders the dialog away.
      act(() => {
        button.click();
        button.click();
      });
      expect(send).toHaveBeenCalledTimes(1);
      expect(toServerIntent(send.mock.calls[0][0])).toMatchObject(wire);
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it.each(IRREVERSIBLE)(
    'a gate refusal arriving while $trigger is open closes it without sending',
    ({ trigger }) => {
      const session = sequencedMovement();
      const { send, rerender } = renderLiveBar(session, { available: true });
      fireEvent.click(screen.getByRole('button', { name: trigger }));
      rerender(session, REFUSED);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByRole('button', { name: trigger })).toBeDisabled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('a session change while Concede is open closes it without sending', () => {
    const session = sequencedMovement();
    const { send, rerender } = renderLiveBar(session, { available: true });
    fireEvent.click(screen.getByRole('button', { name: 'Concede' }));
    rerender({ ...session, id: 'another-match' }, { available: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps irreversible triggers and dialog actions at a 44px touch target', () => {
    renderLiveBar(sequencedMovement(), { available: true });
    for (const { trigger, dialog, confirm } of IRREVERSIBLE) {
      const opener = screen.getByRole('button', { name: trigger });
      expect(opener.className).toMatch(/min-h-(11|\[44px\])/);
      fireEvent.click(opener);
      const modal = screen.getByRole('dialog', { name: dialog });
      for (const name of ['Cancel', confirm])
        expect(within(modal).getByRole('button', { name }).className).toMatch(
          /min-h-(11|\[44px\])/,
        );
      fireEvent.click(within(modal).getByRole('button', { name: 'Cancel' }));
    }
  });

  it('shows the gate reason as visible text, not screen-reader-only', () => {
    renderLiveBar(sequencedMovement(), REFUSED);
    const describedBy = screen
      .getByRole('button', { name: 'Concede' })
      .getAttribute('aria-describedby');
    const reason = document.getElementById(describedBy!);
    expect(reason).toHaveTextContent(REASON);
    expect(reason).not.toHaveClass('sr-only');
  });
});
