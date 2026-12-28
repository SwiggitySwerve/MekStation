/**
 * Resizing across the wide/small battle breakpoints keeps the board, the
 * player's pending movement choice and a single commit control. Map tools
 * move into the menu when space is short.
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
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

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
  },
];

const original = {
  width: window.innerWidth,
  height: window.innerHeight,
};

function play() {
  const base = createDemoSession();
  const session = {
    ...base,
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
  // A same-hex turn is a real composed order, so the budgets ask for a mode.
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
        composedLegs: [],
        lastWaypointHex: null,
        budgetOptions: BUDGETS,
        onPopLastWaypoint: jest.fn(),
        onFacingSelect: jest.fn(),
      }}
    />,
  );
  return { onAction, lockIn, commit };
}

function shell(): 'desktop' | 'compact' {
  const wide = screen.queryByTestId('desktop-battle');
  const small = screen.queryByTestId('compact-battle');
  // Exactly one root, and it never brings size-specific controls with it.
  expect([wide, small].filter(Boolean)).toHaveLength(1);
  expect(
    Array.from(document.querySelectorAll('[data-testid^="desktop-"]')).filter(
      (node) => node !== wide,
    ),
  ).toEqual([]);
  return wide ? 'desktop' : 'compact';
}

const panel = () => screen.getByTestId('compact-panel');
const openPanel = () => panel().getAttribute('data-battle-panel');

/** Phone and short-window layouts place camera and layers in the menu. */
function expectSharedControls(phone = false): void {
  for (const id of [
    'compact-controls',
    'compact-status',
    'compact-menu',
    'compact-focus',
  ]) {
    const all = screen.getAllByTestId(id);
    expect([id, all.length]).toEqual([id, 1]);
    expect(all[0]).toBeVisible();
  }
  // A wide board shows the speeds for the whole move; a small one opens them.
  const wide = shell() === 'desktop';
  expect(screen.queryAllByTestId('compact-orders')).toHaveLength(wide ? 0 : 1);
  expect(screen.queryAllByTestId('movement-step')).toHaveLength(wide ? 1 : 0);
  for (const id of ['compact-map', 'compact-terrain', 'compact-targeting']) {
    const trigger = screen.getByTestId(id);
    if (phone) {
      // They wait in the tool panel, also while the corner shows the speeds.
      expect(trigger.closest('[data-battle-window]')).toHaveClass('panel');
      expect(trigger).not.toBeVisible();
    } else expect(trigger).toBeVisible();
  }
  if (phone) {
    expect(screen.queryByRole('group', { name: 'Camera' })).toBeNull();
    expect(screen.getByTestId('compact-round-bar')).toBeVisible();
  } else expect(screen.getByTestId('compact-lens')).toBeVisible();
}

/** Exactly one visible commit control, carrying the pending Run choice. */
function expectSingleRunCommit(): HTMLElement {
  const commits = screen.getAllByTestId('movement-lock-in-btn');
  expect(commits).toHaveLength(1);
  expect(commits[0]).toBeVisible();
  expect(commits[0]).toBeEnabled();
  expect(commits[0]).toHaveAccessibleName('Lock in movement at Run');
  return commits[0];
}

