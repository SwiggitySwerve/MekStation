/**
 * A wide live battle hosts the same edge controls, menus and overlays as a
 * small screen. Only the root name, the full unit name and an always
 * reachable Pass differ.
 */
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, type PostureActionType } from '@/types/gameplay';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';

import { postureShortcutFor } from '../help/tacticalShortcuts';
import { installTestPointerEvent } from '../HexMapDisplay/__tests__/pointerEvent.test-helpers';
import { measureLabelInsets } from '../HexMapDisplay/useMapInteraction.fitInsets';
import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';
import { size } from './viewport.test-helpers';
installTestPointerEvent();

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const ATLAS = 'Atlas AS7-D';
const WINGMATE = 'Blackjack BJ-1';
const original = { width: window.innerWidth, height: window.innerHeight };

function play({ wingmate = false } = {}) {
  const base = createDemoSession();
  const lead = base.units[0];
  const second = { ...lead, id: 'unit-player-2', name: WINGMATE };
  const session = {
    ...base,
    units: wingmate ? [...base.units, second] : base.units,
    currentState: {
      ...base.currentState,
      phase: GamePhase.Movement,
      sequencedTurns: true as const,
      units: wingmate
        ? {
            ...base.currentState.units,
            [second.id]: {
              ...base.currentState.units[lead.id],
              id: second.id,
              position: { q: -2, r: 1 },
            },
          }
        : base.currentState.units,
    },
  };
  // The same live session supplies the phase queue and the layout.
  useGameplayStore.setState({ session });
  const onAction = jest.fn();
  const onUnitSelect = jest.fn();
  render(
    <GameplayLayout
      session={session}
      selectedUnitId="unit-player-1"
      onUnitSelect={onUnitSelect}
      onAction={onAction}
      isPlayerTurn
      interactiveSession={createInteractiveSessionStub(session)}
      intentComposer={{
        composerActive: true,
        composedLegs: [],
        lastWaypointHex: null,
        onPopLastWaypoint: jest.fn(),
        onFacingSelect: jest.fn(),
      }}
    />,
  );
  return { onAction, onUnitSelect };
}

const root = () => screen.getByTestId('desktop-battle');
const panel = () => screen.getByTestId('compact-panel');
const openPanel = () => panel().getAttribute('data-battle-panel');

/** Every rendered Lock In, visible or not: there must only ever be one. */
function onlyLockIn(): HTMLElement {
  const all = screen.getAllByTestId('movement-lock-in-btn');
  expect(all).toHaveLength(1);
  return all[0];
}

function expectFocusInPanel(): void {
  expect(document.activeElement).not.toBe(document.body);
  expect(panel()).toContainElement(document.activeElement as HTMLElement);
}

