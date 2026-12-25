/**
 * Command deck layout for the tactical action dock.
 *
 * The dock leads with the orders the player can give right now. Locked
 * orders move into a labelled disclosure that shows each reason, and
 * irreversible orders sit in their own cluster. When the top rail hosts
 * the phase advance, the dock leaves it out.
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { InteractivePhase } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, type IUnitGameState } from '@/types/gameplay';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { GameplayActionDockSlot } from '../../GameplayLayout.actionDockSlot';
import { WithdrawalTrailingActions } from '../../GameplayLayout.sections';
import { TacticalCommandShell } from '../../TacticalCommandShell';
import { TacticalActionDock } from '../TacticalActionDock';
import { CommandDeck } from '../TacticalActionDock.deck';
import {
  describeDockInstruction,
  describeLockedOrders,
  planDockCommands,
} from '../TacticalActionDock.model';
import { buildCommandRegistry } from '../useCommandRegistry';
import { makeCtx } from './TacticalActionDock.test-helpers';

jest.mock('next/router', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

const physicalCtx = makeCtx({ phase: GamePhase.PhysicalAttack });

describe('planDockCommands', () => {
  it('leads with available orders and moves locked ones aside with reasons', () => {
    const commands = buildCommandRegistry(physicalCtx, 'combat');
    const plan = planDockCommands(commands, physicalCtx, undefined, {
      hidePhaseAdvance: false,
    });

    expect(plan.orders.every((entry) => entry.availability.available)).toBe(
      true,
    );
    expect(plan.locked.length).toBeGreaterThan(5);
    for (const entry of plan.locked) {
      expect(entry.availability.available).toBe(false);
      expect(
        entry.command.requiresConfirmation && entry.command.category,
      ).not.toBe('utility');
    }
    expect(plan.orders.map((entry) => entry.command.id)).toContain(
      'heat-end.end-phase',
    );
    expect(plan.risky.map((entry) => entry.command.id)).toEqual([
      'utility.eject',
      'utility.withdraw',
      'utility.concede',
    ]);
  });

  it('drops the phase advance only when the top rail hosts it', () => {
    const commands = buildCommandRegistry(physicalCtx, 'combat');
    const hosted = planDockCommands(commands, physicalCtx, undefined, {
      hidePhaseAdvance: true,
    });
    const ids = [...hosted.orders, ...hosted.locked].map((e) => e.command.id);
    expect(ids).not.toContain('heat-end.end-phase');
  });

  it('keeps playable orders inline but disabled with the gate reason while a surface gate refuses', () => {
    const commands = buildCommandRegistry(physicalCtx, 'combat');
    const gate = { available: false as const, reason: 'Board is behind.' };
    const plan = planDockCommands(commands, physicalCtx, gate, {
      hidePhaseAdvance: false,
    });
    const ungated = planDockCommands(commands, physicalCtx, undefined, {
      hidePhaseAdvance: false,
    });
    expect(plan.orders.map((e) => e.command.id)).toEqual(
      ungated.orders.map((e) => e.command.id),
    );
    expect(plan.orders.length).toBeGreaterThan(0);
    for (const entry of [...plan.orders, ...plan.risky]) {
      expect(entry.availability).toBe(gate);
    }
    expect(plan.gateRefusal).toBe('Board is behind.');
  });
});

describe('CommandDeck while the unit chooses its shots', () => {
  it('marks the orders with an icon, which share one row on a small screen', () => {
    const order = (weaponId: string, label: string) => ({
      weaponId,
      on: true,
      label,
      detail: '',
    });
    const ctx = makeCtx({
      phase: GamePhase.WeaponAttack,
      activeUnitEquipmentOrders: [
        order('flip_arms', 'Flip Arms to the Rear'),
        order('dump-ammo:bin', 'Dump Ammunition (AC/20)'),
        order('blue-shield', 'Blue Shield On'),
      ],
    });
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'combat'),
      ctx,
      undefined,
      { hidePhaseAdvance: true },
    );
    const systems = document.body.appendChild(document.createElement('div'));
    const surface = { shooting: {}, movementActor: null, systems } as never;
    render(
      <BattleSurface.Provider value={surface}>
        <CommandDeck plan={plan} onDispatch={jest.fn()} />
      </BattleSurface.Provider>,
    );
    const marked = (text: string) =>
      Array.from(systems.children)
        .find((child) => child.textContent?.includes(text))
        ?.hasAttribute('data-icon-order');
    expect(marked('Flip Arms to the Rear')).toBe(true);
    expect(marked('Dump Ammunition')).toBe(true);
    expect(marked('Blue Shield On')).toBe(false);
    systems.remove();
  });

  it('holds the ammunition dumps at the unit, behind one button', () => {
    const ctx = makeCtx({
      phase: GamePhase.WeaponAttack,
      activeUnitEquipmentOrders: [
        {
          weaponId: 'dump-ammo:bin',
          on: true,
          label: 'Dump Ammunition (AC/20)',
          detail: '',
        },
      ],
    });
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'combat'),
      ctx,
      undefined,
      { hidePhaseAdvance: true },
    );
    const systems = document.body.appendChild(document.createElement('div'));
    const onDispatch = jest.fn();
    // Only what the deck reads of the live board.
    const surface = { shooting: {}, movementActor: null, systems } as never;
    render(
      <BattleSurface.Provider value={surface}>
        <CommandDeck plan={plan} onDispatch={onDispatch} />
      </BattleSurface.Provider>,
    );
    const dump = () =>
      screen.getByRole('button', {
        name: 'Dump Ammunition (AC/20)',
        hidden: true,
      });
    expect(systems).toContainElement(dump());
    expect(dump()).not.toBeVisible();
    fireEvent.click(within(systems).getByText('Dump Ammunition'));
    fireEvent.click(dump());
    expect(onDispatch).toHaveBeenCalledTimes(1);
    systems.remove();
  });
});

describe('describeDockInstruction', () => {
  it('does not ask for a unit during the End phase', () => {
    const text = describeDockInstruction({
      phase: GamePhase.End,
      interactivePhase: InteractivePhase.SelectUnit,
      canAct: true,
      activeUnitId: null,
      targetUnitId: null,
    });
    expect(text).not.toMatch(/select a unit/i);
    expect(text).toMatch(/next turn/i);
  });

  it('tells the player when the opponent is acting', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.Movement,
        interactivePhase: InteractivePhase.AITurn,
        canAct: false,
        activeUnitId: null,
        targetUnitId: null,
      }),
    ).toMatch(/opponent/i);
  });

  it('asks for a target when a unit is ready to fire', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.WeaponAttack,
        interactivePhase: InteractivePhase.SelectUnit,
        canAct: true,
        activeUnitId: 'unit-a',
        targetUnitId: null,
      }),
    ).toMatch(/target/i);
  });

  // The Physical Attacks panel stands right above the dock and gives the hint.
  it.each([null, 'enemy-1'])(
    'leaves the hint to the Physical Attacks panel whatever the dock target (%s)',
    (targetUnitId) => {
      const text = describeDockInstruction({
        phase: GamePhase.PhysicalAttack,
        interactivePhase: InteractivePhase.SelectUnit,
        canAct: true,
        activeUnitId: 'unit-a',
        targetUnitId,
        pendingUnitCount: 1,
      });
      expect(text).toBe('');
    },
  );

  // Live solo: every unit committed its move, the queue reports 0 pending
  // and End Phase is open, so the dock must not still ask for a unit.
  it.each([
    [GamePhase.Movement, /all units have moved/i],
    [GamePhase.WeaponAttack, /all units have acted/i],
    [GamePhase.PhysicalAttack, /all units have acted/i],
  ])('prompts End Phase when %s has no pending units', (phase, done) => {
    const text = describeDockInstruction({
      phase,
      interactivePhase: InteractivePhase.SelectUnit,
      canAct: true,
      activeUnitId: null,
      targetUnitId: null,
      pendingUnitCount: 0,
    });
    expect(text).toMatch(done);
    expect(text).toMatch(/end the phase/i);
    expect(text).not.toMatch(/select a unit/i);
  });

  it('keeps the end-phase prompt when a confirmed physical attacker stays selected', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.PhysicalAttack,
        canAct: true,
        activeUnitId: 'wvr',
        targetUnitId: null,
        pendingUnitCount: 0,
      }),
    ).toBe('All units have acted. End the phase to continue.');
  });

  it('still asks for a unit while units are pending', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.Movement,
        interactivePhase: InteractivePhase.SelectUnit,
        canAct: true,
        activeUnitId: null,
        targetUnitId: null,
        pendingUnitCount: 2,
      }),
    ).toBe('Select a unit to move.');
  });

  it('keeps the selection prompt when the pending count is unknown', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.Movement,
        canAct: true,
        activeUnitId: null,
        targetUnitId: null,
      }),
    ).toBe('Select a unit to move.');
  });

  // Live sequenced play: the rail's advance reads `Lock Movement` /
  // `Lock Shooting`, not End Phase, and declared shots only resolve when
  // shooting locks, so the dock names the rail's action and says why.
  describe('sequenced phase completion', () => {
    const done = (phase: GamePhase, phaseAdvanceLabel?: string) =>
      describeDockInstruction({
        phase,
        interactivePhase: InteractivePhase.SelectUnit,
        canAct: true,
        activeUnitId: null,
        targetUnitId: null,
        pendingUnitCount: 0,
        phaseAdvanceLabel,
      });

    it('names Lock Movement once every unit has moved', () => {
      expect(done(GamePhase.Movement, 'Lock Movement')).toBe(
        'All units have moved. Lock Movement to continue.',
      );
    });

    it('teaches that declared shots resolve together at Lock Shooting', () => {
      expect(done(GamePhase.WeaponAttack, 'Lock Shooting')).toBe(
        'All shots are declared. Lock Shooting to resolve them together.',
      );
    });

    it('names the melee advance the rail shows', () => {
      expect(done(GamePhase.PhysicalAttack, 'Resolve Early Melee')).toBe(
        'All units have acted. Resolve Early Melee to continue.',
      );
    });

    it.each([GamePhase.Movement, GamePhase.WeaponAttack])(
      'never says End Phase in sequenced %s',
      (phase) => {
        expect(done(phase, 'Lock Movement')).not.toMatch(/end the phase/i);
      },
    );

    it('keeps the End Phase copy when unsequenced', () => {
      expect(done(GamePhase.Movement)).toBe(
        'All units have moved. End the phase to continue.',
      );
    });

    it('keeps the selection prompt while sequenced units are pending', () => {
      expect(
        describeDockInstruction({
          phase: GamePhase.Movement,
          canAct: true,
          activeUnitId: null,
          targetUnitId: null,
          pendingUnitCount: 1,
          phaseAdvanceLabel: 'Lock Movement',
        }),
      ).toBe('Select a unit to move.');
    });

    it('waits for the turn when not in control', () => {
      expect(
        describeDockInstruction({
          phase: GamePhase.WeaponAttack,
          canAct: false,
          activeUnitId: null,
          targetUnitId: null,
          pendingUnitCount: 0,
          phaseAdvanceLabel: 'Lock Shooting',
        }),
      ).toBe('Waiting for your turn.');
    });
  });

  it('does not offer End Phase off-turn even with no pending units', () => {
    expect(
      describeDockInstruction({
        phase: GamePhase.Movement,
        canAct: false,
        activeUnitId: null,
        targetUnitId: null,
        pendingUnitCount: 0,
      }),
    ).toBe('Waiting for your turn.');
  });
});

describe('describeLockedOrders', () => {
  it('names locked orders consistently', () => {
    expect(describeLockedOrders(10)).toBe('10 locked orders');
    expect(describeLockedOrders(1)).toBe('1 locked order');
  });
});

describe('TacticalActionDock command deck', () => {
  it('shows only available orders in the row and lists locked ones with reasons on demand', () => {
    render(
      <TacticalActionDock
        ctx={physicalCtx}
        shellMode="combat"
        onAction={jest.fn()}
      />,
    );
    const orders = screen.getByRole('group', { name: 'Available orders' });
    for (const button of within(orders).getAllByRole('button')) {
      expect(button).toBeEnabled();
    }
    expect(within(orders).queryByText('Punch')).toBeNull();

    const toggle = screen.getByRole('button', { name: /locked orders/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.getByTestId('tactical-action-dock-locked-panel'),
    ).not.toBeVisible();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByTestId('tactical-action-dock-locked-panel');
    expect(panel).toBeVisible();
    expect(
      within(panel).getByTestId('command-disabled-reason-physical.punch'),
    ).toBeVisible();

    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveFocus();
  });

  it('hides the duplicate phase advance only when the host says the rail owns it', () => {
    const { rerender } = render(
      <TacticalActionDock
        ctx={physicalCtx}
        shellMode="combat"
        onAction={jest.fn()}
      />,
    );
    expect(screen.getByTestId('command-btn-heat-end.end-phase')).toBeEnabled();

    rerender(
      <TacticalActionDock
        ctx={physicalCtx}
        shellMode="combat"
        onAction={jest.fn()}
        hidePhaseAdvance
      />,
    );
    expect(screen.queryByTestId('command-btn-heat-end.end-phase')).toBeNull();
  });

  it('announces the instruction and replaces it with a refusing gate reason', () => {
    const { rerender } = render(
      <TacticalActionDock
        ctx={physicalCtx}
        shellMode="combat"
        onAction={jest.fn()}
        infoText="Select an adjacent target, or skip this unit."
      />,
    );
    expect(
      screen.getByTestId('tactical-action-dock-instruction'),
    ).toHaveTextContent('Select an adjacent target');

    rerender(
      <TacticalActionDock
        ctx={physicalCtx}
        shellMode="combat"
        onAction={jest.fn()}
        infoText="Select an adjacent target, or skip this unit."
        commandGate={{ available: false, reason: 'Host left the match.' }}
      />,
    );
    expect(
      screen.getByTestId('tactical-action-dock-instruction'),
    ).toHaveTextContent('Host left the match.');
  });
});

function makeSession(): never {
  return {
    isGameOver: () => false,
    getSession: () => ({ id: 's-1', events: [], currentState: {} }),
    declareWithdrawal: jest.fn(),
    concede: jest.fn(),
  } as unknown as IGameplaySessionPort as never;
}

const playerUnit = {
  id: 'unit-a',
  side: GameSide.Player,
  destroyed: false,
  isWithdrawing: false,
  pilotConscious: true,
} as unknown as IUnitGameState;

describe('WithdrawalTrailingActions', () => {
  it('keeps the withdraw edge picker behind a disclosure on the player turn', () => {
    render(
      <WithdrawalTrailingActions
        interactiveSession={makeSession()}
        sessionId="s-1"
        playerSide={GameSide.Player}
        selectedUnit={playerUnit}
        isPlayerTurn
      />,
    );
    expect(screen.queryByTestId('withdraw-edge-picker')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /withdraw unit/i }));
    expect(screen.getByTestId('withdraw-edge-picker')).toBeVisible();
    expect(screen.getByTestId('concede-button')).toBeEnabled();
  });

  it('shows no dead withdraw control outside the player turn', () => {
    render(
      <WithdrawalTrailingActions
        interactiveSession={makeSession()}
        sessionId="s-1"
        playerSide={GameSide.Player}
        selectedUnit={playerUnit}
        isPlayerTurn={false}
      />,
    );
    expect(screen.queryByTestId('withdraw-control')).toBeNull();
    expect(screen.queryByRole('button', { name: /withdraw unit/i })).toBeNull();
  });
});

describe('GameplayActionDockSlot', () => {
  function renderSlot(props: {
    readonly hasPhaseAdvanceControl?: boolean;
    readonly interactive?: boolean;
  }) {
    return render(
      <TacticalCommandShell viewerPlayerId="p1" shellMode="combat">
        <GameplayActionDockSlot
          actionContext={makeCtx({ phase: GamePhase.End, activeUnitId: null })}
          shellMode="combat"
          gmIntervention={undefined}
          onAction={jest.fn()}
          commandPreviewInputs={{}}
          composerDockContext={undefined}
          attackComposerContext={undefined}
          interactivePhase={InteractivePhase.SelectUnit}
          isPlayerTurn
          canUndo={false}
          interactiveSession={props.interactive ? makeSession() : undefined}
          sessionId="s-1"
          playerSide={GameSide.Player}
          selectedUnit={null}
          hasPhaseAdvanceControl={props.hasPhaseAdvanceControl}
        />
      </TacticalCommandShell>,
    );
  }

  it('keeps Next Turn in the dock unless the top rail hosts it', () => {
    const { unmount } = renderSlot({});
    expect(screen.getByTestId('command-btn-heat-end.next-turn')).toBeEnabled();
    unmount();
    renderSlot({ hasPhaseAdvanceControl: true });
    expect(screen.queryByTestId('command-btn-heat-end.next-turn')).toBeNull();
  });

  it('describes the End phase instead of asking for a unit', () => {
    renderSlot({ hasPhaseAdvanceControl: true });
    const instruction = screen.getByTestId('tactical-action-dock-instruction');
    expect(instruction).toHaveTextContent(/next turn/i);
    expect(instruction).not.toHaveTextContent(/select a unit/i);
  });

  it('leaves the session-wired Withdraw and Concede as the only copies in interactive play', () => {
    renderSlot({ interactive: true });
    expect(screen.queryByTestId('command-btn-utility.withdraw')).toBeNull();
    expect(screen.queryByTestId('command-btn-utility.concede')).toBeNull();
    expect(screen.getByTestId('concede-button')).toBeInTheDocument();
  });
});
