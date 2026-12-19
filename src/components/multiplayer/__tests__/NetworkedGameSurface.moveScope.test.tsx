/**
 * Sequenced hosted play: a planned move belongs to one activation.
 *
 * The destination, movement mode and final facing the player chose for
 * their active mover are scoped like the weapon target - match, turn,
 * phase and actor. Once the server's broadcast moves the activation on,
 * the plan is forgotten, so returning to that turn and actor (a branch
 * rewind, or any re-entry) starts a fresh plan instead of reviving the
 * abandoned route. Ordinary rerenders of the same activation keep it.
 * Facing is picked on the six-way dial, which appears once a destination
 * hex is chosen; re-picking a hex after the plan is forgotten starts from
 * the mover's current facing, and Lock In declares exactly the redrafted
 * destination, mode and facing.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 */
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';

import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';

import {
  FACING_LABELS,
  FACING_ORDER,
} from '@/components/gameplay/FacingPicker.model';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GamePhase,
  LockState,
  MovementType,
  type Facing,
} from '@/types/gameplay';
import { coordToKey, hexDistance } from '@/utils/gameplay/hexMath';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { useActivationScoped } from '../NetworkedGameSurface.targetScope';
import {
  hostedMovementSession,
  SEATS,
  CAPABILITIES,
  freeNeighbour,
} from './hostedMovement.test-helpers';

/** The Atlas is the viewer's (host's) active mover in this mirror. */
function atlasMoving(): {
  mirror: IGameSession;
  events: IGameSession['events'];
} {
  const source = hostedMovementSession(true, 'move-scope-fixture');
  return { mirror: buildMirrorSession(source.events)!, events: source.events };
}

/** Same match and turn, but the server has the Marauder moving instead. */
function marauderMoving(mirror: IGameSession): IGameSession {
  const units = Object.fromEntries(
    Object.entries(mirror.currentState.units).map(([id, unit]) => [
      id,
      {
        ...unit,
        lockState: id === 'opponent-1' ? LockState.Pending : LockState.Locked,
      },
    ]),
  );
  return { ...mirror, currentState: { ...mirror.currentState, units } };
}

function inPhase(mirror: IGameSession, phase: GamePhase): IGameSession {
  return { ...mirror, currentState: { ...mirror.currentState, phase } };
}

const sendMock = () => jest.fn((_intent: IGameIntent) => true);
type SendMock = ReturnType<typeof sendMock>;

function surface(
  mirror: IGameSession,
  events: IGameSession['events'],
  send: SendMock = sendMock(),
) {
  return (
    <NetworkedGameSurface
      mirrorSession={mirror}
      mirrorEvents={events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={send}
      movementCapabilities={CAPABILITIES}
    />
  );
}

const modeSelect = () =>
  screen.getByRole('combobox', { name: 'Movement mode' });
const facingDial = () =>
  screen.getByRole('group', { name: 'Facing direction' });
const facingButton = (facing: Facing) =>
  within(facingDial()).getByRole('button', { name: FACING_LABELS[facing] });

/** The dial offers six headings with exactly `facing` pressed. */
function expectPressedFacing(facing: Facing) {
  expect(screen.queryByRole('combobox', { name: 'Final facing' })).toBeNull();
  expect(within(facingDial()).getAllByRole('button')).toHaveLength(6);
  for (const f of FACING_ORDER)
    expect(facingButton(f)).toHaveAttribute(
      'aria-pressed',
      f === facing ? 'true' : 'false',
    );
}

function pickHex(to: IHexCoordinate) {
  fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));
}

/** Pick a destination, Run and a non-default facing for the Atlas. */
function planAtlasMove(mirror: IGameSession) {
  const to = freeNeighbour(mirror);
  const original = mirror.currentState.units['player-1'].facing;
  // No destination yet: no facing dial to pick from.
  expect(screen.queryByRole('group', { name: 'Facing direction' })).toBeNull();
  pickHex(to);
  expectPressedFacing(original);
  fireEvent.change(modeSelect(), { target: { value: MovementType.Run } });
  const changed =
    FACING_ORDER[(FACING_ORDER.indexOf(original) + 2) % FACING_ORDER.length];
  fireEvent.click(facingButton(changed));
  expect(screen.getByTestId('movement-arrow')).toHaveAttribute(
    'data-to',
    coordToKey(to),
  );
  expect(modeSelect()).toHaveValue(MovementType.Run);
  expectPressedFacing(changed);
  return { to, originalFacing: original, changedFacing: changed };
}

/** After a forgotten plan, re-picking the hex starts fresh and Lock In sends it. */
function expectFreshPlanOnRepick(
  to: IHexCoordinate,
  originalFacing: Facing,
  send: SendMock,
) {
  expect(screen.queryByRole('group', { name: 'Facing direction' })).toBeNull();
  pickHex(to);
  expect(modeSelect()).toHaveValue(MovementType.Walk);
  expectPressedFacing(originalFacing);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('declare-movement-button'));
  expect(send).toHaveBeenCalledTimes(1);
  expect(toServerIntent(send.mock.calls[0][0])).toEqual({
    kind: 'Move',
    unitId: 'player-1',
    to,
    facing: originalFacing,
    movementType: MovementType.Walk,
  });
}

