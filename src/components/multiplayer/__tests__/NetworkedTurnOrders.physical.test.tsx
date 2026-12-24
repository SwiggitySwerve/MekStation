/**
 * Hosted early melee window over real v4 state. Both seats click the orders
 * `NetworkedTurnOrders` derives from the live legality rules: the host's
 * charger (or jumper) declares Charge (or Death-from-Above) and the guest's
 * Street Fighter declares a punch, each for the right attacker and target.
 * Melee that only the later window allows has no order to send.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IGameCreatedPayload, IUnitToken } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import { EARLY_MELEE_GUIDANCE } from '@/components/gameplay/turnSequence/turnPresentation';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IGameUnit,
} from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import {
  getActivePhaseUnitId,
  getPhaseActivationOrder,
} from '@/utils/gameplay/gameSessionActivation';
import {
  advancePhase,
  createGameSession,
  declareMovement,
  lockMovement,
  passPhaseActivation,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { isEarlyPhysical } from '@/utils/gameplay/physicalTiming';
import { chooseFirstMover } from '@/utils/gameplay/turnSequence';

import { buildActionControlContext } from '../NetworkedGameSurface.actionContext';
import { NetworkedTurnOrders } from '../NetworkedTurnOrders';

const HOST = 'host-peer';
const GUEST = 'guest-peer';

/**
 * p1 (host) moves into contact with `p1Move`; o1 (guest) is an adjacent
 * Street Fighter; p2 walks into contact with o1 and has no early right.
 */
function earlyMeleeWindow(p1Move: MovementType): IGameSession {
  const plan: Record<
    string,
    { to: { q: number; r: number }; type: MovementType }
  > = {
    p1: { to: { q: 0, r: 0 }, type: p1Move },
    o1: { to: { q: 0, r: -1 }, type: MovementType.Walk },
    p2: { to: { q: 1, r: -1 }, type: MovementType.Walk },
  };
  const units: IGameUnit[] = [
    turnUnit('p1'),
    turnUnit('p2'),
    turnUnit('o1', { pilotSpas: ['street_fighter'] }),
  ];
  const created = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 10,
        optionalRules: [],
        victoryConditions: ['elimination'],
        seed: 31,
      },
      units,
      { id: 'hosted-early-melee', sequencedTurns: true },
    ),
    GameSide.Player,
  );
  let s = advancePhase(
    chooseFirstMover(
      rollInitiative(created, undefined, () => 4),
      GameSide.Player,
      GameSide.Player,
    ),
  );
  for (let id = getActivePhaseUnitId(s); id; id = getActivePhaseUnitId(s)) {
    const { to, type } = plan[id];
    s = declareMovement(
      s,
      id,
      s.currentState.units[id].position,
      to,
      id[0] === 'p' ? Facing.North : Facing.South,
      type,
      3,
      1,
    );
    s = lockMovement(s, id);
  }
  return advancePhase(s);
}

function tokensOf(session: IGameSession): IUnitToken[] {
  return Object.values(session.currentState.units).map(
    (unit) =>
      ({
        unitId: unit.id,
        name: unit.id,
        side: unit.side,
        position: unit.position,
        facing: unit.facing,
        isSelected: false,
        isValidTarget: true,
        isDestroyed: false,
        designation: unit.id,
      }) as unknown as IUnitToken,
  );
}

/** One hosted seat: the viewer's own actor selected, target picked by click. */
function Seat({
  session,
  viewer,
  peer,
  actorId,
  onSendIntent,
}: {
  readonly session: IGameSession;
  readonly viewer: GameSide;
  readonly peer: string;
  readonly actorId: string;
  readonly onSendIntent: jest.Mock;
}): React.ReactElement | null {
  const [targetUnitId, setTarget] = useState<string | null>(null);
  const context = buildActionControlContext({
    session,
    enabled: true,
    canAdvancePhase: true,
    authorPeerId: peer,
    selectedUnitId: actorId,
    selectedHex: null,
    targetUnitId,
    onSendIntent,
    commandGate: undefined,
  });
  return (
    <NetworkedTurnOrders
      context={context}
      viewer={viewer}
      tokens={tokensOf(session)}
      onTargetChange={setTarget}
    />
  );
}

