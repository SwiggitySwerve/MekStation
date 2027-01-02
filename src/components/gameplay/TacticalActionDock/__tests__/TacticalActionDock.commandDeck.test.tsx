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

import { createDemoSession } from '@/__fixtures__/gameplay';
import { InteractivePhase } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, type IUnitGameState } from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { BattleSurface } from '../../compactBattle/BattleSurface';
import { GameplayActionDockSlot } from '../../GameplayLayout.actionDockSlot';
import { WithdrawalTrailingActions } from '../../GameplayLayout.sections';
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

describe('CommandDeck on the live board', () => {
  it('leaves melee to the single attack list when the board supplies one', () => {
    const ctx = { ...physicalCtx, targetUnitId: 'enemy' };
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'combat'),
      ctx,
      undefined,
      { hidePhaseAdvance: true },
    );
    const dispatch = jest.fn();
    render(
      <BattleSurface.Provider value={{ panel: 'orders', melee: true } as never}>
        <CommandDeck plan={plan} onDispatch={dispatch} />
      </BattleSurface.Provider>,
    );
    expect(
      plan.orders.some(({ command }) => command.id === 'physical.kick'),
    ).toBe(true);
    expect(screen.queryByTestId('command-btn-physical.kick')).toBeNull();
    expect(screen.queryByText('Attack shortcuts')).toBeNull();
    expect(screen.queryByText(/Locked Orders/)).toBeNull();
  });

  it('keeps a claw squad’s direct declaration and other locked orders in melee', () => {
    const ctx = {
      ...physicalCtx,
      activeUnitId: 'squad',
      selectedUnitId: 'squad',
      activeUnitSmallKind: 'squad' as const,
      activeUnitVibroClawCount: 1,
      targetUnitId: 'enemy',
      activeUnitCannotEject: true,
    };
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'combat'),
      ctx,
      undefined,
      { hidePhaseAdvance: true },
    );
    const dispatch = jest.fn();
    render(
      <BattleSurface.Provider value={{ panel: 'orders', melee: true } as never}>
        <CommandDeck plan={plan} onDispatch={dispatch} />
      </BattleSurface.Provider>,
    );
    fireEvent.click(screen.getByTestId('command-btn-physical.vibro-claw'));
    expect(dispatch.mock.calls[0][0].commit(ctx)).toMatchObject({
      actionId: 'vibro-claw-attack',
      payload: { targetUnitId: 'enemy' },
    });
    const refused = plan.locked.find(
      (entry) => entry.command.category !== 'physical',
    )!;
    fireEvent.click(screen.getByTestId('tactical-action-dock-locked-toggle'));
    expect(
      screen.getByTestId('command-btn-' + refused.command.id),
    ).toBeVisible();
    expect(
      screen.getByTestId('command-btn-' + refused.command.id),
    ).toHaveAccessibleDescription(
      !refused.availability.available ? refused.availability.reason : 'missing',
    );
  });

  it('keeps all selected-unit GM commands visible during a common refusal', () => {
    const ctx = makeCtx({ selectedUnitId: 'atlas', activeUnitId: null });
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'gm'),
      ctx,
      {
        available: false,
        reason: 'Board is behind.',
      },
      { hidePhaseAdvance: false },
    );
    render(<CommandDeck plan={plan} onDispatch={jest.fn()} />);
    const group = within(screen.getByRole('group', { name: 'Unit orders' }));
    const buttons = group.getAllByRole('button');
    expect(buttons).toHaveLength(4);
    for (const button of buttons) expect(button).toBeDisabled();
    expect(
      group.getByText('Board is behind.', { selector: '[data-refusal]' }),
    ).toBeVisible();
  });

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
        order('mount:left_torso', 'Turn Mount Rear (Left Torso)'),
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
    const marked = (name: string) =>
      within(systems)
        .getByRole('button', { name })
        .parentElement?.hasAttribute('data-icon-order');
    expect(marked('Flip Arms to the Rear')).toBe(true);
    expect(marked('Turn Mount Rear (Left Torso)')).toBe(true);
    // A picture, with the name in the tooltip. Two mounts turn the same way,
    // so each also reads which one it is.
    const face = (name: string) => {
      const button = within(systems).getByTitle(name);
      expect(button.querySelector('svg')).not.toBeNull();
      return button.textContent;
    };
    expect(face('Flip Arms to the Rear')).toBe('');
    expect(face('Turn Mount Rear (Left Torso)')).toBe('LT');
    expect(
      within(systems).getByTitle('Dump Ammunition').parentElement,
    ).toHaveAttribute('data-icon-order');
    expect(marked('Blue Shield On')).toBe(false);
    systems.remove();
  });

  it('marks an ordered ammunition dump and hides the trigger when the gate refuses it', () => {
    const ctx = makeCtx({
      phase: GamePhase.Movement,
      activeUnitEquipmentOrders: [
        {
          weaponId: 'dump-ammo:bin',
          on: false,
          label: 'Keep Ammunition (AC/20)',
          detail: '',
        },
      ],
    });
    const systems = document.body.appendChild(document.createElement('div'));
    const commands = buildCommandRegistry(ctx, 'combat');
    function deck(refused: boolean) {
      const plan = planDockCommands(
        commands,
        ctx,
        refused ? { available: false, reason: 'Waiting' } : undefined,
        { hidePhaseAdvance: true },
      );
      return (
        <BattleSurface.Provider value={{ systems } as never}>
          <CommandDeck plan={plan} onDispatch={jest.fn()} />
        </BattleSurface.Provider>
      );
    }
    const { rerender } = render(deck(false));
    expect(
      within(systems).getByTitle('Ammunition dump ordered'),
    ).toHaveAttribute('data-ordered', 'true');
    rerender(deck(true));
    expect(systems.querySelector('summary')).toBeNull();
    systems.remove();
  });

  it.each([
    ['moves', GamePhase.Movement, { movementActor: 'unit-a' }],
    ['shoots', GamePhase.WeaponAttack, { shooting: {}, movementActor: null }],
    ['fights hand to hand', GamePhase.PhysicalAttack, { movementActor: null }],
  ])(
    'holds the ammunition dumps behind one button while the unit %s',
    (_, phase, acts) => {
      const ctx = makeCtx({
        phase,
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
      const surface = { ...acts, systems } as never;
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
      // Only there, not among the orders of a panel as well.
      expect(systems).toContainElement(dump());
      expect(
        within(systems)
          .getByTitle('Dump Ammunition')
          .querySelector('[data-icon-name=ammo]'),
      ).not.toBeNull();
      expect(dump()).not.toBeVisible();
      fireEvent.click(within(systems).getByTitle('Dump Ammunition'));
      expect(dump()).toBeVisible();
      fireEvent.click(dump());
      expect(onDispatch).toHaveBeenCalledTimes(1);
      systems.remove();
    },
  );

  it.each([true, false])(
    'shows Shut Down as an icon with its name in the tooltip (phone=%s)',
    (phone) => {
      const ctx = makeCtx({ activeUnitOrders: ['shut-down'] });
      const plan = planDockCommands(
        buildCommandRegistry(ctx, 'combat'),
        ctx,
        undefined,
        { hidePhaseAdvance: true },
      );
      const systems = document.body.appendChild(document.createElement('div'));
      const surface = { phone, movementActor: 'unit-a', systems } as never;
      render(
        <BattleSurface.Provider value={surface}>
          <CommandDeck plan={plan} onDispatch={jest.fn()} />
        </BattleSurface.Provider>,
      );
      const order = within(systems).getByRole('button', { name: 'Shut Down' });
      expect(order).toHaveTextContent('');
      expect(order).toHaveAttribute('title', 'Shut Down');
      expect(order.querySelector('[data-icon-name="power"]')).not.toBeNull();
      systems.remove();
    },
  );

  it('stands every order of a moving unit beside it, and lists no locked ones', () => {
    const ctx = makeCtx({
      movementComposerActive: true,
      activeUnitOrders: ['shut-down'],
      activeUnitVehicleMotionType: GroundMotionType.VTOL,
      activeUnitVehicleAltitude: 2,
      movementCapability: {
        walkMP: 5,
        runMP: 8,
        jumpMP: 0,
        unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
      },
      activeUnitConversionMode: 'mek',
    });
    const plan = planDockCommands(
      buildCommandRegistry(ctx, 'combat'),
      ctx,
      undefined,
      { hidePhaseAdvance: true },
    );
    const names = [
      'Activate MASC',
      'Activate Supercharger',
      'Shut Down',
      'Climb',
      'Descend',
      'Vehicle Mode',
    ];
    expect(plan.orders.map(({ command }) => command.label)).toEqual(
      expect.arrayContaining([...names, 'Cancel']),
    );
    expect(plan.locked.length).toBeGreaterThan(0);
    const systems = document.body.appendChild(document.createElement('div'));
    const onDispatch = jest.fn();
    const deck = (movementActor: string | null) => (
      <BattleSurface.Provider value={{ movementActor, systems } as never}>
        <CommandDeck plan={plan} onDispatch={onDispatch} />
      </BattleSurface.Provider>
    );
    const { container, rerender } = render(deck('unit-a'));
    for (const [index, name] of names.entries()) {
      fireEvent.click(within(systems).getByRole('button', { name }));
      expect(onDispatch).toHaveBeenCalledTimes(index + 1);
      expect(onDispatch.mock.lastCall?.[0]).toMatchObject({ label: name });
    }
    // Undo takes the draft back; what is locked explains itself elsewhere.
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    expect(screen.queryByText(/Locked Orders?/)).toBeNull();
    // Every order the plan offers stands there, whatever its kind.
    const stands = Array.from(
      systems.querySelectorAll('[data-command-id]'),
      (button) => button.getAttribute('data-command-id'),
    );
    expect(stands.toSorted()).toEqual(
      plan.orders
        .map(({ command }) => command.id)
        .filter((id) => id !== 'movement.cancel')
        .toSorted(),
    );
    expect(container.querySelector('[data-command-id]')).toBeNull();

    // Without a moving unit the panel keeps the movement orders.
    rerender(deck(null));
    expect(
      within(systems).queryByRole('button', { name: 'Activate MASC' }),
    ).toBeNull();
    expect(
      within(container).getByRole('button', { name: 'Activate MASC' }),
    ).toBeVisible();
    expect(
      within(container).getByRole('button', { name: /Locked Orders?/ }),
    ).toBeVisible();
    systems.remove();
  });
});

