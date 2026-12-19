/**
 * WaypointLayer keyboard pop tests. The last waypoint's pop affordance is a
 * real keyboard control: Tab reaches it inside the focusable board svg, Enter
 * and Space each pop the final leg exactly once, and focus returns to the
 * board svg so the popped marker never strands it. Nonterminal waypoints stay
 * out of the tab order, and a passive layer (no pop handler) offers no control.
 *
 * @spec openspec/changes/add-playable-tabletop-battlefield/specs/tactical-movement-intent/spec.md
 */

import '@testing-library/jest-dom';
import { fireEvent, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { WaypointLayer } from '../WaypointLayer';
import { leg } from './waypointTestLeg';

// Two waypoints: (1,0) is nonterminal, (2,0) is the last.
const legs = [leg(1, 0, 4), leg(2, 0, 2, 0, 1, 0)];

/** Mount inside a focusable board svg, as HexMapDisplay does. */
function renderBoard(onPop?: () => void) {
  const utils = render(
    <svg data-testid="board" tabIndex={0} aria-label="Tactical map">
      <WaypointLayer legs={legs} zoom={1} onPopLastWaypoint={onPop} />
    </svg>,
  );
  return { ...utils, board: utils.getByTestId('board') };
}

describe('WaypointLayer keyboard pop', () => {
  it('reaches the real last waypoint with Tab and skips nonterminal ones', async () => {
    const user = userEvent.setup();
    const { board, getByTestId } = renderBoard(jest.fn());
    const first = getByTestId('waypoint-marker-1-0');
    const last = getByTestId('waypoint-marker-2-0');

    await user.tab();
    expect(board).toHaveFocus();
    await user.tab();
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute('data-waypoint-last', 'true');
    expect(last).toHaveAttribute('role', 'button');
    expect(last).toHaveAccessibleName('Remove last waypoint at 2, 0');

    expect(first).not.toHaveAttribute('tabindex');
    expect(first).not.toHaveAttribute('role');
    // The last marker is the only tab stop in the layer.
    await user.tab();
    expect(last).not.toHaveFocus();
    expect(first).not.toHaveFocus();
    expect(board).not.toHaveFocus();
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])(
    'pops once on %s and returns focus to the board svg',
    async (_name, key) => {
      const user = userEvent.setup();
      const onPop = jest.fn();
      const { board, getByTestId } = renderBoard(onPop);
      const last = getByTestId('waypoint-marker-2-0');

      await user.tab();
      await user.tab();
      expect(last).toHaveFocus();

      await user.keyboard(key);
      expect(onPop).toHaveBeenCalledTimes(1);
      expect(board).toHaveFocus();
    },
  );

  it('pops once per key across Enter then Space', async () => {
    const user = userEvent.setup();
    const onPop = jest.fn();
    const { board, getByTestId } = renderBoard(onPop);
    const last = getByTestId('waypoint-marker-2-0');

    await user.tab();
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onPop).toHaveBeenCalledTimes(1);
    expect(board).toHaveFocus();

    await user.tab();
    expect(last).toHaveFocus();
    await user.keyboard(' ');
    expect(onPop).toHaveBeenCalledTimes(2);
    expect(board).toHaveFocus();
  });

  it('ignores Enter and Space on a nonterminal waypoint', () => {
    const onPop = jest.fn();
    const { getByTestId } = renderBoard(onPop);
    const first = getByTestId('waypoint-marker-1-0');

    // Not focusable by Tab; even a programmatic focus attempt must not land.
    first.focus();
    expect(first).not.toHaveFocus();
    fireEvent.keyDown(first, { key: 'Enter' });
    fireEvent.keyDown(first, { key: ' ' });
    expect(onPop).not.toHaveBeenCalled();
  });

  it('offers no control on a passive layer without onPopLastWaypoint', async () => {
    const user = userEvent.setup();
    const { board, getByTestId } = renderBoard();
    const last = getByTestId('waypoint-marker-2-0');

    expect(last).toHaveAttribute('data-waypoint-last', 'true');
    expect(last).not.toHaveAttribute('data-waypoint-interactive');
    expect(last).toHaveAttribute('pointer-events', 'none');
    expect(last).not.toHaveAttribute('tabindex');
    expect(last).not.toHaveAttribute('role');
    expect(last).not.toHaveAttribute('aria-label');

    await user.tab();
    expect(board).toHaveFocus();
    await user.tab();
    expect(last).not.toHaveFocus();
    // A click on the passive marker has nothing to call and changes nothing.
    fireEvent.click(last);
    expect(last).not.toHaveFocus();
  });
});
