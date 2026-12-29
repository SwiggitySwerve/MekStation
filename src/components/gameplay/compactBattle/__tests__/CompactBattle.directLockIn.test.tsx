/**
 * Phone battle with a valid movement draft: once the Orders step reads as a
 * picked mode (OrderStep `lock-in`), Lock In is directly visible and
 * actionable with the Orders sheet closed. There is still exactly one commit
 * control, whether Orders is open or closed, and it commits once. Facing
 * stays reachable through Orders, a forecast piloting roll still travels with
 * Lock In, and Lock In stays disabled until a mode is picked.
 */
import '@testing-library/jest-dom';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  GamePhase,
  MovementType,
  type IBudgetOption,
} from '@/types/gameplay';

import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
  resizeBattle,
} from '../../__tests__/addInteractiveCombatCoreUI.smoke.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const BUDGETS: readonly IBudgetOption[] = [
  {
    mode: MovementType.Walk,
    budgetMp: 3,
    ledgerMp: 1,
    affordable: true,
    heatGenerated: 1,
    attackerToHitModifier: 1,
  },
  {
    mode: MovementType.Run,
    budgetMp: 5,
    ledgerMp: 1,
    affordable: true,
    heatGenerated: 2,
    attackerToHitModifier: 2,
    checks: [
      {
        reason: 'Running on pavement while turning',
        reasonCode: 'skid',
        hex: { q: 0, r: 0 },
        step: 1,
        targetNumber: 7,
        additionalModifier: 1,
      },
    ],
  },
];

const original = { width: window.innerWidth, height: window.innerHeight };

function play(withRoute = false) {
  const base = createDemoSession();
  const session = {
    ...base,
    // Units stand two hexes out; a radius 3 board still surrounds them.
    config: { ...base.config, mapRadius: 3 },
    currentState: {
      ...base.currentState,
      phase: GamePhase.Movement,
      sequencedTurns: true as const,
    },
  };
  useGameplayStore.setState({ session });
  const lockIn = jest.fn(useGameplayStore.getState().lockIn);
  const commit = jest.fn();
  useGameplayStore.setState({ lockIn, commitComposedMovement: commit });
  // Set an explicit facing so the route has an orientation before Lock In.
  const tip = { q: 0, r: -1 };
  act(() =>
    useGameplayStore
      .getState()
      .setFinalFacing(Facing.Northeast, 1, Facing.North),
  );
  const onAction = jest.fn();
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="unit-player-1"
      onUnitSelect={jest.fn()}
      onAction={onAction}
      isPlayerTurn
      interactiveSession={createInteractiveSessionStub(session)}
      intentComposer={{
        composerActive: true,
        composedLegs: withRoute
          ? [
              {
                from: { hex: { q: 0, r: 0 }, facingChange: 0 },
                to: { hex: tip, facingChange: 0 },
                path: [tip],
                mpCost: 1,
              },
            ]
          : [],
        lastWaypointHex: withRoute ? tip : null,
        finalFacing: Facing.Northeast,
        budgetOptions: BUDGETS,
        onPopLastWaypoint: jest.fn(),
        onFacingSelect: jest.fn(),
      }}
    />,
  );
  return { onAction, lockIn, commit };
}

const panel = () => screen.getByTestId('compact-panel');
const ordersOpen = () => panel().getAttribute('data-battle-panel') === 'orders';

async function openOrders(): Promise<void> {
  if (!ordersOpen())
    await userEvent.click(screen.getByTestId('compact-orders'));
  expect(ordersOpen()).toBe(true);
}

async function closeOrders(): Promise<void> {
  if (ordersOpen()) await userEvent.click(screen.getByTestId('compact-orders'));
  expect(panel()).not.toHaveAttribute('data-battle-panel');
}

/** Every rendered Lock In, visible or not: there must only ever be one. */
function onlyLockIn(): HTMLElement {
  const all = screen.getAllByTestId('movement-lock-in-btn');
  expect(all).toHaveLength(1);
  return all[0];
}

