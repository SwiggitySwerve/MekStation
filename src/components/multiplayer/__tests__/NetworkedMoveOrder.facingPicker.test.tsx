/**
 * Hosted movement uses the same six-way graphical facing control as solo
 * (`FacingPicker`), not a facing select. Pointer or keyboard heading changes
 * only redraft the order: nothing is sent until the explicit commit (Lock In),
 * which declares the exact destination, mode and facing as before. Paused and
 * waiting seats cannot change the heading.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { IGameSession } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';

import {
  FACING_LABELS,
  FACING_ORDER,
} from '@/components/gameplay/FacingPicker.model';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide, MovementType, type Facing } from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { buildActionControlContext } from '../NetworkedGameSurface.actionContext';
import { NetworkedTurnOrders } from '../NetworkedTurnOrders';
import {
  hostedMovementSession,
  SEATS,
  CAPABILITY,
  CAPABILITIES,
  freeNeighbour,
} from './hostedMovement.test-helpers';

function renderSurface(
  authoritative: IGameSession,
  playerId: string = 'pid_host',
) {
  const mirror = buildMirrorSession(authoritative.events)!;
  const send = jest.fn((_intent: IGameIntent) => true);
  render(
    <NetworkedGameSurface
      mirrorSession={mirror}
      mirrorEvents={authoritative.events}
      seats={SEATS}
      playerId={playerId}
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      movementCapabilities={CAPABILITIES}
    />,
  );
  return { mirror, send };
}

/** Two facings that differ from the mover's current facing and each other. */
function otherFacings(current: Facing): readonly [Facing, Facing] {
  // One hex forward and one turn either way fit the Atlas's Walk budget.
  const start = FACING_ORDER.indexOf(current);
  return [
    FACING_ORDER[(start + 1) % FACING_ORDER.length],
    FACING_ORDER[(start + FACING_ORDER.length - 1) % FACING_ORDER.length],
  ];
}

function facingControl(): HTMLElement {
  return screen.getByRole('group', { name: 'Facing direction' });
}

function facingButton(facing: Facing): HTMLElement {
  return within(facingControl()).getByRole('button', {
    name: FACING_LABELS[facing],
  });
}

describe('hosted move order: graphical facing control', () => {
  it('offers the six-way FacingPicker instead of a facing select', () => {
    const { mirror } = renderSurface(
      hostedMovementSession(true, 'facing-picker-fixture'),
    );
    const to = freeNeighbour(mirror);
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));

    expect(screen.queryByRole('combobox', { name: 'Final facing' })).toBeNull();
    const buttons = within(facingControl()).getAllByRole('button');
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(
      expect.arrayContaining(FACING_ORDER.map((f) => FACING_LABELS[f])),
    );
    expect(buttons).toHaveLength(6);
    const current = mirror.currentState.units['player-1'].facing;
    expect(facingButton(current)).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps pointer and keyboard heading changes unsent until Lock In, then sends the exact order', async () => {
    const user = userEvent.setup();
    const { mirror, send } = renderSurface(
      hostedMovementSession(true, 'facing-picker-fixture'),
    );
    const to = freeNeighbour(mirror);
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));
    const pathBefore = screen
      .getByTestId('movement-arrow')
      .getAttribute('data-to');
    expect(pathBefore).toBe(coordToKey(to));

    const [pointerPick, keyboardPick] = otherFacings(
      mirror.currentState.units['player-1'].facing,
    );

    await user.click(facingButton(pointerPick));
    expect(send).not.toHaveBeenCalled();
    expect(facingButton(pointerPick)).toHaveAttribute('aria-pressed', 'true');

    facingButton(keyboardPick).focus();
    await user.keyboard('{Enter}');
    expect(send).not.toHaveBeenCalled();
    expect(facingButton(keyboardPick)).toHaveAttribute('aria-pressed', 'true');
    expect(facingButton(pointerPick)).toHaveAttribute('aria-pressed', 'false');

    // Changing the heading keeps the planned route; it is still pending.
    const arrow = screen.getByTestId('movement-arrow');
    expect(arrow).toHaveAttribute('data-state', 'pending');
    expect(arrow.getAttribute('data-to')).toBe(pathBefore);

    await user.click(screen.getByTestId('declare-movement-button'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to,
      facing: keyboardPick,
      movementType: MovementType.Walk,
    });
  });

  it('disables every heading while the match is paused and sends nothing', async () => {
    const user = userEvent.setup();
    const session = hostedMovementSession(true, 'facing-picker-fixture');
    const id = getActivePhaseUnitId(session)!;
    const onSendIntent = jest.fn();
    const onFacingChange = jest.fn();
    const context = buildActionControlContext({
      session,
      enabled: false,
      canAdvancePhase: false,
      paused: true,
      authorPeerId: 'peer-1',
      selectedUnitId: id,
      selectedHex: { q: 0, r: 1 },
      targetUnitId: null,
      onSendIntent,
      commandGate: undefined,
    });
    render(
      <NetworkedTurnOrders
        context={context}
        viewer={GameSide.Player}
        tokens={[]}
        moveDraft={{
          movementType: MovementType.Walk,
          facing: session.currentState.units[id].facing,
          onMovementTypeChange: jest.fn(),
          onFacingChange,
          capability: CAPABILITY,
        }}
      />,
    );
    const [pick] = otherFacings(session.currentState.units[id].facing);
    for (const button of within(facingControl()).getAllByRole('button'))
      expect(button).toBeDisabled();
    await user.click(facingButton(pick));
    facingButton(pick).focus();
    await user.keyboard('{Enter}');
    expect(onFacingChange).not.toHaveBeenCalled();
    expect(onSendIntent).not.toHaveBeenCalled();
  });

  it('offers no enabled heading to the seat waiting for the other mover', () => {
    const { send } = renderSurface(
      hostedMovementSession(true, 'facing-picker-fixture'),
      'pid_guest',
    );
    const group = screen.queryByRole('group', { name: 'Facing direction' });
    if (group)
      for (const button of within(group).getAllByRole('button'))
        expect(button).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
  });
});