function renderSeat(
  session: IGameSession,
  viewer: GameSide,
  peer: string,
  actorId: string,
): jest.Mock {
  const send = jest.fn();
  render(
    <Seat
      session={session}
      viewer={viewer}
      peer={peer}
      actorId={actorId}
      onSendIntent={send}
    />,
  );
  return send;
}

function chooseTarget(unitId: string): void {
  fireEvent.change(screen.getByRole('combobox', { name: 'Target' }), {
    target: { value: unitId },
  });
}

const physicalButton = (name: string | RegExp) =>
  screen.queryByRole('button', { name });

describe('hosted early melee window', () => {
  it('builds a real v4 alternating early window for the charger and the Street Fighter', () => {
    const session = earlyMeleeWindow(MovementType.Run);
    const created = session.events[0].payload as IGameCreatedPayload;
    expect(created.replayFidelityVersion).toBe(4);
    expect(session.currentState.phase).toBe(GamePhase.PhysicalAttack);
    expect(isEarlyPhysical(session.currentState)).toBe(true);
    expect(getPhaseActivationOrder(session)).toEqual(['p1', 'o1']);
  });

  it.each([
    [MovementType.Run, 'Charge', 'charge', 'Death-from-Above'],
    [MovementType.Jump, 'Death-from-Above', 'dfa', 'Charge'],
  ] as const)(
    'host %s mover sends only %s against the chosen guest unit',
    (move, label, attackType, otherMovementAttack) => {
      const session = earlyMeleeWindow(move);
      const send = renderSeat(session, GameSide.Player, HOST, 'p1');
      expect(screen.getByText(EARLY_MELEE_GUIDANCE)).toBeVisible();

      chooseTarget('o1');
      expect(physicalButton(otherMovementAttack)).toBeNull();
      // Punch and kick belong to the later window for a non-Street Fighter.
      expect(physicalButton(/^Punch/)).toBeNull();
      expect(physicalButton(/^Kick/)).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: label }));
      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toEqual({
        type: 'declarePhysical',
        authorPeerId: HOST,
        payload: {
          attackerId: 'p1',
          targetId: 'o1',
          attackType,
          limb: undefined,
        },
      });
    },
  );

  it('guest Street Fighter sends an early punch for its own unit and the chosen target', () => {
    const session = passPhaseActivation(
      earlyMeleeWindow(MovementType.Run),
      'p1',
    );
    expect(getActivePhaseUnitId(session)).toBe('o1');
    const send = renderSeat(session, GameSide.Opponent, GUEST, 'o1');

    chooseTarget('p1');
    // o1 walked, so neither movement attack is legal for it.
    expect(physicalButton('Charge')).toBeNull();
    expect(physicalButton('Death-from-Above')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Punch (R Arm)' }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toEqual({
      type: 'declarePhysical',
      authorPeerId: GUEST,
      payload: {
        attackerId: 'o1',
        targetId: 'p1',
        attackType: 'punch',
        limb: 'rightArm',
      },
    });
  });

  it('gives a walker without Street Fighter no early melee order to send', () => {
    const session = earlyMeleeWindow(MovementType.Run);
    expect(getPhaseActivationOrder(session)).not.toContain('p2');
    const send = renderSeat(session, GameSide.Player, HOST, 'p2');

    expect(screen.getByText('No eligible target. You can pass.')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Target' })).toBeNull();
    for (const name of [/^Punch/, /^Kick/, 'Charge', 'Death-from-Above']) {
      expect(physicalButton(name)).toBeNull();
    }
    expect(send).not.toHaveBeenCalled();
  });
});

it('offers no shot at a squad swarming a unit', () => {
  const base = earlyMeleeWindow(MovementType.Run);
  const { p1, ...others } = base.currentState.units;
  const session: IGameSession = {
    ...base,
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        ...others,
        p1: {
          ...p1,
          combatState: { kind: 'squad', state: { swarmingUnitId: 'o1' } },
        } as unknown as typeof p1,
      },
    },
  };
  renderSeat(session, GameSide.Opponent, GUEST, 'o1');
  expect(screen.getByRole('option', { name: 'p2' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'p1' })).toBeNull();
});
