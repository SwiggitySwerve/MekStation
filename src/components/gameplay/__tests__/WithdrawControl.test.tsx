/**
 * Render tests for the WithdrawControl component.
 */

import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';

import type { MapEdge } from '@/types/gameplay/GameSessionStatusEvents';

import { hexToPixel } from '@/constants/hexMap';
import { GameSide, type MapProjectionMode } from '@/types/gameplay';
import {
  boardHexes,
  stepsToEdge,
  type IBoardSize,
} from '@/utils/gameplay/boardShape';

import {
  BattleSurface,
  type IBattleSurface,
} from '../compactBattle/BattleSurface';
import { battleWindowClass } from '../compactBattle/BattleWindow';
import { isAnyDialogOpen } from '../help/tacticalShortcuts';
import {
  BoardDirectionsProvider,
  useMapDirections,
} from '../HexMapDisplay/BoardDirections';
import {
  edgeName,
  mapDirections,
  type IBoardDirections,
} from '../HexMapDisplay/projection';
import { TabletopProjectionContext } from '../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../HexMapDisplay/tabletopProjection';
import { deriveLabelNames } from '../tabletop/labelNames';
import { WithdrawControl, WithdrawDisclosure } from '../WithdrawControl';

const EDGES = ['north', 'east', 'south', 'west'] as const;

function MapCamera({
  step,
  flat,
}: {
  step: number;
  flat: boolean | MapProjectionMode;
}) {
  const mode = flat === true ? 'topDown' : flat || 'tabletop';
  useMapDirections(mode, step, false);
  return null;
}