async function pickRun(): Promise<void> {
  await openOrders();
  await userEvent.click(
    screen.getByTestId(`budget-option-${MovementType.Run}`),
  );
  expect(screen.getByTestId('compact-orders')).toHaveTextContent(
    /Run 1 of 5 MP/,
  );
}

describe('Phone movement draft: direct Lock In', () => {
  beforeEach(() => {
    resizeBattle(390, 844);
  });

  afterEach(() => {
    resizeBattle(original.width, original.height);
    act(() => {
      useGameplayStore.getState().resetComposition();
      useGameplayStore.setState({ session: null });
    });
  });

  it('keeps map and layer groups in the menu and remembers each layer when it closes', async () => {
    const user = userEvent.setup();
    const { commit } = play(true);
    const tools = within(screen.getByRole('group', { name: 'Battle tools' }));
    const menu = tools.getByRole('button', { name: 'Battle menu' });
    expect(tools.getAllByRole('button')).toEqual([menu]);
    const actions = within(panel());
    const camera = ['zoom-in-btn', 'zoom-out-btn', 'reset-view-btn'];
    for (const id of camera) expect(screen.getByTestId(id)).not.toBeVisible();
    for (const id of ['projection-rotate-left', 'projection-rotate-right']) {
      const control = screen.getByTestId(id);
      expect(control).toBeVisible();
      expect(panel()).not.toContainElement(control);
    }
    await user.click(menu);
    const targeting = actions.getByRole('button', { name: 'Targeting' });
    const terrain = actions.getByRole('button', { name: 'Terrain' });
    await user.click(actions.getByRole('button', { name: 'Map' }));
    for (const id of camera) expect(actions.getByTestId(id)).toBeVisible();
    await user.click(menu);
    expect(panel()).not.toBeVisible();
    await user.click(menu);
    await user.click(targeting);
    expect(targeting).toHaveAttribute('aria-expanded', 'true');
    expect(panel()).toHaveAttribute('data-map-section', 'Targeting');
    const sight = actions.getByRole('button', { name: 'Line of sight' });
    const arcs = actions.getByRole('button', { name: 'Firing arcs' });
    expect(actions.queryByRole('button', { name: 'Elevation' })).toBeNull();
    await user.click(sight);
    const expectedArc = arcs.getAttribute('aria-pressed') !== 'true';
    await user.click(arcs);
    expect(sight).toHaveAttribute('aria-pressed', 'true');
    expect(arcs).toHaveAttribute('aria-pressed', String(expectedArc));
    await user.click(menu);
    await user.click(menu);
    await user.click(terrain);
    expect(targeting).toHaveAttribute('aria-expanded', 'false');
    expect(terrain).toHaveAttribute('aria-expanded', 'true');
    expect(actions.queryByRole('button', { name: 'Line of sight' })).toBeNull();
    expect(actions.getByRole('button', { name: 'Movement' })).toBeVisible();
    expect(actions.getByRole('button', { name: 'Elevation' })).toBeVisible();
    expect(actions.getByRole('button', { name: 'Cover' })).toBeVisible();
    await user.click(menu);
    expect(panel()).not.toBeVisible();
    await user.click(menu);
    await user.click(targeting);
    expect(
      actions.getByRole('button', { name: 'Line of sight' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      actions.getByRole('button', { name: 'Firing arcs' }),
    ).toHaveAttribute('aria-pressed', String(expectedArc));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(menu).toHaveFocus());
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps the triangle off the selected safe route and labels alternative risks', async () => {
    play(true);
    await openOrders();
    const risk = () => screen.queryByTestId('movement-risk');
    expect(risk()).toBeVisible();
    await userEvent.click(screen.getByTestId('budget-option-walk'));
    expect(risk()).toBeNull();
    expect(screen.getByTestId('budget-option-run')).toHaveAttribute(
      'data-budget-checks',
      '1',
    );
    await closeOrders();
    expect(risk()).toBeNull();
    expect(onlyLockIn()).toHaveAccessibleName('Lock in movement at Walk');
  });

  it('offers speeds as counted chevrons and opens roll details without submitting the route', async () => {
    const user = userEvent.setup();
    const { commit } = play(true);
    await openOrders();
    const walk = screen.getByTestId('budget-option-walk');
    const run = screen.getByTestId('budget-option-run');
    expect(walk.querySelectorAll('[data-speed-mark]')).toHaveLength(1);
    expect(run.querySelectorAll('[data-speed-mark]')).toHaveLength(2);
    expect(walk).toHaveAccessibleName(/Walk budget 3 MP/);
    expect(run).toHaveAccessibleName(/Run budget 5 MP/);
    expect(run.querySelector('[data-speed]')).toHaveTextContent('5');
    const opener = screen.getByTestId('compact-orders');
    expect(opener.querySelector('[data-speed]')).toBeNull();
    expect(opener.querySelector('[data-icon-name="close"]')).not.toBeNull();
    await user.click(run);
    await closeOrders();
    const risk = screen.getByRole('button', { name: /Review 1 piloting roll/ });
    expect(risk).toHaveAttribute('aria-expanded', 'false');
    await user.click(risk);
    expect(risk).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('budget-check-run-0')).toBeVisible();
    expect(screen.getByTestId('budget-check-run-0')).toHaveTextContent(
      /0,0.*TN 7.*Running on pavement/,
    );
    expect(onlyLockIn()).toBeVisible();
    await user.click(risk);
    expect(screen.getByTestId('budget-check-run-0')).not.toBeVisible();
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps the wide speed choices and postures beside the piloting rolls', async () => {
    resizeBattle(1440, 900);
    const { commit } = play(true);
    const run = screen.getByTestId('budget-option-run');
    const posture = screen.getByTestId('posture-action-HULL_DOWN');
    await userEvent.click(run);
    const risk = screen.getByRole('button', { name: /Review 1 piloting roll/ });
    await userEvent.click(risk);
    expect(panel()).toHaveAttribute('data-battle-panel', 'checks');
    expect(within(panel()).getByTestId('budget-check-run-0')).toBeVisible();
    expect(run).toBeVisible();
    expect(posture).toBeVisible();
    expect(panel()).not.toContainElement(run);
    await userEvent.click(risk);
    expect(panel()).toContainElement(run);
    expect(commit).not.toHaveBeenCalled();
  });

  it('moves focus into the visible list when opening the menu during a draft', async () => {
    const user = userEvent.setup();
    const { commit } = play(true);
    await user.click(screen.getByTestId('compact-status'));
    const active = panel().querySelector(
      'button[data-force-tone][aria-current="true"]',
    );
    expect(active).toHaveFocus();
    expect(active).toBeVisible();
    const menu = screen.getByTestId('compact-menu');
    await user.click(menu);
    expect(
      within(panel()).getByRole('button', { name: 'Unit actions' }),
    ).toHaveFocus();
    expect(within(panel()).getByRole('button', { name: 'Help' })).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(menu).toHaveFocus());
    expect(commit).not.toHaveBeenCalled();
  });

  it('opens the modes with the postures and keeps one forecast and commit through both', async () => {
    const { commit } = play(true);
    await openOrders();
    const posture = screen.getByTestId('movement-posture-palette');
    const run = screen.getByTestId('budget-option-run');
    expect(within(panel()).queryByRole('heading')).not.toBeInTheDocument();
    // Nothing is a second tap away, and no list of prices lies over the map.
    expect(screen.queryByRole('button', { name: /^More/ })).toBeNull();
    expect(screen.queryByTestId('movement-cost-ledger')).toBeNull();
    expect(panel()).toContainElement(posture);
    expect(posture).toBeVisible();
    expect(run).toBeVisible();
    expect(screen.getByTestId('budget-check-run-0')).not.toBeVisible();
    expect(screen.getByTestId('movement-risk')).toBeVisible();
    await pickRun();
    const summary = screen.getByTestId('movement-lock-in-summary');
    const lock = onlyLockIn();
    expect(screen.getByTestId('compact-orders')).toContainElement(summary);
    expect(panel()).not.toContainElement(lock);
    expect(lock).toHaveAccessibleDescription(
      /Run 1 of 5 MP.*Heat \+2.*Fire \+2.*1 roll/,
    );
    await closeOrders();
    expect(posture).not.toBeVisible();
    expect(run).not.toBeVisible();
    expect(onlyLockIn()).toBe(lock);
    expect(summary).toBeVisible();
    await openOrders();
    expect(posture).toBeVisible();
    expect(run).toBeVisible();
    expect(run).toHaveAttribute('aria-pressed', 'true');
    expect(onlyLockIn()).toBe(lock);
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps only the final heading when the same route price is visible across screen sizes', async () => {
    play(true);
    await pickRun();
    const total = () => screen.getByTestId('waypoint-route-total');
    expect(total().querySelector('rect, text')).toBeNull();
    await closeOrders();
    const marker = screen.getByTestId('waypoint-marker-0--1');
    expect(marker.querySelector('[data-route-facing]')).toHaveAttribute(
      'data-route-facing',
      String(Facing.Northeast),
    );
    expect(total()).toHaveAttribute('data-route-total-mode', MovementType.Run);
    expect(total()).toHaveAttribute('data-route-total-mp', '1');
    expect(total().querySelector('rect, text')).toBeNull();
    expect(
      screen
        .getByTestId('waypoint-layer')
        .querySelectorAll('[data-route-facing]'),
    ).toHaveLength(1);
    expect(onlyLockIn()).toHaveAccessibleDescription(/Run 1 of 5 MP.*1 roll/);
    expect(marker).toHaveAccessibleName(/Remove last waypoint/);
    await openOrders();
    expect(total().querySelector('rect, text')).toBeNull();
    await closeOrders();
    for (const [width, height] of [
      [900, 1180],
      [1440, 900],
    ]) {
      resizeBattle(width, height);
      expect(
        screen.getByTestId('focused-movement-effects'),
      ).toHaveAccessibleName(/Run 1 of 5 MP/);
      expect(total().querySelector('rect, text')).toBeNull();
      expect(total()).toHaveAttribute(
        'aria-label',
        'Run total 1 MP, facing Northeast',
      );
    }
  });

  it('lets the player reopen the order from its full cost and fire forecast without submitting', async () => {
    const { commit } = play(true);
    await pickRun();
    await closeOrders();
    const edit = screen.getByTestId('compact-orders');
    const summary = screen.getByTestId('movement-lock-in-summary');
    expect(edit).toContainElement(summary);
    // Its face is the chosen speed: two chevrons and the MP of the run.
    expect(edit.querySelectorAll('[data-speed-mark]')).toHaveLength(2);
    expect(edit.querySelector('[data-speed]')).toHaveTextContent('5');
    expect(edit.querySelector('[data-icon-name="chevrons-right"]')).toBeNull();
    const effects = screen.getByTestId('focused-movement-effects');
    expect(effects).not.toBeVisible();
    const menu = screen.getByTestId('compact-menu');
    await userEvent.click(menu);
    await userEvent.click(
      within(panel()).getByRole('button', { name: 'Unit actions' }),
    );
    expect(effects).toBeVisible();
    expect(effects).toHaveAccessibleName(
      /Run 1 of 5 MP.*Heat \+2.*Your fire \+2/,
    );
    expect(edit).not.toContainElement(effects);
    await userEvent.click(menu);
    expect(effects).not.toBeVisible();
    expect(screen.getByTestId('facing-picker-trigger')).toBeVisible();
    expect(summary).toHaveTextContent(/Heat \+2.*Fire \+2/);
    expect(edit).toHaveAccessibleName(/Edit route and facing/);
    expect(edit).not.toContainElement(onlyLockIn());
    await userEvent.click(edit);
    expect(ordersOpen()).toBe(true);
    expect(edit.querySelector('[data-speed]')).toBeNull();
    expect(screen.getByTestId('movement-risk')).toBeVisible();
    expect(commit).not.toHaveBeenCalled();
    await closeOrders();
    expect(screen.getByTestId('compact-orders')).toContainElement(
      screen.getByTestId('movement-lock-in-summary'),
    );
    expect(onlyLockIn()).toBeEnabled();
  });

  it('announces a declined order with the sheet closed and keeps its single notice on reopening', async () => {
    const { commit } = play(true);
    commit.mockImplementationOnce((intent) => {
      useGameplayStore.setState({
        movementIntent: { ...intent, lockedMode: null },
      });
    });
    await pickRun();
    await closeOrders();
    const draft = useGameplayStore.getState().movementIntent.items;
    await userEvent.click(onlyLockIn());
    const refusal = () => screen.getByTestId('movement-lock-in-feedback');
    expect(ordersOpen()).toBe(false);
    expect(refusal()).toHaveTextContent(/Move declined/);
    expect(refusal().closest('[data-battle-window]')).toHaveAttribute(
      'data-battle-window',
      'orders',
    );
    expect(refusal()).toBeVisible();
    expect(refusal()).toHaveAttribute('role', 'status');
    expect(useGameplayStore.getState().movementIntent.items).toBe(draft);
    expect(commit).toHaveBeenCalledTimes(1);
    await openOrders();
    expect(refusal()).toBeVisible();
    expect(onlyLockIn()).toBeDisabled();
    await userEvent.click(screen.getByTestId('budget-option-walk'));
    expect(refusal()).toBeEmptyDOMElement();
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('shows one actionable Lock In with Orders closed and commits once', async () => {
    const { onAction, lockIn, commit } = play();
    expect(screen.getByTestId('compact-battle')).toBeInTheDocument();
    await pickRun();
    await closeOrders();

    const button = onlyLockIn();
    expect(button).toBeVisible();
    expect(button).toBeEnabled();
    expect(button).toHaveAccessibleName('Lock in movement at Run');
    // The forecast roll still travels with the commit it describes.
    const summary = screen.getByTestId('movement-lock-in-summary');
    expect(summary).toBeVisible();
    expect(summary).toHaveTextContent('1 roll');
    expect(button).toHaveAccessibleDescription(/1 roll/);

    await userEvent.click(button);
    expect(lockIn).toHaveBeenCalledTimes(1);
    expect(lockIn).toHaveBeenCalledWith(MovementType.Run);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0][1]).toBe(MovementType.Run);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('keeps a single commit and facing access with Orders open, and commits once', async () => {
    const { lockIn, commit } = play();
    await pickRun();
    await closeOrders();
    expect(onlyLockIn()).toBeVisible();

    await openOrders();
    const facing = screen.getByTestId('facing-picker-trigger');
    expect(facing).toBeVisible();
    expect(panel()).not.toContainElement(facing);
    await userEvent.click(facing);
    expect(facing).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Turn left' })).toBeVisible();
    expect(screen.getByTestId('budget-option-run')).not.toBeVisible();
    expect(onlyLockIn()).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(facing).toHaveAttribute('aria-expanded', 'false');
    // The pad and the speeds take turns in this corner.
    await openOrders();
    expect(facing).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('budget-option-run')).toBeVisible();
    // The warning remains a distinct control beside the commit.
    expect(screen.getByTestId('movement-risk')).toBeVisible();
    const button = onlyLockIn();
    expect(button).toBeVisible();
    expect(button).toBeEnabled();

    await userEvent.click(button);
    expect(lockIn).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('offers no actionable Lock In with Orders closed before a mode is picked', async () => {
    const { lockIn, commit } = play();
    await openOrders();
    expect(onlyLockIn()).toBeDisabled();
    await closeOrders();
    expect(screen.getByTestId('compact-orders')).toHaveTextContent(
      /Choose mode/,
    );
    const button = onlyLockIn();
    expect(button).not.toBeVisible();
    expect(button).toBeDisabled();
    expect(lockIn).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });
});
