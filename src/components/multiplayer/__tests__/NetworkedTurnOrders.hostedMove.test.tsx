/**
 * Hosted alternating-turn move order: Jump offered only when the supplied
 * capability has jump jets, and Hold position as a stationary declaration
 * at the actor's own hex and facing, gated on the shared commit readiness.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IMovementCapability } from '@/types/gameplay';
import type {
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { MovementType, type Facing } from '@/types/gameplay';
import { GamePhase, GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

import { buildActionControlContext } from '../NetworkedGameSurface.actionContext';
import {
  NetworkedTurnOrders,
  type IMoveDraftControl,
} from '../NetworkedTurnOrders';

const NO_JETS: IMovementCapability = { walkMP: 3, runMP: 5, jumpMP: 0 };
const JETS: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };

function sequencedMovement(): IGameSession {
  const setup = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'player-1',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'pilot-1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'opponent-1',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'pilot-2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    {
      sequencedTurns: true,
      id: 'hosted-move-fixture',
      createdAt: '2026-05-19T00:00:00.000Z',
    },
  );
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(
    startGame(setup, GameSide.Player),
    undefined,
    () => dice.shift()!,
  );
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

function withActor(
  session: IGameSession,
  patch: Partial<IUnitGameState>,
): IGameSession {
  const id = getActivePhaseUnitId(session)!;
  const unit = session.currentState.units[id];
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: { ...session.currentState.units, [id]: { ...unit, ...patch } },
    },
  };
}

function draftFor(
  session: IGameSession,
  capability: IMovementCapability | undefined,
  movementType: MovementType = MovementType.Walk,
): IMoveDraftControl & { readonly onMovementTypeChange: jest.Mock } {
  const id = getActivePhaseUnitId(session)!;
  return {
    movementType,
    facing: session.currentState.units[id].facing,
    onMovementTypeChange: jest.fn(),
    onFacingChange: jest.fn(),
    capability,
  };
}

function renderOrders(
  session: IGameSession,
  moveDraft?: IMoveDraftControl,
  options: { readonly paused?: boolean } = {},
) {
  const onSendIntent = jest.fn();
  const context = buildActionControlContext({
    session,
    enabled: options.paused !== true,
    canAdvancePhase: options.paused !== true,
    paused: options.paused,
    authorPeerId: 'peer-1',
    selectedUnitId: getActivePhaseUnitId(session),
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
      moveDraft={moveDraft}
    />,
  );
  return onSendIntent;
}

function modeOptions(): string[] {
  const select = screen.getByRole('combobox', { name: 'Movement mode' });
  return within(select)
    .getAllByRole('option')
    .map((option) => option.textContent ?? '');
}

describe('hosted move order: jump availability', () => {
  it('hides Jump when the known capability has no jump jets', () => {
    const session = sequencedMovement();
    renderOrders(session, draftFor(session, NO_JETS));
    expect(modeOptions()).toEqual(['Walk', 'Walk Backwards', 'Run']);
  });

  it('offers Jump when the known capability has jump jets', () => {
    const session = sequencedMovement();
    renderOrders(session, draftFor(session, JETS));
    expect(modeOptions()).toEqual(['Walk', 'Walk Backwards', 'Run', 'Jump']);
  });

  it('keeps Jump when the capability is not known', () => {
    const session = sequencedMovement();
    renderOrders(session, draftFor(session, undefined));
    expect(modeOptions()).toEqual(['Walk', 'Walk Backwards', 'Run', 'Jump']);
  });

  it('returns a stale Jump draft to Walk once the capability has no jets', () => {
    const session = sequencedMovement();
    const draft = draftFor(session, NO_JETS, MovementType.Jump);
    const send = renderOrders(session, draft);
    expect(draft.onMovementTypeChange).toHaveBeenCalledWith(MovementType.Walk);
    fireEvent.click(screen.getByRole('button', { name: 'Move to 0, 1' }));
    expect(send.mock.calls[0][0].payload.movementType).toBe(MovementType.Walk);
  });
});

describe('hosted move order: walking backwards', () => {
  it('picks the backward walk and sends it with the order', () => {
    const session = sequencedMovement();
    const draft = draftFor(session, NO_JETS);
    const send = renderOrders(session, { ...draft, backward: true });
    const mode = screen.getByRole('combobox', { name: 'Movement mode' });
    expect(mode).toHaveDisplayValue('Walk Backwards');
    fireEvent.click(screen.getByRole('button', { name: 'Move to 0, 1' }));
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      movementType: 'walk',
      backward: true,
    });
    fireEvent.change(mode, { target: { value: MovementType.Walk } });
    expect(draft.onMovementTypeChange).toHaveBeenLastCalledWith(
      MovementType.Walk,
      false,
    );
  });
});

describe('hosted move order: Power Reverse', () => {
  const REVERSING: IMovementCapability = { ...NO_JETS, powerReverse: true };

  it('offers a run backwards and sends it with the order', () => {
    const session = sequencedMovement();
    const draft = draftFor(session, REVERSING, MovementType.Run);
    const send = renderOrders(session, { ...draft, backward: true });
    expect(modeOptions()).toEqual([
      'Walk',
      'Walk Backwards',
      'Run',
      'Run Backwards',
    ]);
    expect(
      screen.getByRole('combobox', { name: 'Movement mode' }),
    ).toHaveDisplayValue('Run Backwards');
    fireEvent.click(screen.getByRole('button', { name: 'Move to 0, 1' }));
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      movementType: 'run',
      backward: true,
    });
  });
});

describe('hosted move order: hold position', () => {
  it('declares a stationary move at the actor hex and current facing', () => {
    const session = withActor(sequencedMovement(), {
      position: { q: 2, r: -1 },
      facing: 3 as Facing,
    });
    const send = renderOrders(session, draftFor(session, NO_JETS));
    fireEvent.click(screen.getByRole('button', { name: 'Hold position' }));
    expect(send).toHaveBeenCalledTimes(1);
    const id = getActivePhaseUnitId(session)!;
    expect(toServerIntent(send.mock.calls[0][0])).toEqual({
      kind: 'Move',
      unitId: id,
      to: { q: 2, r: -1 },
      facing: 3,
      movementType: 'stationary',
    });
  });

  it('holds with the current facing, not the drafted final facing', () => {
    const session = withActor(sequencedMovement(), { facing: 2 as Facing });
    const draft = { ...draftFor(session, JETS), facing: 5 as Facing };
    const send = renderOrders(session, draft);
    fireEvent.click(screen.getByRole('button', { name: 'Hold position' }));
    expect(send.mock.calls[0][0].payload.facing).toBe(2);
  });

  it('lets a prone unit hold, alongside Stand up', () => {
    const session = withActor(sequencedMovement(), { prone: true });
    const send = renderOrders(session, draftFor(session, NO_JETS));
    expect(screen.getByRole('button', { name: 'Stand up' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Hold position' }));
    expect(send.mock.calls[0][0].payload.movementType).toBe(
      MovementType.Stationary,
    );
  });

  it('disables Hold for a stuck unit, which may only jump', () => {
    const session = withActor(sequencedMovement(), { isStuck: true });
    const send = renderOrders(session, draftFor(session, JETS));
    const hold = screen.getByRole('button', { name: 'Hold position' });
    expect(hold).toBeDisabled();
    fireEvent.click(hold);
    expect(send).not.toHaveBeenCalled();
  });

  it('disables Hold while the match is paused and names the reason', () => {
    const session = sequencedMovement();
    const send = renderOrders(session, draftFor(session, JETS), {
      paused: true,
    });
    const hold = screen.getByRole('button', { name: 'Hold position' });
    expect(hold).toBeDisabled();
    expect(hold).toHaveAttribute('aria-describedby');
    fireEvent.click(hold);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps Pass activation as a separate order', () => {
    const session = sequencedMovement();
    const send = renderOrders(session, draftFor(session, JETS));
    fireEvent.click(screen.getByRole('button', { name: 'Pass activation' }));
    expect(send.mock.calls[0][0].type).toBe('passActivation');
  });

  it('offers no Hold outside the Movement phase', () => {
    const session = sequencedMovement();
    renderOrders({
      ...session,
      currentState: { ...session.currentState, phase: GamePhase.WeaponAttack },
    });
    expect(screen.queryByRole('button', { name: 'Hold position' })).toBeNull();
  });
});
