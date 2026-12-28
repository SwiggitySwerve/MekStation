/**
 * Hosted move budget: the chosen route's MP against the commit check's own
 * allowance for the drafted mode, the posture MP it reserves, and the facing
 * it was priced for. No total is shown that the commit check did not produce.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

import type { IGameSession, IMovementCapability } from '@/types/gameplay';
import type { IGameIntent } from '@/types/gameplay/GameSessionInterfaces';

import { FACING_ORDER } from '@/components/gameplay/FacingPicker.model';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import {
  networkedMoverContext,
  previewNetworkedMove,
  type NetworkedMovePreview,
} from '@/lib/multiplayer/hostedMovementPlan';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { dispatchToEngine } from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { createUnitFellEvent } from '@/utils/gameplay/gameEvents/statusChecksUnitState';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';

import type { INetworkedMovePlanner } from '../NetworkedGameSurface.movePlanner';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { NetworkedMovePanel } from '../NetworkedGameSurface.moveLayers';
import {
  hostedMovementSession,
  CAPABILITY as GROUND,
  CAPABILITIES,
  SEATS,
  freeNeighbour,
} from './hostedMovement.test-helpers';
import { useNativeDialogStub } from './nativeDialog.test-support';

const JETS: IMovementCapability = { walkMP: 4, runMP: 6, jumpMP: 4 };

function mirror(): IGameSession {
  return buildMirrorSession(hostedMovementSession().events)!;
}

function withMover(
  session: IGameSession,
  patch: Partial<IGameSession['currentState']['units'][string]>,
): IGameSession {
  const state = session.currentState;
  return {
    ...session,
    currentState: {
      ...state,
      units: {
        ...state.units,
        'player-1': { ...state.units['player-1'], ...patch },
      },
    },
  };
}

function preview(
  session: IGameSession,
  capability: IMovementCapability,
  movementType: MovementType,
): NetworkedMovePreview {
  const context = networkedMoverContext(
    session,
    [],
    GameSide.Player,
    new Map([
      ['player-1', capability],
      ['opponent-1', GROUND],
    ]),
  )!;
  return previewNetworkedMove(session, context, {
    to: freeNeighbour(session),
    facing: session.currentState.units['player-1'].facing,
    movementType,
  });
}

function accepted(p: NetworkedMovePreview) {
  if (p.kind !== 'accepted') throw new Error('refused: ' + p.details);
  return p;
}

function panelPlanner(
  p: NetworkedMovePreview,
  facing: Facing | undefined = Facing.North,
): INetworkedMovePlanner {
  return {
    moverId: 'player-1',
    context: {} as INetworkedMovePlanner['context'],
    range: [],
    bands: [],
    movementType: MovementType.Walk,
    draft:
      facing === undefined
        ? undefined
        : ({ facing } as INetworkedMovePlanner['draft']),
    preview: p,
  };
}

const ACCEPTED: Extract<NetworkedMovePreview, { kind: 'accepted' }> = {
  kind: 'accepted',
  path: [],
  mpCost: 4,
  budgetMp: 5,
  reservedMp: 0,
  reservedLabel: '',
  forecast: {
    heatGenerated: 2,
    attackerToHitModifier: 2,
    evasion: 1,
    checks: [],
  },
};

describe('hosted move budget from the commit check', () => {
  it('prices each mode against its own allowance', () => {
    const session = mirror();
    expect(accepted(preview(session, GROUND, MovementType.Walk))).toMatchObject(
      { mpCost: 1, budgetMp: 3, reservedMp: 0, reservedLabel: '' },
    );
    expect(accepted(preview(session, GROUND, MovementType.Run)).budgetMp).toBe(
      5,
    );
    expect(accepted(preview(session, JETS, MovementType.Jump))).toMatchObject({
      mpCost: 1,
      budgetMp: 4,
    });
  });

  it('takes the heat penalty from the commit check, not the raw walk MP', () => {
    // Heat 10 costs 2 walk MP: walk 3 - 2 = 1, run ceil(1 * 1.5) = 2.
    const hot = withMover(mirror(), { heat: 10 });
    expect(accepted(preview(hot, GROUND, MovementType.Run)).budgetMp).toBe(2);
  });

  it('names posture MP the route reserves', () => {
    const prone = withMover(mirror(), { prone: true });
    const walk = accepted(preview(prone, JETS, MovementType.Run));
    expect(walk.reservedMp).toBeGreaterThan(0);
    expect(walk.reservedLabel).toBe('stand-up');
    expect(walk.mpCost).toBeGreaterThanOrEqual(walk.reservedMp + 1);
  });

  it('names the MP spent before a fall the mover goes on from', () => {
    const fallen = withMover(mirror(), {
      prone: true,
      movingOnAfterFall: { mpSpent: 1, hexesMoved: 1 },
    });
    const run = accepted(preview(fallen, JETS, MovementType.Run));
    expect(run).toMatchObject({
      reservedMp: 3,
      reservedLabel: 'the move before the fall and stand-up',
    });
  });
});

describe('NetworkedMovePanel budget lines', () => {
  it('shows MP used of the allowance and the priced facing', () => {
    render(<NetworkedMovePanel planner={panelPlanner(ACCEPTED)} />);
    expect(screen.getByTestId('networked-move-budget-mp')).toHaveTextContent(
      'Uses 4 of 5 MP.',
    );
    expect(
      screen.getByTestId('networked-move-budget-facing'),
    ).toHaveTextContent('Ends facing N; any turn to it is in the MP above.');
    expect(screen.queryByTestId('networked-move-budget-reserved')).toBeNull();
    expect(
      screen.queryByTestId('networked-move-budget-unpriced-turn'),
    ).toBeNull();
  });

  it('combines used and available MP in the immersive forecast and keeps warnings visible', () => {
    const { rerender } = render(
      <NetworkedMovePanel compact planner={panelPlanner(ACCEPTED)} />,
    );
    expect(screen.getByTestId('networked-move-forecast-mp')).toHaveTextContent(
      '4/5',
    );
    expect(screen.getByTestId('networked-move-budget-mp')).toHaveClass(
      'sr-only',
    );
    expect(screen.getByTestId('networked-move-forecast-no-checks')).toHaveClass(
      'sr-only',
    );
    expect(screen.getByTestId('networked-move-budget-facing')).toHaveClass(
      'sr-only',
    );
    rerender(
      <NetworkedMovePanel
        compact
        planner={panelPlanner({
          ...ACCEPTED,
          budgetMp: null,
          unpricedTurn: 'turn rejected',
        })}
      />,
    );
    expect(screen.getByTestId('networked-move-budget-mp')).not.toHaveClass(
      'sr-only',
    );
    expect(
      screen.getByTestId('networked-move-budget-unpriced-turn'),
    ).toHaveTextContent('turn rejected');
  });

  it('names reserved posture MP', () => {
    render(
      <NetworkedMovePanel
        planner={panelPlanner({
          ...ACCEPTED,
          reservedMp: 2,
          reservedLabel: 'stand-up',
        })}
      />,
    );
    expect(
      screen.getByTestId('networked-move-budget-reserved'),
    ).toHaveTextContent('Includes 2 MP for stand-up.');
  });

  it('says the budget is unavailable instead of showing a total', () => {
    render(
      <NetworkedMovePanel
        planner={panelPlanner({ ...ACCEPTED, budgetMp: null })}
      />,
    );
    const line = screen.getByTestId('networked-move-budget-mp');
    expect(line).toHaveTextContent(
      'Uses 4 MP. MP budget unavailable for this mode.',
    );
    expect(line).not.toHaveTextContent(' of ');
  });

  it('warns that an unpriced turn was not priced and drops the facing claim', () => {
    render(
      <NetworkedMovePanel
        planner={panelPlanner({ ...ACCEPTED, unpricedTurn: 'turn rejected' })}
      />,
    );
    expect(
      screen.getByTestId('networked-move-budget-unpriced-turn'),
    ).toHaveTextContent(
      'Turn cost not priced for facing N: the range check accepts this route, but the turn check did not. The server decides.',
    );
    expect(screen.queryByTestId('networked-move-budget-facing')).toBeNull();
  });

  it('shows no budget for a refused destination', () => {
    render(
      <NetworkedMovePanel
        planner={panelPlanner({ kind: 'refused', details: 'Hex occupied' })}
      />,
    );
    expect(
      screen.getByTestId('networked-move-forecast-refused'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('networked-move-budget')).toBeNull();
  });

  it('names the impossible stand without suggesting another destination', () => {
    render(
      <NetworkedMovePanel
        planner={panelPlanner({
          kind: 'refused',
          blockedBy: 'stand',
          details: 'Gyro destroyed',
        })}
      />,
    );
    const notice = screen.getByTestId('networked-move-forecast-refused');
    expect(notice).toHaveTextContent(/cannot stand.*gyro destroyed/i);
    expect(notice).not.toHaveTextContent(/destination/i);
  });

  it('keeps the missing-capability notice distinct from a budget', () => {
    render(
      <NetworkedMovePanel
        planner={{ ...panelPlanner(ACCEPTED), context: null }}
      />,
    );
    expect(
      screen.getByTestId('networked-move-planner-unavailable'),
    ).toHaveTextContent('did not supply movement data for this unit');
    expect(screen.queryByTestId('networked-move-budget')).toBeNull();
  });
});

describe('hosted move commit follows the drafted mode budget', () => {
  useNativeDialogStub();

  function renderSurface(
    capabilities: ReadonlyMap<string, IMovementCapability> | undefined,
  ) {
    const authoritative = hostedMovementSession();
    const mirrorSession = buildMirrorSession(authoritative.events)!;
    const send = jest.fn((_intent: IGameIntent) => true);
    render(
      <NetworkedGameSurface
        mirrorSession={mirrorSession}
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
        movementCapabilities={capabilities}
      />,
    );
    return { mirrorSession, send };
  }

  const declare = () => screen.getByTestId('declare-movement-button');

  /** A destination the real planner reaches only by running. */
  function runOnlyHex(): { q: number; r: number; testId: string } {
    const cell = Array.from(
      document.querySelectorAll(
        '[data-reachable="true"][data-movement-type="run"][data-testid^="hex-"]',
      ),
    ).find(
      (c) =>
        !/walk:reachable/.test(
          c.getAttribute('data-movement-option-states') ?? '',
        ),
    );
    if (!cell) throw new Error('fixture has no run-only destination');
    const testId = cell.getAttribute('data-testid')!;
    const [, q, r] = /^hex-(-?\d+)-(-?\d+)$/.exec(testId)!;
    return { q: Number(q), r: Number(r), testId };
  }

  it('refuses a Run-only hex drafted as Walk, then commits only the explicitly selected Run', () => {
    const { mirrorSession, send } = renderSurface(CAPABILITIES);
    const to = runOnlyHex();
    fireEvent.click(screen.getByTestId(to.testId));

    // The real commit check refuses the Walk draft, the same way every time.
    const context = networkedMoverContext(
      mirrorSession,
      [],
      GameSide.Player,
      CAPABILITIES,
    )!;
    const walk = previewNetworkedMove(mirrorSession, context, {
      to: { q: to.q, r: to.r },
      facing: mirrorSession.currentState.units['player-1'].facing,
      movementType: MovementType.Walk,
    });
    expect(walk.kind).toBe('refused');
    const refusal = screen.getByTestId('networked-move-forecast-refused');
    expect(refusal).toHaveTextContent(
      (walk as Extract<NetworkedMovePreview, { kind: 'refused' }>).details,
    );

    // A run-only destination cannot be submitted as a Walk.
    expect(declare()).toBeDisabled();
    fireEvent.click(declare());
    expect(send).not.toHaveBeenCalled();

    // This Run reaches the hex but the original final turn still exceeds its MP.
    fireEvent.change(screen.getByRole('combobox', { name: 'Movement mode' }), {
      target: { value: MovementType.Run },
    });
    expect(
      screen.getByTestId('networked-move-forecast-refused'),
    ).toHaveTextContent(/Run is over budget.*turning/);
    expect(declare()).toBeDisabled();
    expect(send).not.toHaveBeenCalled();

    const facing = FACING_ORDER.find(
      (direction) =>
        previewNetworkedMove(mirrorSession, context, {
          to: { q: to.q, r: to.r },
          facing: direction,
          movementType: MovementType.Run,
        }).kind === 'accepted',
    );
    expect(facing).toBeDefined();
    fireEvent.click(screen.getByTestId('facing-' + facing));
    expect(screen.queryByTestId('networked-move-forecast-refused')).toBeNull();
    expect(declare()).toBeEnabled();
    expect(declare()).toHaveTextContent(`Move to ${to.q}, ${to.r}`);

    expect(send).not.toHaveBeenCalled();
    fireEvent.click(declare());
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      unitId: 'player-1',
      to: { q: to.q, r: to.r },
      facing,
      movementType: MovementType.Run,
    });
  });

  it('offers Turn While Prone, which the host applies without standing', () => {
    const host = hostedMovementSession();
    // The mover lies in the hosted battle's own log.
    const session = appendEvent(
      host,
      createUnitFellEvent({
        gameId: host.id,
        sequence: host.events.length,
        turn: host.currentState.turn,
        phase: host.currentState.phase,
        unitId: 'player-1',
        fallDamage: 0,
        newFacing: host.currentState.units['player-1'].facing,
        pilotDamage: 0,
      }),
    );
    const send = jest.fn((_intent: IGameIntent) => true);
    render(
      <NetworkedGameSurface
        mirrorSession={buildMirrorSession(session.events)!}
        mirrorEvents={session.events}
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
      />,
    );
    const button = () => screen.getByTestId('turn-while-prone-button');
    expect(button()).toBeDisabled();
    expect(button()).toHaveAttribute(
      'title',
      'Choose a new facing to turn while prone',
    );
    const from = session.currentState.units['player-1'].facing;
    const facing = FACING_ORDER.find((direction) => direction !== from)!;
    fireEvent.click(screen.getByTestId('facing-' + facing));
    fireEvent.click(button());

    const wire = toServerIntent(send.mock.calls[0][0]);
    expect(wire).toMatchObject({
      kind: 'Move',
      to: session.currentState.units['player-1'].position,
      facing,
      movementType: MovementType.Walk,
      stayProne: true,
    });
    const applied: unknown[] = [];
    dispatchToEngine(
      {
        applyMovement: (...args: unknown[]) => applied.push(args[6]),
      } as never,
      wire as never,
    );
    expect(applied).toEqual([expect.objectContaining({ stayProne: true })]);
  });

  // MoveStep.java:2437-2445: a turn does not get a hull-down unit up.
  it('turns a hull-down unit in its own hex without getting it up', () => {
    const host = hostedMovementSession();
    const mirrorSession = withMover(buildMirrorSession(host.events)!, {
      hullDown: true,
    });
    const send = jest.fn((_intent: IGameIntent) => true);
    render(
      <NetworkedGameSurface
        mirrorSession={mirrorSession}
        mirrorEvents={host.events}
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
      />,
    );
    const { position, facing } = mirrorSession.currentState.units['player-1'];
    const turned = FACING_ORDER.find((direction) => direction !== facing)!;
    fireEvent.click(screen.getByTestId(`hex-${position.q}-${position.r}`));
    fireEvent.click(screen.getByTestId('facing-' + turned));
    fireEvent.click(declare());

    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      to: position,
      facing: turned,
      stayProne: true,
    });
  });

  // TurnStep.java:76-99: the preview prices the turn as the order it sends, with
  // no hull-down exit to pay for.
  it('previews a turn that stays hull down at 1 MP a hexside', () => {
    // Heat 10 leaves this walk-3 'Mech 1 Walk MP.
    const session = withMover(mirror(), { hullDown: true, heat: 10 });
    const context = networkedMoverContext(
      session,
      [],
      GameSide.Player,
      CAPABILITIES,
    )!;
    const { position, facing } = session.currentState.units['player-1'];

    const turn = accepted(
      previewNetworkedMove(session, context, {
        to: position,
        facing: ((facing + 1) % 6) as Facing,
        movementType: MovementType.Walk,
      }),
    );

    expect(turn).toMatchObject({ mpCost: 1, reservedMp: 0 });
  });

  it('leaves the server to decide when no capability was supplied', () => {
    const { mirrorSession, send } = renderSurface(undefined);
    const to = freeNeighbour(mirrorSession);
    fireEvent.click(screen.getByTestId(`hex-${to.q}-${to.r}`));
    expect(
      screen.getByTestId('networked-move-planner-unavailable'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('networked-move-forecast-refused')).toBeNull();
    expect(declare()).toBeEnabled();
    fireEvent.click(declare());
    expect(send).toHaveBeenCalledTimes(1);
    expect(toServerIntent(send.mock.calls[0][0])).toMatchObject({
      kind: 'Move',
      to,
      movementType: MovementType.Walk,
    });
  });
});