describe('NetworkedGameSurface — sequenced move plan scope', () => {
  it('uses the acting unit for overlays before any click and clears it on handoff', () => {
    const { mirror, events } = atlasMoving();
    const { rerender } = render(surface(mirror, events));
    expect(screen.getByTestId('firing-arc-overlay')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('unit-token-player-1'));
    rerender(surface(marauderMoving(mirror), events));
    expect(screen.queryByTestId('firing-arc-overlay')).toBeNull();
    rerender(surface(inPhase(mirror, GamePhase.WeaponAttack), events));
    expect(screen.getByTestId('firing-arc-overlay')).toBeInTheDocument();
  });

  it('draws facing directions to the far side of the board when weapon ranges are unknown', () => {
    const { mirror, events } = atlasMoving();
    render(surface(inPhase(mirror, GamePhase.WeaponAttack), events));
    const actor = mirror.currentState.units['player-1'].position;
    const far = { q: -actor.q, r: -actor.r };
    expect(hexDistance(actor, far)).toBeGreaterThan(mirror.config.mapRadius);
    expect(
      screen.getByTestId('firing-arc-hex-' + coordToKey(far)),
    ).toBeInTheDocument();
  });

  it('preserves manual selection in a simultaneous match', () => {
    const session = hostedMovementSession(false, 'move-scope-fixture');
    render(surface(session, session.events));
    expect(screen.queryByTestId('firing-arc-overlay')).toBeNull();
    fireEvent.click(screen.getByTestId('unit-token-player-1'));
    expect(screen.getByTestId('firing-arc-overlay')).toBeInTheDocument();
  });

  it('keeps the planned destination, mode and facing across an ordinary rerender', () => {
    const { mirror, events } = atlasMoving();
    const send = sendMock();
    const { rerender } = render(surface(mirror, events, send));
    const { to, changedFacing } = planAtlasMove(mirror);
    // A fresh broadcast object for the same activation is not a new plan.
    rerender(surface({ ...mirror }, events, send));
    expect(screen.getByTestId('movement-arrow')).toHaveAttribute(
      'data-to',
      coordToKey(to),
    );
    expect(modeSelect()).toHaveValue(MovementType.Run);
    expectPressedFacing(changedFacing);
    // Picking a heading only redrafts; Lock In sends the unchanged order.
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('declare-movement-button'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'Move',
      unitId: 'player-1',
      to,
      facing: changedFacing,
      movementType: MovementType.Run,
    });
  });

  it('does not revive the plan after another actor’s interim activation', () => {
    const { mirror, events } = atlasMoving();
    const send = sendMock();
    const { rerender } = render(surface(mirror, events, send));
    const { to, originalFacing } = planAtlasMove(mirror);
    rerender(surface(marauderMoving(mirror), events, send));
    rerender(surface({ ...mirror }, events, send));
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
    expect(screen.queryByTestId('networked-move-forecast')).toBeNull();
    expect(modeSelect()).toHaveValue(MovementType.Walk);
    expectFreshPlanOnRepick(to, originalFacing, send);
  });

  it('does not revive the plan after an interim phase for the same turn', () => {
    const { mirror, events } = atlasMoving();
    const send = sendMock();
    const { rerender } = render(surface(mirror, events, send));
    const { to, originalFacing } = planAtlasMove(mirror);
    rerender(surface(inPhase(mirror, GamePhase.WeaponAttack), events, send));
    rerender(surface({ ...mirror }, events, send));
    expect(screen.queryByTestId('movement-arrow')).toBeNull();
    expect(modeSelect()).toHaveValue(MovementType.Walk);
    expectFreshPlanOnRepick(to, originalFacing, send);
  });
});

describe('useActivationScoped — forgetting', () => {
  function hookAt(scope: string | null) {
    return renderHook(({ s }) => useActivationScoped<number>(s), {
      initialProps: { s: scope },
    });
  }

  it('keeps a value while the scope is unchanged and forgets it on any change', () => {
    const { result, rerender } = hookAt('a');
    act(() => result.current[1](7));
    rerender({ s: 'a' });
    expect(result.current[0]).toBe(7);
    rerender({ s: 'b' });
    expect(result.current[0]).toBeNull();
    rerender({ s: 'a' });
    expect(result.current[0]).toBeNull();
  });

  it('keeps one unscoped value while the scope stays null', () => {
    const { result, rerender } = hookAt(null);
    act(() => result.current[1](3));
    rerender({ s: null });
    expect(result.current[0]).toBe(3);
  });
});