describe('Wide battle uses the shared edge controls', () => {
  beforeEach(() => size(1440, 900));
  afterEach(() => {
    act(() => useGameplayStore.setState({ session: null }));
    size(original.width, original.height);
  });

  it('keeps one map and one order behind the shared status, menu and Map controls', async () => {
    const { onAction } = play();
    expect(root()).toBeVisible();
    expect(screen.queryByTestId('compact-battle')).toBeNull();
    // Only the root keeps a wide name. Every control uses the shared ids.
    expect(
      Array.from(document.querySelectorAll('[data-testid^="desktop-"]')).map(
        (node) => node.getAttribute('data-testid'),
      ),
    ).toEqual(['desktop-battle']);
    const map = screen.getByTestId('map-panel');
    const controls = screen.getByTestId('compact-controls');
    expect(map).toContainElement(controls);
    for (const id of [
      'compact-status',
      'compact-menu',
      'compact-map',
      'compact-terrain',
      'compact-targeting',
      'compact-unit',
      'compact-focus',
      'compact-hold',
    ]) {
      expect(within(controls).getByTestId(id)).toBeVisible();
    }

    // The centred phase pill opens the turn order over the same map.
    const status = screen.getByTestId('compact-status');
    expect(status).toHaveTextContent('Movement');
    expect(status).toHaveAccessibleName(/Movement.*Turn Order/);
    expect(status).toHaveAttribute('aria-expanded', 'false');
    const roster = screen.getByTestId('tactical-turn-rail');
    expect(roster).not.toBeVisible();
    // The goal is in the button's title, and off the bar itself.
    expect(screen.queryByTestId('battle-goal')).toBeNull();
    const [, goal] = /\nGoal: (.+)/.exec(status.title)!;
    expect(status).not.toHaveTextContent(goal);
    fireEvent.click(status);
    expect(status).toHaveAttribute('aria-expanded', 'true');
    expect(openPanel()).toBe('roster');
    expect(screen.queryByTestId('battle-goal-full')).toBeNull();
    fireEvent.click(screen.getByTestId('compact-menu'));
    const objective = screen.getByRole('button', { name: 'Objective' });
    expect(
      objective.querySelector('[data-icon-name="objective"]'),
    ).toBeTruthy();
    fireEvent.click(objective);
    expect(within(panel()).getByTestId('battle-goal-full')).toHaveTextContent(
      goal,
    );
    expect(screen.queryByTestId('battle-goal')).toBeNull();
    const state = useGameplayStore.getState().session!;
    const { detail } = battleGoal(
      state.currentState,
      state.config.turnLimit,
      GameSide.Player,
    );
    const full = screen.getByTestId('battle-goal-full');
    expect([
      full.textContent,
      full.title,
      ...Array.from(full.querySelectorAll<HTMLElement>('[title]')).map(
        (node) => node.title,
      ),
    ]).toContainEqual(expect.stringContaining(detail));
    fireEvent.click(status);
    expect(screen.getAllByTestId('tactical-turn-rail')).toHaveLength(1);
    expect(panel()).toContainElement(roster);
    expect(roster).toBeVisible();
    expectFocusInPanel();
    for (const side of ['allied', 'opposing']) {
      const toggle = within(roster)
        .getByTestId('rail-force-' + side)
        .querySelector('button')!;
      if (toggle.getAttribute('aria-expanded') !== 'true')
        fireEvent.click(toggle);
      expect(within(roster).getAllByRole('list')).toHaveLength(1);
      expect(
        within(roster).getByTestId('rail-force-' + side + '-list'),
      ).toBeVisible();
    }
    expectFocusInPanel();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(openPanel()).toBe('orders');
    expect(screen.getByTestId('tactical-turn-rail')).toBe(roster);
    expect(roster).not.toBeVisible();
    await waitFor(() => expect(status).toHaveFocus());
    expect(screen.getByTestId('map-panel')).toBe(map);

    // Nothing opens the movement tools: they stand there for the whole move.
    expect(screen.queryByTestId('compact-orders')).toBeNull();
    expect(screen.getByTestId('compact-hold')).toHaveAttribute(
      'data-map-fit-inset',
    );
    // Hold keeps its place in the row; Pass never stands there.
    expect(screen.queryByTestId('compact-pass')).toBeNull();
    const step = screen.getByTestId('movement-step');
    expect(step).toHaveAttribute('data-move-step', 'plot-or-stay');
    expect(step).toHaveTextContent(/Plot or stay/);
    expect(step.querySelector('[aria-live="polite"]')).not.toBeNull();
    const lock = onlyLockIn();
    expect(screen.getByTestId('compact-hold')).toContainElement(lock);
    expect(lock).toBeVisible();
    expect(lock).toHaveAccessibleName(/^Hold Position/);
    expect(
      lock.querySelector('[data-icon-name="hold-position"]'),
    ).toBeVisible();
    // A bare icon on the board: hovering it says what it does.
    expect(lock).toHaveAttribute(
      'title',
      expect.stringMatching(/^Hold Position · \S/),
    );
    expect(screen.queryByTestId('minimap')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Concede/i })).toBeNull();
    // The map, the speeds and the chips show the price, not a list.
    expect(screen.queryByTestId('movement-cost-ledger')).toBeNull();
    const posture = screen.getByTestId('movement-posture-palette');
    expect(panel()).toContainElement(posture);
    const rail = panel();
    rail.getBoundingClientRect = () => new DOMRect(800, 500, 240, 96);
    const control = rail.firstElementChild!;
    control.getBoundingClientRect = () => new DOMRect(800, 500, 44, 44);
    const insets = measureLabelInsets(map, { left: 0, top: 0 }, []);
    expect(insets.some((frame) => frame.window && frame.width > 0)).toBe(false);
    expect(insets).toContainEqual({ x: 800, y: 500, width: 44, height: 44 });
    expect(posture).toBeVisible();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(openPanel()).toBe('orders');
    expect(posture).toBeVisible();

    // The battle menu holds the exceptional actions; Map holds the minimap.
    const menu = screen.getByTestId('compact-menu');
    fireEvent.click(menu);
    expect(openPanel()).toBe('menu');
    expect(posture).toBeVisible();
    expect(screen.getByRole('button', { name: /Concede/i })).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-map'));
    expect(openPanel()).toBe('map');
    expect(posture).toBeVisible();
    expect(screen.queryByRole('button', { name: /Concede/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show minimap' }));
    expect(screen.getByTestId('minimap')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hide minimap' }));
    expect(screen.queryByTestId('minimap')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    // The same controls stay mounted while panels open and close.
    expect(openPanel()).toBe('orders');
    expect(screen.getByTestId('movement-posture-palette')).toBe(posture);
    expect(posture).toBeVisible();
    expect(screen.getByTestId('map-panel')).toBe(map);
    expect(screen.getByTestId('compact-hold')).toContainElement(onlyLockIn());
    expect(onAction).not.toHaveBeenCalled();
  });

  it('reaches history and site navigation from the battle menu without adding a row over the battlefield', () => {
    play();
    expect(screen.queryByRole('slider', { name: /intensity/i })).toBeNull();
    const board = screen.getByTestId('hex-map-container');
    const commit = onlyLockIn();
    const menu = screen.getByTestId('compact-menu');
    const log = screen.getByTestId('event-log-toggle');
    expect(menu).toHaveAccessibleName('Battle menu');
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    // History and navigation stay folded into the menu until it opens.
    expect(log).not.toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Show site navigation' }),
    ).toBeNull();
    fireEvent.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    expect(openPanel()).toBe('menu');
    expectFocusInPanel();
    // The history owner stays in the menu as the surface switches sizes.
    expect(panel()).toContainElement(log);
    expect(within(panel()).getByRole('button', { name: 'Event log' })).toBe(
      log,
    );
    expect(screen.getAllByTestId('event-log-toggle')).toHaveLength(1);
    expect(log).toBeVisible();
    expect(log).toHaveTextContent(/^$/);
    expect(log).toHaveAttribute(
      'title',
      expect.stringMatching(/search.*battle.*\d+ event/i),
    );
    expect(within(panel()).getByRole('button', { name: 'Help' })).toBeVisible();
    const frame = screen.getByRole('button', { name: 'Show site navigation' });
    expect(frame).toBe(screen.getByTestId('battle-layout-toggle'));
    expect(panel()).toContainElement(frame);
    frame.focus();
    fireEvent.click(frame);
    expect(
      screen.getByRole('button', { name: 'Hide site navigation' }),
    ).toHaveFocus();
    expect(frame).toHaveAttribute('aria-pressed', 'true');
    expect(root()).toBeVisible();
    expect(screen.getByTestId('compact-status')).toBeVisible();
    expect(screen.getByTestId('compact-hold')).toBeVisible();
    fireEvent.click(frame);
    expect(frame).toHaveFocus();
    expect(frame).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('compact-status')).toBeVisible();
    expect(screen.getByTestId('hex-map-container')).toBe(board);
    expect(onlyLockIn()).toBe(commit);
  });

  it('keeps zoom and camera turns on the board and moves the same layer state between Map, Terrain and Targeting', async () => {
    play();
    expect(
      screen.getByRole('group', { name: 'Battle tools' }),
    ).toContainElement(screen.getByTestId('compact-menu'));
    const tools = within(screen.getByRole('group', { name: 'Map tools' }));
    expect(
      tools
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Map', 'Terrain', 'Targeting']);
    const view = screen.getByTestId('compact-map');
    const terrain = screen.getByTestId('compact-terrain');
    const targeting = screen.getByTestId('compact-targeting');
    expect(tools.getByRole('button', { name: 'Map' })).toBe(view);
    expect(tools.getByRole('button', { name: 'Terrain' })).toBe(terrain);
    expect(tools.getByRole('button', { name: 'Targeting' })).toBe(targeting);

    // Zoom sits in the left lens and the camera turns in their own group.
    const lens = screen.getByTestId('compact-lens');
    expect(lens).toHaveAccessibleName('Camera');
    const turns = screen.getByTestId('isometric-rotation-controls');
    for (const id of ['zoom-in-btn', 'zoom-out-btn']) {
      expect(lens).toContainElement(screen.getByTestId(id));
      expect(turns).not.toContainElement(screen.getByTestId(id));
    }
    for (const direction of ['left', 'right']) {
      const button = screen.getByTestId(`projection-rotate-${direction}`);
      expect(turns).toContainElement(button);
      expect(
        button.querySelector(`[data-icon-name="turn-map-${direction}"]`),
      ).toBeVisible();
      expect(lens).not.toContainElement(button);
    }
    for (const id of [
      'zoom-in-btn',
      'zoom-out-btn',
      'projection-rotate-left',
      'projection-rotate-right',
    ]) {
      const control = screen.getByTestId(id);
      expect(control).toBeVisible();
      expect(panel()).not.toContainElement(control);
      expect(screen.getByTestId('map-panel')).toContainElement(control);
    }
    expect(screen.queryByRole('button', { name: 'Cover' })).toBeNull();

    fireEvent.click(terrain);
    expect(terrain).toHaveAttribute('aria-expanded', 'true');
    expect(openPanel()).toBe('map');
    expect(panel()).toHaveAttribute('data-map-section', 'Terrain');
    const actions = within(panel());
    const cover = () => actions.getByRole('button', { name: 'Cover' });
    expect(actions.getByRole('button', { name: 'Movement' })).toBeVisible();
    expect(actions.getByRole('button', { name: 'Elevation' })).toBeVisible();
    expect(actions.queryByRole('button', { name: 'Line of sight' })).toBeNull();
    expect(actions.queryByRole('button', { name: 'Zoom in' })).toBeNull();
    const covered = cover().getAttribute('aria-pressed') !== 'true';
    fireEvent.click(cover());
    expect(cover()).toHaveAttribute('aria-pressed', String(covered));

    fireEvent.click(targeting);
    expect(terrain).toHaveAttribute('aria-expanded', 'false');
    expect(targeting).toHaveAttribute('aria-expanded', 'true');
    expect(panel()).toHaveAttribute('data-map-section', 'Targeting');
    expect(actions.queryByRole('button', { name: 'Cover' })).toBeNull();
    const sight = () => actions.getByRole('button', { name: 'Line of sight' });
    const arcs = () => actions.getByRole('button', { name: 'Firing arcs' });
    const sighted = sight().getAttribute('aria-pressed') !== 'true';
    const arced = arcs().getAttribute('aria-pressed');
    fireEvent.click(sight());
    expect(sight()).toHaveAttribute('aria-pressed', String(sighted));
    expect(arcs()).toHaveAttribute('aria-pressed', arced);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(openPanel()).toBe('orders');
    await waitFor(() => expect(targeting).toHaveFocus());

    fireEvent.click(view);
    expect(view).toHaveAttribute('aria-expanded', 'true');
    expect(panel()).toHaveAttribute('data-map-section', 'View');
    expect(actions.getByRole('button', { name: 'Show minimap' })).toBeVisible();
    expect(actions.queryByRole('button', { name: 'Cover' })).toBeNull();
    expect(actions.queryByRole('button', { name: 'Line of sight' })).toBeNull();
    fireEvent.click(terrain);
    expect(cover()).toHaveAttribute('aria-pressed', String(covered));
    fireEvent.click(targeting);
    expect(sight()).toHaveAttribute('aria-pressed', String(sighted));
    expect(arcs()).toHaveAttribute('aria-pressed', arced);
    fireEvent.click(targeting);
    expect(openPanel()).toBe('orders');
    expect(screen.getAllByTestId('zoom-controls')).toHaveLength(1);
    expect(screen.getAllByTestId('compact-lens')).toHaveLength(1);
    onlyLockIn();
  });

  it('lets the player combine individual layers and read history without changing a draft', async () => {
    const { onAction } = play();
    const terrain = screen.getByTestId('compact-terrain');
    fireEvent.click(terrain);
    const layers = within(panel());
    const movement = layers.getByRole('button', { name: 'Movement' });
    const elevation = layers.getByRole('button', { name: 'Elevation' });
    const cover = layers.getByRole('button', { name: 'Cover' });
    const toggle = (button: HTMLElement, on: boolean) => {
      if (button.getAttribute('aria-pressed') !== String(on))
        fireEvent.click(button);
      expect(button).toHaveAttribute('aria-pressed', String(on));
    };
    toggle(movement, true);
    toggle(cover, true);
    toggle(elevation, true);
    toggle(cover, false);
    expect(elevation).toHaveAttribute('aria-pressed', 'true');
    expect(movement).toHaveAttribute('aria-pressed', 'true');
    const menu = screen.getByTestId('compact-menu');
    const log = screen.getByTestId('event-log-toggle');
    fireEvent.click(menu);
    expect(terrain).toHaveAttribute('aria-expanded', 'false');
    expectFocusInPanel();
    fireEvent.click(log);
    // History takes over from the menu that opened it.
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(openPanel()).toBe('orders');
    expect(log).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
    fireEvent.click(screen.getByTestId('event-log-close'));
    expect(screen.queryByTestId('event-log-drawer')).toBeNull();
    // Its own button folds away again, so focus lands on the visible menu.
    await waitFor(() => expect(menu).toHaveFocus());
    expect(log).not.toBeVisible();
    expect(openPanel()).toBe('orders');
    expect(screen.getByTestId('overlay-toggle-elevation')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('overlay-toggle-movement')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('overlay-toggle-cover')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(onAction).not.toHaveBeenCalled();
  });

  it('keeps board and posture hotkeys inert on a focused history control, then hands Escape focus back', async () => {
    const { onAction } = play();
    const step = screen.getByTestId('movement-step');
    const sizer = screen.getByTestId('map-viewport-sizer');
    const snapshot = () => ({
      camera: sizer.getAttribute('viewBox'),
      layer: screen.getByTestId('map-camera-layer').getAttribute('style'),
      orders: step.textContent,
      draft: useGameplayStore.getState().movementIntent.items.length,
      minimap: screen.queryByTestId('minimap') !== null,
      panel: openPanel(),
    });
    const before = snapshot();
    const menu = screen.getByTestId('compact-menu');
    fireEvent.click(menu);
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    const search = screen.getByTestId('event-log-search');
    fireEvent.change(search, { target: { value: 'Atlas' } });
    const drawer = screen.getByTestId('event-log-drawer');
    const control = within(drawer).getByTestId('event-log-close');
    act(() => control.focus());
    expect(control).toHaveFocus();
    expect(snapshot()).toEqual(before);
    for (const key of ['d', 'w', '+', 'm', 'p', 'v', 'h', ' ', 'Backspace']) {
      fireEvent.keyDown(control, { key });
    }
    expect(snapshot()).toEqual(before);
    expect(screen.getByTestId('event-log-search')).toHaveValue('Atlas');
    fireEvent.keyDown(control, { key: 'Escape' });
    // The first Escape clears the search and refocuses it; the next one closes.
    expect(screen.getByTestId('event-log-search')).toHaveValue('');
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
    fireEvent.keyDown(screen.getByTestId('event-log-search'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('event-log-drawer')).toBeNull();
    await waitFor(() => expect(menu).toHaveFocus());
    expect(snapshot()).toEqual(before);
    // Positive control: with the drawer closed the same keys reach the board.
    fireEvent.keyDown(menu, { key: 'd' });
    expect(snapshot().camera).not.toBe(before.camera);
    const legal = screen
      .getAllByTestId(/^posture-action-/)
      .find((chip) => !chip.hasAttribute('data-posture-disabled'));
    const action = legal
      ?.getAttribute('data-testid')
      ?.replace('posture-action-', '') as PostureActionType;
    fireEvent.keyDown(menu, {
      key: postureShortcutFor(action).key.toLowerCase(),
    });
    expect(useGameplayStore.getState().movementIntent.items).toHaveLength(1);
    expect(snapshot().orders).not.toBe(before.orders);
    expect(onAction).not.toHaveBeenCalled();
  });

  it('inspects the acting ally and focuses the camera from the name pill roster without changing orders', () => {
    const { onAction, onUnitSelect } = play();
    const board = screen.getByTestId('hex-grid');
    const sheet = screen.getByTestId('compact-unit');
    expect(sheet).toHaveAccessibleName('Inspect ' + ATLAS);
    fireEvent.click(sheet);
    expect(sheet).toHaveAttribute('aria-expanded', 'true');
    expect(openPanel()).toBe('unit');
    expect(panel()).toHaveTextContent('Atlas');
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(openPanel()).toBe('orders');

    // The name pill is the one team control: no separate Team button.
    const pill = screen.getByTestId('compact-focus');
    expect(pill).toHaveTextContent(ATLAS);
    expect(pill).toHaveAccessibleName(ATLAS + ', team roster');
    expect(pill.parentElement).toHaveAttribute('data-unit-chip', 'wide');
    expect(pill).toHaveAttribute('aria-expanded', 'false');
    expect(pill).toHaveAttribute('data-camera-focused', 'false');
    expect(screen.queryByRole('button', { name: /^Team\b/i })).toBeNull();
    // A lone ally has nobody to cycle to.
    expect(screen.queryByRole('button', { name: 'Next ally' })).toBeNull();
    fireEvent.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'true');
    expect(openPanel()).toBe('team');
    expectFocusInPanel();
    const ally = () =>
      within(panel()).getByRole('button', {
        name: new RegExp('(Focus on|Show battlefield from) ' + ATLAS),
      });
    expect(ally()).toHaveAttribute('aria-pressed', 'false');
    expect(ally()).toHaveAttribute('aria-current', 'true');
    fireEvent.click(ally());
    // Choosing a camera target closes the roster and frames that ally.
    expect(openPanel()).toBe('orders');
    expect(root()).toHaveAttribute('data-focus-unit', 'unit-player-1');
    expect(pill).toHaveAttribute('data-camera-focused', 'true');
    fireEvent.click(pill);
    expect(ally()).toHaveAttribute('aria-pressed', 'true');
    expect(ally()).toHaveAccessibleName(
      new RegExp('^Show battlefield from ' + ATLAS),
    );
    fireEvent.click(ally());
    expect(root()).not.toHaveAttribute('data-focus-unit');
    expect(pill).toHaveAttribute('data-camera-focused', 'false');
    expect(screen.getByTestId('hex-grid')).toBe(board);
    expect(onUnitSelect).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
  });

  it('closes the team list from a click layer that stays in the page', () => {
    play();
    // Adding it on opening would restyle every hex of the map.
    const layer = screen.getByTestId('team-dismiss');
    expect(layer).not.toBeVisible();
    fireEvent.click(screen.getByTestId('compact-focus'));
    expect(openPanel()).toBe('team');
    expect(screen.getByTestId('team-dismiss')).toBe(layer);
    expect(layer).toBeVisible();
    fireEvent.click(layer);
    expect(openPanel()).toBe('orders');
    expect(layer).toBeInTheDocument();
    expect(layer).not.toBeVisible();
  });

  it('cycles the camera by swiping the unit name and never changes the acting unit', () => {
    const { onAction, onUnitSelect } = play({ wingmate: true });
    const pill = screen.getByTestId('compact-focus');
    const chip = within(pill.parentElement as HTMLElement);
    expect(
      chip.queryByRole('button', { name: /^(Next|Previous) ally$/ }),
    ).toBeNull();
    const swipe = (by: number) => {
      const pointer = {
        isPrimary: true,
        pointerType: 'touch',
        button: 0,
        clientY: 20,
      };
      fireEvent.pointerDown(pill, { ...pointer, clientX: 50 });
      fireEvent.pointerUp(pill, { ...pointer, clientX: 50 + by });
      fireEvent.click(pill, { detail: 1 });
      expect(pill).toHaveAttribute('aria-expanded', 'false');
    };
    const names = [ATLAS, WINGMATE];
    const shown = () => names.find((name) => pill.textContent === name);
    const acting = shown();
    expect(acting).toBeDefined();
    const other = names.find((name) => name !== acting);
    const orders = screen.getByTestId('movement-step');
    const step = orders.getAttribute('data-move-step');
    expect(root()).not.toHaveAttribute('data-focus-unit');

    swipe(-32);
    expect(shown()).toBe(other);
    expect(pill).toHaveAttribute('data-camera-focused', 'true');
    const focused = root().getAttribute('data-focus-unit');
    expect(['unit-player-1', 'unit-player-2']).toContain(focused);
    swipe(32);
    expect(shown()).toBe(acting);
    expect(root().getAttribute('data-focus-unit')).not.toBe(focused);
    swipe(32);
    expect(shown()).toBe(other);
    expect(root()).toHaveAttribute('data-focus-unit', focused);

    // Cycling is a camera action: the order and its commit stay put.
    expect(screen.getByTestId('movement-step')).toBe(orders);
    expect(orders).toHaveAttribute('data-move-step', step);
    expect(screen.getByTestId('compact-hold')).toBeVisible();
    onlyLockIn();
    expect(onUnitSelect).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
  });
});

describe('A save from before the sequenced turns', () => {
  afterEach(() => act(() => useGameplayStore.setState({ session: null })));
  function openSave(phase: GamePhase) {
    const base = createDemoSession();
    const { sequencedTurns: _omitted, ...oldState } = base.currentState;
    const session = {
      ...base,
      currentState: { ...oldState, phase, firstMover: GameSide.Player },
    };
    useGameplayStore.setState({ session });
    render(
      <GameplayLayout
        session={session}
        selectedUnitId="unit-player-1"
        onUnitSelect={jest.fn()}
        onAction={jest.fn()}
        isPlayerTurn
        interactiveSession={createInteractiveSessionStub(session)}
      />,
    );
  }

  it.each([
    [GamePhase.Heat, 'Continue', 'flame'],
    [GamePhase.Initiative, 'Roll Initiative & Begin', 'roll'],
  ] as const)(
    'keeps the original phase action accessible behind an icon in %s',
    (phase, name, icon) => {
      openSave(phase);
      const button = screen.getByTestId('sp-advance-phase-button');
      expect(button).toBeVisible();
      expect(button).toHaveAccessibleName(name);
      expect(button.querySelector(`[data-icon-name="${icon}"]`)).toBeVisible();
      expect(button.querySelector('.sr-only')).toHaveTextContent(name);
    },
  );

  it('opens in the same screen, with its turn order behind the status', () => {
    openSave(GamePhase.Movement);
    expect(root()).toBeVisible();
    for (const id of [
      'compact-status',
      'compact-menu',
      'compact-map',
      'compact-orders',
      'compact-focus',
      'compact-pass',
    ])
      expect(screen.getByTestId(id)).toBeVisible();
    const rail = screen.getByTestId('tactical-turn-rail');
    expect(rail).not.toBeVisible();
    fireEvent.click(screen.getByTestId('compact-status'));
    expect(openPanel()).toBe('roster');
    expect(panel()).toContainElement(rail);
    expect(rail).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-menu'));
    expect(screen.getByTestId('battle-layout-toggle')).toBeVisible();
  });
});
