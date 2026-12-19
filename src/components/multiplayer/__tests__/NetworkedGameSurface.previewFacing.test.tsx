/**
 * An accepted preview draws one heading at the destination. The accessible
 * route total announces that facing alongside the cost. A refused
 * destination or no draft at all shows neither.
 * Rendered through the real hosted surface, overlay and traces.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { Facing, IGameSession } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';

import {
  FACING_LABELS,
  FACING_ORDER,
} from '@/components/gameplay/FacingPicker.model';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { angleToFacing, coordToKey, hexAngle } from '@/utils/gameplay/hexMath';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import {
  CAPABILITIES,
  freeNeighbour,
  hostedMovementSession,
  SEATS,
} from './hostedMovement.test-helpers';

function renderSurface(authoritative: IGameSession) {
  const mirror = buildMirrorSession(authoritative.events)!;
  const send = jest.fn((_intent: IGameIntent) => true);
  render(
    <NetworkedGameSurface
      mirrorSession={mirror}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      fitViewport
      movementCapabilities={CAPABILITIES}
    />,
  );
  return { mirror, send };
}

/** Every route heading glyph on the page, by the shared convention. */
function routeHeadings(): Element[] {
  return Array.from(document.querySelectorAll('[data-route-facing]'));
}

function pickFacing(facing: Facing): void {
  const picker = screen.getByRole('group', { name: 'Final facing' });
  const trigger = within(picker).getByTestId('facing-picker-trigger');
  const selection = within(picker).getByTestId('facing-picker-selection');
  fireEvent.click(trigger);
  const right = within(picker).getByRole('button', { name: 'Turn right' });
  for (
    let i = 0;
    i < FACING_ORDER.length && selection.textContent !== FACING_LABELS[facing];
    i++
  ) {
    fireEvent.click(right);
  }
  expect(trigger).toHaveAccessibleName(`Final facing ${FACING_LABELS[facing]}`);
  fireEvent.click(trigger);
}

const session = () => hostedMovementSession(true, 'preview-facing-fixture');

describe('hosted move preview heading', () => {
  it('shows one heading at the destination with the drafted facing, not the travel direction', () => {
    const { mirror, send } = renderSurface(session());
    const origin = mirror.currentState.units['player-1'].position;
    const to = freeNeighbour(mirror);
    const travel = angleToFacing(hexAngle(origin, to));
    // One hexside off the travel direction; Run covers one hex plus any
    // turns from the starting facing.
    const final =
      FACING_ORDER[(FACING_ORDER.indexOf(travel) + 1) % FACING_ORDER.length];
    expect(final).not.toBe(travel);

    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));
    pickFacing(final);
    fireEvent.click(screen.getByTestId('budget-option-run'));

    // The preview is accepted and still pending.
    const arrow = screen.getByTestId('movement-arrow');
    expect(arrow).toHaveAttribute('data-state', 'pending');
    expect(arrow).toHaveAttribute('data-to', coordToKey(to));
    expect(screen.getByTestId('movement-lock-in-btn')).toBeEnabled();

    const headings = routeHeadings();
    expect(headings).toHaveLength(1);
    const [heading] = headings;
    expect(heading.closest('[data-waypoint-last="true"]')).not.toBeNull();
    const total = screen.getByTestId('waypoint-route-total');
    expect(total).toHaveAttribute(
      'aria-label',
      expect.stringMatching(
        new RegExp(`^Run total \\d+ MP, facing ${getFacingName(final)}$`),
      ),
    );
    expect(total).toContainElement(heading as SVGElement);
    expect(total.querySelector('rect, text')).toBeNull();
    expect(heading).toHaveAttribute('data-route-facing', String(final));
    expect(heading).not.toHaveAttribute('data-route-facing', String(travel));
    // Drawn at the destination: inside the overlay element keyed to it.
    const destination =
      heading.closest(`[data-to="${coordToKey(to)}"]`) ??
      heading.closest(`[data-testid="waypoint-marker-${to.q}-${to.r}"]`);
    expect(destination).not.toBeNull();
    expect(
      screen.queryByTestId(`hex-movement-badge-${to.q}-${to.r}`),
    ).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('shows no heading before any destination is drafted', () => {
    renderSurface(session());
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
    expect(routeHeadings()).toHaveLength(0);
  });

  it('shows no heading for a refused destination', () => {
    const { mirror, send } = renderSurface(session());
    const enemy = mirror.currentState.units['opponent-1'].position;
    fireEvent.click(screen.getByTestId(`hex-${enemy.q}-${enemy.r}`));
    expect(screen.queryByTestId('waypoint-route-total')).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
    expect(routeHeadings()).toHaveLength(0);
  });
});