describe('WithdrawControl', () => {
  it('renders the edge picker and Withdraw button when idle', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    expect(screen.getByTestId('withdraw-edge-picker')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-declare-button')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-edge-north')).toBeInTheDocument();
    expect(screen.getByTestId('withdraw-edge-south')).toBeInTheDocument();
  });

  it('declares withdrawal toward the selected edge', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    fireEvent.click(screen.getByTestId('withdraw-edge-east'));
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledWith('player-1', 'east');
  });

  it('requires an explicit edge, even for north, before a permanent order', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    const confirm = screen.getByTestId('withdraw-declare-button');
    expect(screen.getByText('Pick an exit edge')).toBeVisible();
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(confirm).toBeDisabled();
    expect(confirm).not.toHaveAttribute('data-danger-confirm');
    fireEvent.click(confirm);
    expect(onDeclare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'North' }));
    expect(confirm).toBeEnabled();
    expect(confirm).toHaveAttribute('data-danger-confirm');
    fireEvent.click(confirm);
    expect(onDeclare).toHaveBeenCalledWith('player-1', 'north');
  });

  it('ignores a repeated opening tap without blocking a deliberate edge choice', () => {
    const onDeclare = jest.fn();
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />);
    const tap = { detail: 1, clientX: 112, clientY: 162 };
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'), tap);
    const south = screen.getByRole('radio', { name: 'South' });
    fireEvent.click(south, { ...tap, clientY: 165 });
    expect(south).not.toBeChecked();
    expect(screen.getByTestId('withdraw-declare-button')).toBeDisabled();
    fireEvent.click(south, tap);
    expect(south).toBeChecked();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('accepts keyboard input under the opening tap and later taps in that spot', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={jest.fn()} />);
    const tap = { detail: 1, clientX: 112, clientY: 162 };
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'), tap);
    const north = screen.getByRole('radio', { name: 'North' });
    fireEvent.keyDown(north, { key: 'ArrowUp' });
    expect(north).toBeChecked();
    const south = screen.getByRole('radio', { name: 'South' });
    fireEvent.click(south, tap);
    expect(south).toBeChecked();
  });

  it('identifies the map unit and keeps the pad available to change the order', () => {
    const mapLabels = deriveLabelNames(
      ['u0', 'u1'].map((unitId) => ({
        unitId,
        name: 'Atlas AS7-D',
        designation: 'AS7-D',
        side: GameSide.Player,
      })),
    );
    const { rerender } = render(
      <BattleSurface.Provider
        value={{ panel: 'menu', mapLabels } as IBattleSurface}
      >
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={jest.fn()} />
      </BattleSurface.Provider>,
    );
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Declare withdrawal for Atlas 2',
    );
    expect(screen.queryByText('Atlas 2')).not.toBeInTheDocument();
    const east = screen.getByRole('radio', { name: 'East' });
    fireEvent.click(east, { detail: 1, clientX: 200, clientY: 120 });
    expect(east).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'South' }));
    expect(east).not.toBeChecked();
    expect(screen.getByText('Withdraw south?')).toBeVisible();
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Declare withdrawal for Atlas 2',
    );
    expect(screen.queryByText('Atlas 2')).not.toBeInTheDocument();
    rerender(
      <BattleSurface.Provider
        value={{ panel: 'menu', mapLabels } as IBattleSurface}
      >
        <WithdrawControl
          unitId="u1"
          isWithdrawing
          edge="south"
          onDeclareWithdrawal={jest.fn()}
        />
      </BattleSurface.Provider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Atlas 2 Withdrawing south',
    );
    expect(
      screen.getByTestId('withdraw-control').querySelector('svg'),
    ).toBeNull();
  });

  it('keeps the selected world edge as the open picker turns with the map', () => {
    const onDeclare = jest.fn();
    const picker = (step: 3 | 5) => (
      <TabletopProjectionContext.Provider
        value={createTabletopProjection([], new Map(), step)}
      >
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />
      </TabletopProjectionContext.Provider>
    );
    const { rerender } = render(picker(5));
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    const arms = () =>
      screen.getAllByRole('radio').map((r) => [r.dataset.arm, r.textContent]);
    const east = () => screen.getByRole('radio', { name: 'East' });
    expect(arms()).toEqual([
      ['up', 'E'],
      ['left', 'N'],
      ['right', 'S'],
      ['down', 'W'],
    ]);
    east().focus();
    fireEvent.click(east());
    rerender(picker(3));
    expect(arms()).toEqual([
      ['up', 'S'],
      ['left', 'E'],
      ['right', 'W'],
      ['down', 'N'],
    ]);
    expect(east()).toBeChecked();
    expect(east()).toHaveFocus();
    fireEvent.keyDown(east(), { key: 'ArrowDown' });
    expect(screen.getByRole('radio', { name: 'North' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    expect(screen.getByText('Withdraw east?')).toBeVisible();
    expect(onDeclare).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledTimes(1);
    expect(onDeclare).toHaveBeenCalledWith('u1', 'east');
  });

  it('reads the sibling camera, holds a half-quarter tie and returns upright on a flat map', () => {
    const onDeclare = jest.fn();
    const battle = (step: number, flat = false) => (
      <BoardDirectionsProvider>
        <MapCamera step={step} flat={flat} />
        <WithdrawControl
          unitId="u1"
          isWithdrawing={false}
          onDeclareWithdrawal={onDeclare}
        />
      </BoardDirectionsProvider>
    );
    const { rerender } = render(battle(0));
    const north = () => screen.getByRole('radio', { name: 'North' });
    north().focus();
    // A 60° camera step puts a 45° boundary at 0.75. Tiny floating-point
    // differences between frames at the boundary cannot move focus.
    for (const step of [0.75, 0.75 - Number.EPSILON, 0.75 + Number.EPSILON]) {
      rerender(battle(step));
      expect(north()).toHaveAttribute('data-arm', 'right');
      expect(north()).toHaveFocus();
    }
    rerender(battle(-1));
    expect(north()).toHaveAttribute('data-arm', 'left');
    // The flat view of a hexagon is never turned.
    rerender(battle(0, true));
    expect(north()).toHaveAttribute('data-arm', 'up');
    expect(north()).toHaveFocus();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('makes the four edges a single keyboard stop without submitting the order', () => {
    const onDeclare = jest.fn();
    render(
      <WithdrawControl
        unitId="u1"
        isWithdrawing={false}
        onDeclareWithdrawal={onDeclare}
      />,
    );
    const edge = (name: string) => screen.getByRole('radio', { name });
    expect(
      screen.getAllByRole('radio').filter((node) => node.tabIndex === 0),
    ).toEqual([edge('North')]);
    edge('North').focus();
    for (const [key, name] of [
      ['End', 'South'],
      ['ArrowRight', 'East'],
      ['ArrowDown', 'South'],
      ['ArrowLeft', 'West'],
      ['ArrowUp', 'North'],
      ['Home', 'North'],
      ['ArrowLeft', 'West'],
    ]) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(edge(name)).toHaveFocus();
      expect(edge(name)).toBeChecked();
      expect(edge(name)).toHaveAttribute('tabindex', '0');
    }
    fireEvent.keyDown(edge('West'), { key: 'ArrowRight', altKey: true });
    expect(edge('West')).toBeChecked();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('renders a read-only badge once the unit is withdrawing', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing
        edge="north"
        onDeclareWithdrawal={() => {}}
      />,
    );
    expect(screen.getByTestId('withdraw-status')).toHaveTextContent(
      'Withdrawing north',
    );
    expect(
      screen.queryByTestId('withdraw-declare-button'),
    ).not.toBeInTheDocument();
  });

  it('puts the permanent warning beside the question and describes the red check', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    const note = screen.getByTestId('withdraw-irreversible-note');
    expect(note).toHaveTextContent('Cannot be undone.');
    expect(note).toHaveAttribute(
      'title',
      'Withdrawal cannot be cancelled once declared.',
    );
    expect(note.closest('[data-battle-row]')).toContainElement(
      screen.getByText('Pick an exit edge'),
    );
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare).toHaveAccessibleDescription('Cannot be undone.');
    expect(screen.queryByText('Leaves at the edge.')).not.toBeInTheDocument();
    expect(
      note.compareDocumentPosition(declare) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('names the chosen edge beside the final red check and on its tooltip', () => {
    render(
      <WithdrawControl
        unitId="player-1"
        isWithdrawing={false}
        onDeclareWithdrawal={() => {}}
      />,
    );
    const declare = screen.getByTestId('withdraw-declare-button');
    fireEvent.click(screen.getByRole('radio', { name: 'North' }));
    expect(screen.getByText('Withdraw north?')).toBeVisible();
    expect(declare).toHaveAccessibleName('Withdraw unit toward north edge');
    fireEvent.click(screen.getByTestId('withdraw-edge-west'));
    expect(screen.getByText('Withdraw west?')).toBeVisible();
    expect(declare).toHaveAccessibleName('Withdraw unit toward west edge');
    expect(declare).toHaveAttribute('title', 'Withdraw unit toward west edge');
    expect(declare).toHaveAttribute('data-danger-confirm');
    expect(declare.querySelector('[data-icon-name="check"]')).toBeVisible();
    expect(declare).toHaveTextContent(/^$/);
  });

  it('shows the permanence warning once inside the disclosure', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    expect(screen.getByTestId('withdraw-disclosure')).toHaveClass(
      battleWindowClass,
    );
    expect(screen.getAllByTestId('withdraw-irreversible-note')).toHaveLength(1);
  });

  it('starts on Cancel, returns to the opener and clears the uncommitted direction', () => {
    const onDeclare = jest.fn();
    render(
      <BattleSurface.Provider value={{ panel: 'menu' } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />
      </BattleSurface.Provider>,
    );
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(isAnyDialogOpen()).toBe(false);
    fireEvent.click(toggle);
    expect(isAnyDialogOpen()).toBe(true);
    const cancel = screen.getByRole('button', { name: 'Cancel withdrawal' });
    expect(cancel).toHaveFocus();
    fireEvent.click(screen.getByRole('radio', { name: 'East' }));
    fireEvent.click(cancel);
    expect(toggle).toHaveFocus();
    expect(isAnyDialogOpen()).toBe(false);
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.queryByRole('radio', { checked: true })).toBeNull();
    expect(screen.getByTestId('withdraw-declare-button')).toBeDisabled();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('disarms the confirmation when the menu closes from the keyboard', () => {
    const panel = (name: IBattleSurface['panel']) => (
      <BattleSurface.Provider value={{ panel: name } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={jest.fn()} />
      </BattleSurface.Provider>
    );
    const { rerender } = render(panel('menu'));
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    fireEvent.click(toggle);
    rerender(panel(null));
    rerender(panel('menu'));
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(
      screen.queryByTestId('withdraw-declare-button'),
    ).not.toBeInTheDocument();
  });

  it('releases the board when focus leaves the chooser without stealing it back', () => {
    const onDeclare = jest.fn();
    render(
      <>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />
        <button type="button">Outside</button>
      </>,
    );
    fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
    const cancel = screen.getByTestId('withdraw-cancel');
    expect(cancel).toHaveFocus();
    const outside = screen.getByText('Outside');
    fireEvent.blur(cancel, { relatedTarget: outside });
    expect(isAnyDialogOpen()).toBe(false);
    expect(screen.getByTestId('withdraw-disclosure-toggle')).not.toHaveFocus();
    expect(onDeclare).not.toHaveBeenCalled();
  });

  it('gives the unit-scoped disclosure toggle a warning tone distinct from concede', () => {
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(toggle.className).toContain('text-tactical-warning');
    expect(toggle.className).not.toContain('text-tactical-danger');
    expect(toggle.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(toggle).toHaveAccessibleName('Withdraw unit (choose an edge)');
  });

  it('uses one menu section and the shared light selection rim for each compass direction', () => {
    render(
      <BattleSurface.Provider value={{ panel: 'menu' } as IBattleSurface}>
        <WithdrawDisclosure unitId="u1" onDeclareWithdrawal={() => {}} />
      </BattleSurface.Provider>,
    );
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    expect(toggle).toHaveAttribute('title', 'Withdraw unit (choose an edge)');
    expect(toggle).toHaveTextContent(/^$/);
    expect(toggle).not.toHaveAttribute('data-danger-confirm');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByTestId('withdraw-disclosure');
    expect(panel).toHaveAttribute('data-battle-section');
    expect(panel).not.toHaveClass(battleWindowClass);
    for (const [edge, arm] of Object.entries({
      North: 'up',
      South: 'down',
      West: 'left',
      East: 'right',
    })) {
      const choice = screen.getByRole('radio', { name: edge });
      expect(choice).toHaveAttribute('title', edge);
      expect(choice).toHaveTextContent(new RegExp('^' + edge[0] + '$'));
      expect(choice.querySelector('svg')).toBeNull();
      expect(choice).toHaveAttribute('data-arm', arm);
      expect(choice).toHaveAttribute('data-battle-action', 'quiet');
      expect(choice).not.toHaveClass(battleWindowClass);
      fireEvent.click(choice);
      expect(screen.getByRole('radio', { checked: true })).toBe(choice);
      expect(choice.className).not.toMatch(/bg-|tactical-primary/);
    }
    const declare = screen.getByTestId('withdraw-declare-button');
    expect(declare).toHaveAttribute('data-battle-action', 'danger');
    expect(declare).toHaveAttribute('data-danger-confirm');
    expect(toggle.className).not.toMatch(/bg-|tactical-primary/);
  });

  it('keeps a disclosure declaration to one call and closes the picker', () => {
    const onDeclare = jest.fn();
    render(<WithdrawDisclosure unitId="u1" onDeclareWithdrawal={onDeclare} />);
    const toggle = screen.getByTestId('withdraw-disclosure-toggle');
    fireEvent.click(toggle);
    fireEvent.keyDown(screen.getByTestId('withdraw-edge-south'), {
      key: 'Escape',
    });
    expect(screen.queryByTestId('withdraw-disclosure')).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(onDeclare).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('withdraw-edge-south'));
    fireEvent.click(screen.getByTestId('withdraw-declare-button'));
    expect(onDeclare).toHaveBeenCalledTimes(1);
    expect(onDeclare).toHaveBeenCalledWith('u1', 'south');
    expect(screen.queryByTestId('withdraw-disclosure')).not.toBeInTheDocument();
  });

  describe('on a rectangle', () => {
    const LONG = { radius: 19, halfWidth: 11 };
    const WIDE = { radius: 10, halfWidth: 20 };
    const WAYS = { up: 0, right: 90, down: 180, left: 270 };
    /** Which way the drawn board ends at an edge, clockwise from up. */
    const edgeAngle = (
      edge: MapEdge,
      size: IBoardSize,
      view: IBoardDirections,
    ) => {
      // The middles of the two rows, or the two sides, nearest to the edge.
      const side = boardHexes(size).filter(
        (hex) => stepsToEdge(size, hex, edge) === 0,
      );
      const at = side.map((hex) => hexToPixel(hex.q, hex.r));
      // Along the edge; the outward normal is square to it on the ground.
      const [a, b] = [at[0]!, at[at.length - 1]!];
      let normal = { x: -(b.y - a.y), y: b.x - a.x };
      if (normal.x * a.x + normal.y * a.y < 0)
        normal = { x: -normal.x, y: -normal.y };
      const p = view.project(normal);
      return ((Math.atan2(p.x, -p.y) * 180) / Math.PI + 360) % 360;
    };
    const gap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

    it.each(
      [LONG, WIDE].flatMap((size) =>
        (['tabletop', 'isometric2d', 'topDown'] as const).flatMap((mode) =>
          [0, 1, 2, 3, 4, 5]
            .flatMap((step) => [step, step + 0.5])
            .map((step) => [size, mode, step] as const),
        ),
      ),
    )('gives each arm the edge nearest to it: %j %s %d', (size, mode, step) => {
      render(
        <BoardDirectionsProvider size={size}>
          <MapCamera step={step} flat={mode} />
          <WithdrawControl
            unitId="u1"
            size={size}
            isWithdrawing={false}
            onDeclareWithdrawal={jest.fn()}
          />
        </BoardDirectionsProvider>,
      );
      // The oblique view is sheared sideways: its yaw alone decides there.
      const view = mapDirections(
        mode === 'isometric2d' ? 'topDown' : mode,
        step,
      );
      const arms = screen.getAllByRole('radio').map((radio) => ({
        arm: radio.dataset.arm as keyof typeof WAYS,
        edge: radio.dataset.testid!.replace('withdraw-edge-', '') as MapEdge,
        letter: radio.textContent,
      }));
      expect(new Set(arms.map(({ edge }) => edge)).size).toBe(4);
      for (const { arm, edge, letter } of arms) {
        const off = EDGES.map((e) => gap(edgeAngle(e, size, view), WAYS[arm]));
        expect(off[EDGES.indexOf(edge)]).toBe(Math.min(...off));
        expect(letter).toBe(edgeName(edge, size)[0]!.toUpperCase());
      }
    });

    it('holds an arm at an exact tie while Orbit turns', () => {
      // A side lies 30 degrees off, so it is 45 off at a quarter of a step.
      const pad = (step: number) => (
        <BoardDirectionsProvider>
          <MapCamera step={step} flat="tabletop" />
          <WithdrawControl
            unitId="u1"
            size={LONG}
            isWithdrawing={false}
            onDeclareWithdrawal={jest.fn()}
          />
        </BoardDirectionsProvider>
      );
      const { rerender } = render(pad(0.2));
      const north = () => screen.getByTestId('withdraw-edge-north');
      expect(north()).toHaveAttribute('data-arm', 'up');
      for (const step of [0.25, 0.25 - Number.EPSILON, 0.25 + Number.EPSILON]) {
        rerender(pad(step));
        expect(north()).toHaveAttribute('data-arm', 'right');
      }
    });
  });

  describe('on a long map, drawn one step turned', () => {
    const long = { radius: 19, halfWidth: 11 };
    const picker = (step: number, onDeclare = jest.fn()) => (
      <BoardDirectionsProvider>
        <MapCamera step={step} flat={false} />
        <WithdrawDisclosure
          unitId="u1"
          size={long}
          onDeclareWithdrawal={onDeclare}
        />
      </BoardDirectionsProvider>
    );
    const arms = () =>
      screen
        .getAllByRole('radio')
        .map((arm) => [
          arm.dataset.arm,
          arm.textContent,
          arm.getAttribute('aria-label'),
          arm.dataset.testid,
        ]);

    it('names each arm by where it lies and declares the recorded edge', () => {
      const onDeclare = jest.fn();
      render(picker(1, onDeclare));
      fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
      expect(arms()).toEqual([
        ['up', 'N', 'North', 'withdraw-edge-west'],
        ['left', 'W', 'West', 'withdraw-edge-south'],
        ['right', 'E', 'East', 'withdraw-edge-north'],
        ['down', 'S', 'South', 'withdraw-edge-east'],
      ]);
      fireEvent.click(screen.getByRole('radio', { name: 'West' }));
      expect(screen.getByText('Withdraw west?')).toBeVisible();
      const declare = screen.getByTestId('withdraw-declare-button');
      expect(declare).toHaveAccessibleName('Withdraw unit toward west edge');
      fireEvent.click(declare);
      expect(onDeclare).toHaveBeenCalledWith('u1', 'south');
    });

    it('moves the names with the camera and changes none', () => {
      const { rerender } = render(picker(1));
      fireEvent.click(screen.getByTestId('withdraw-disclosure-toggle'));
      rerender(picker(4));
      // Half a turn on, the recorded south lies right and is still west.
      expect(arms()).toContainEqual([
        'right',
        'W',
        'West',
        'withdraw-edge-south',
      ]);
    });

    it('names the same edge in the badge', () => {
      render(
        <WithdrawControl
          unitId="u1"
          isWithdrawing
          edge="south"
          size={long}
          onDeclareWithdrawal={jest.fn()}
        />,
      );
      expect(screen.getByTestId('withdraw-status')).toHaveTextContent(
        'Withdrawing west',
      );
    });
  });
});