describe('describeDockInstruction', () => {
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
    expect(describeLockedOrders(10)).toBe('10 Locked Orders');
    expect(describeLockedOrders(1)).toBe('1 Locked Order');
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
    // One reason locks many orders, and stands over them once.
    const reason = within(panel).getByRole('heading', {
      name: 'Choose a target first.',
    });
    for (const name of ['Punch', 'Kick'])
      expect(
        within(reason.closest('section')!).getByText(name).closest('button'),
      ).toHaveAccessibleDescription('Choose a target first.');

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

function makeSession(config: object = { mapRadius: 8 }): never {
  return {
    isGameOver: () => false,
    getSession: () => ({ id: 's-1', config, events: [], currentState: {} }),
    declareWithdrawal: jest.fn(),
    concede: jest.fn(),
  } as unknown as IGameplaySessionPort as never;
}

const playerUnit: IUnitGameState = {
  ...createDemoSession().currentState.units['unit-player-1'],
  id: 'unit-a',
  isWithdrawing: false,
};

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
    expect(
      screen.queryByTestId('withdraw-edge-picker'),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /withdraw unit/i }));
    expect(screen.getByTestId('withdraw-edge-picker')).toBeVisible();
    expect(screen.getByTestId('concede-button')).toBeEnabled();
  });

  it('never carries an open withdrawal order across a change of unit', () => {
    const session = makeSession();
    const actions = (id: string) => (
      <WithdrawalTrailingActions
        interactiveSession={session}
        sessionId="s-1"
        playerSide={GameSide.Player}
        selectedUnit={{ ...playerUnit, id }}
        isPlayerTurn
      />
    );
    const { rerender } = render(actions('unit-a'));
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    fireEvent.click(screen.getByTestId('withdraw-edge-east'));
    expect(screen.getByText('Withdraw east?')).toBeVisible();
    rerender(actions('unit-b'));
    expect(screen.queryByTestId('withdraw-disclosure')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    expect(screen.getByText('Pick an exit edge')).toBeVisible();
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getByTestId('withdraw-declare-button')).toBeDisabled();
  });

  it('names the edges as the board of the battle lies', () => {
    const session = makeSession({ mapRadius: 19, mapHalfWidth: 11 });
    const actions = (unit: IUnitGameState) => (
      <WithdrawalTrailingActions
        interactiveSession={session}
        sessionId="s-1"
        playerSide={GameSide.Player}
        selectedUnit={unit}
        isPlayerTurn
      />
    );
    const { rerender } = render(actions(playerUnit));
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    fireEvent.click(screen.getByTestId('withdraw-edge-south'));
    expect(screen.getByText('Withdraw west?')).toBeVisible();
    rerender(
      actions({
        ...playerUnit,
        isWithdrawing: true,
        retreatTargetEdge: 'south',
      }),
    );
    expect(screen.getByTestId('withdraw-status')).toHaveTextContent(
      'Withdrawing west',
    );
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
        interactiveSession={props.interactive ? makeSession() : undefined}
        sessionId="s-1"
        playerSide={GameSide.Player}
        selectedUnit={null}
        hasPhaseAdvanceControl={props.hasPhaseAdvanceControl}
      />,
    );
  }

  it('keeps Next Round in the dock unless the top rail hosts it', () => {
    const { unmount } = renderSlot({});
    const advance = screen.getByTestId('command-btn-heat-end.next-turn');
    expect(advance).toBeEnabled();
    expect(advance).toHaveAccessibleName(/Next Round/);
    unmount();
    renderSlot({ hasPhaseAdvanceControl: true });
    expect(screen.queryByTestId('command-btn-heat-end.next-turn')).toBeNull();
  });

  it('describes the End phase instead of asking for a unit', () => {
    renderSlot({ hasPhaseAdvanceControl: true });
    const instruction = screen.getByTestId('tactical-action-dock-instruction');
    expect(instruction).toHaveTextContent(/next round/i);
    expect(instruction).not.toHaveTextContent(/select a unit/i);
  });

  it('leaves the session-wired Withdraw and Concede as the only copies in interactive play', () => {
    renderSlot({ interactive: true });
    expect(screen.queryByTestId('command-btn-utility.withdraw')).toBeNull();
    expect(screen.queryByTestId('command-btn-utility.concede')).toBeNull();
    expect(screen.getByTestId('concede-button')).toBeInTheDocument();
  });
});

it('says under the order that a LandAirMech in Fighter Mode only taxis', () => {
  render(
    <TacticalActionDock
      shellMode="combat"
      ctx={makeCtx({
        phase: GamePhase.Movement,
        activeUnitProne: false,
        activeUnitConversionMode: 'airmek',
        movementCapability: {
          walkMP: 15,
          runMP: 23,
          jumpMP: 5,
          unitHeight: 1,
          unitHeightProfile: { kind: 'lam', standingHeight: 1 },
        },
      })}
      onAction={jest.fn()}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Fighter Mode' }),
  ).toHaveAccessibleDescription('Only taxis: it cannot take off yet');
  expect(
    screen.getByRole('button', { name: 'Mek Mode' }),
  ).not.toHaveAccessibleDescription('Only taxis: it cannot take off yet');
});