describe('Battle layout across resize breakpoints', () => {
  afterEach(() => {
    resizeBattle(original.width, original.height);
    act(() => {
      useGameplayStore.getState().resetComposition();
      useGameplayStore.setState({ session: null });
    });
  });

  it('keeps the same board, chosen layers and stowed controls across a rotation', async () => {
    resizeBattle(1280, 720);
    play();
    expect(shell()).toBe('desktop');
    expectSharedControls();
    const board = screen.getByTestId('hex-map-container');
    const layer = (name: string) =>
      within(panel()).getByRole('button', { name });
    // Layers start stowed in their groups on the wide board, too.
    expect(openPanel()).toBe('orders');
    expect(screen.queryByRole('button', { name: 'Cover' })).toBeNull();
    await userEvent.click(screen.getByTestId('compact-terrain'));
    expect(openPanel()).toBe('map');
    const covered = layer('Cover').getAttribute('aria-pressed') !== 'true';
    await userEvent.click(layer('Cover'));
    expect(layer('Cover')).toHaveAttribute('aria-pressed', String(covered));

    // Both orientations share the active group, its buttons and its focus.
    const cover = layer('Cover');
    expect(cover).toHaveFocus();
    resizeBattle(390, 844);
    expect(shell()).toBe('compact');
    expectSharedControls(true);
    expect(board.isConnected).toBe(true);
    expect(screen.getByTestId('hex-map-container')).toBe(board);
    expect(openPanel()).toBe('map');
    expect(layer('Cover')).toBe(cover);
    expect(cover).toHaveFocus();
    expect(layer('Cover')).toHaveAttribute('aria-pressed', String(covered));
    const menu = screen.getByTestId('compact-menu');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(menu).toHaveFocus());
    await userEvent.click(menu);
    await userEvent.click(layer('Targeting'));
    expect(screen.getByTestId('compact-targeting')).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const sighted =
      layer('Line of sight').getAttribute('aria-pressed') !== 'true';
    await userEvent.click(layer('Line of sight'));
    expect(layer('Line of sight')).toHaveAttribute(
      'aria-pressed',
      String(sighted),
    );

    resizeBattle(1280, 720);
    expect(shell()).toBe('desktop');
    expectSharedControls();
    expect(screen.getByTestId('hex-map-container')).toBe(board);
    expect(openPanel()).toBe('map');
    expect(panel()).toHaveAttribute('data-map-section', 'Targeting');
    expect(screen.queryByRole('button', { name: 'Cover' })).toBeNull();
    expect(layer('Line of sight')).toHaveFocus();
    await userEvent.click(screen.getByTestId('compact-terrain'));
    expect(layer('Cover')).toHaveAttribute('aria-pressed', String(covered));
    await userEvent.click(screen.getByTestId('compact-targeting'));
    expect(layer('Line of sight')).toHaveAttribute(
      'aria-pressed',
      String(sighted),
    );
  });

  it('keeps the pending mode and one commit through repeated width and height swaps, and commits once on Enter', async () => {
    resizeBattle(1024, 800);
    const { onAction, lockIn, commit } = play();
    expect(shell()).toBe('desktop');
    expectSharedControls();

    // The chosen mode puts Lock In on the board at every size.
    const step = () =>
      screen.getByTestId(
        shell() === 'desktop' ? 'movement-step' : 'compact-orders',
      );
    const run = () => screen.getByTestId(`budget-option-${MovementType.Run}`);
    expect(step()).toHaveAttribute('data-move-step', 'choose-mode');
    expect(openPanel()).toBe('orders');
    expect(run()).toBeVisible();
    await userEvent.click(run());
    expect(run()).toHaveAttribute('aria-pressed', 'true');
    const first = expectSingleRunCommit();
    expect(panel()).not.toContainElement(first);
    expect(screen.getByTestId('map-panel')).toContainElement(first);

    const steps: ReadonlyArray<
      readonly [number, number, 'desktop' | 'compact']
    > = [
      [1023, 800, 'compact'],
      [1024, 800, 'desktop'],
      [1023, 800, 'compact'],
      [1024, 800, 'desktop'],
      [1280, 599, 'compact'],
      [1280, 600, 'desktop'],
      [1280, 599, 'compact'],
      [1024, 800, 'desktop'],
    ];
    let opened = false;
    for (const [width, height, expected] of steps) {
      resizeBattle(width, height);
      expect([width, height, shell()]).toEqual([width, height, expected]);
      expectSharedControls(height === 599);
      expect([width, height, openPanel()]).toEqual([
        width,
        height,
        opened || expected === 'desktop' ? 'orders' : null,
      ]);
      expectSingleRunCommit();
      expect(step()).toHaveAttribute('data-move-step', 'lock-in');
      expect(step()).toHaveTextContent('Run');
      // The commit stays single with Orders open, and the mode stays picked.
      if (openPanel() === null) {
        await userEvent.click(step());
        opened = true;
      }
      expect(openPanel()).toBe('orders');
      expect(run()).toBeVisible();
      expect(run()).toHaveAttribute('aria-pressed', 'true');
      expectSingleRunCommit();
    }
    expect(lockIn).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();

    // Enter on the one focused commit runs the composer's lock-in exactly once
    // and is not also taken by a phase shortcut.
    expectSingleRunCommit().focus();
    await userEvent.keyboard('{Enter}');
    expect(lockIn).toHaveBeenCalledTimes(1);
    expect(lockIn).toHaveBeenCalledWith(MovementType.Run);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit.mock.calls[0][1]).toBe(MovementType.Run);
    expect(onAction).not.toHaveBeenCalled();
  });
});
