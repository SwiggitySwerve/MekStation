import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  ACTOR,
  chargedBattle,
  implantBattle,
  jamTurret,
  stealthBattle,
  tankBattle,
} from '@/components/gameplay/__tests__/unitSystemOrders.test-helpers';
import { pilot } from '@/engine/__tests__/catalogBattle';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GamePhase, GameSide, type IGameUnit } from '@/types/gameplay';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import { useNativeDialogStub } from './nativeDialog.test-support';

const JAM = 'clear-turret-jam-button';
const STEALTH = 'stealth-armor-button';

describe('unit system orders in the online bar', () => {
  useNativeDialogStub();

  function open(battle: InteractiveSession, side = GameSide.Player) {
    const session = battle.getSession();
    const onSendIntent = jest.fn();
    render(
      <NetworkedActionBar
        session={session}
        ownership={deriveTurnOwnership(session, side)}
        selectedUnitId={ACTOR}
        selectedHex={null}
        targetUnitId={null}
        paused={false}
        onSendIntent={onSendIntent}
      />,
    );
    return onSendIntent;
  }

  it('sends the order to clear a jammed turret once confirmed', () => {
    const battle = tankBattle();
    jamTurret(battle);
    const sent = open(battle);
    fireEvent.click(screen.getByTestId(JAM));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'This unit fires no weapons this turn.',
    );
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(`${JAM}-confirm`));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'clearTurretJam',
      payload: { unitId: ACTOR },
    });
  });

  it('sends the order to switch stealth armor off once confirmed', () => {
    const sent = open(stealthBattle());
    expect(screen.getByTestId(STEALTH)).toHaveTextContent('Stealth Armor Off');
    fireEvent.click(screen.getByTestId(STEALTH));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Takes effect next turn.',
    );
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(`${STEALTH}-confirm`));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'switchStealthArmor',
      payload: { unitId: ACTOR, on: false },
    });
  });

  it('sends the order to switch an ECM suite once confirmed', () => {
    const sent = open(stealthBattle());
    const button = 'unit-order-eccm-button';
    expect(screen.getByTestId(button)).toHaveTextContent('Switch to ECCM');
    fireEvent.click(screen.getByTestId(button));
    expect(sent).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId(`${button}-confirm`));
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'giveUnitOrder',
      payload: { unitId: ACTOR, order: 'eccm' },
    });
  });

  it('sends how many implants go off', () => {
    const sent = open(implantBattle('platoon'));
    const button = 'unit-order-detonate-button';
    fireEvent.click(screen.getByTestId(button));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Troopers' }), {
      target: { value: '2' },
    });
    expect(screen.getByRole('dialog')).toHaveTextContent('2 of');
    fireEvent.click(screen.getByTestId(`${button}-confirm`));
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'giveUnitOrder',
      payload: { unitId: ACTOR, order: 'detonate', troopers: 2 },
    });
  });

  it('sends which of several charges explodes', () => {
    const battle = chargedBattle([1, 2]);
    const { hex, damage } = battle.getState().demolitionCharges![1];
    const sent = open(battle);
    const button = `explode-charge-button-${hex.q},${hex.r}-${damage}`;
    fireEvent.click(screen.getByTestId(button));
    fireEvent.click(screen.getByTestId(`${button}-confirm`));
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'giveUnitOrder',
      payload: {
        unitId: ACTOR,
        order: 'detonate-charges',
        charge: { hex, damage },
      },
    });
  });

  it('scrolls the charges from the fourth on', () => {
    open(chargedBattle([1, 2, 3, 4]));
    const list = screen.getByRole('group', { name: 'Demolition Charges' });
    expect(
      within(list).getAllByRole('button', { name: /^Explode Charge:/ }),
    ).toHaveLength(4);
  });

  it('sends the order to activate a unit supercharger', () => {
    const battle = tankBattle();
    const session = battle.getSession();
    const { units } = session.currentState;
    const sent = jest.fn();
    render(
      <NetworkedActionBar
        session={{
          ...session,
          currentState: {
            ...session.currentState,
            phase: GamePhase.Movement,
            units: {
              ...units,
              [ACTOR]: { ...units[ACTOR], hasSupercharger: true },
            },
          },
        }}
        ownership={deriveTurnOwnership(session, GameSide.Player)}
        selectedUnitId={ACTOR}
        selectedHex={null}
        targetUnitId={null}
        paused={false}
        onSendIntent={sent}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Activate Supercharger' }),
    );
    expect(sent.mock.calls[0][0]).toMatchObject({
      type: 'activateMovementEnhancement',
      payload: { unitId: ACTOR, enhancement: 'Supercharger' },
    });
    expect(screen.queryByRole('button', { name: 'Activate MASC' })).toBeNull();
  });

  it('sends the C3 choice from the screen without alternating turns', () => {
    const unit = (id: string, role: 'master' | 'slave'): IGameUnit => ({
      ...pilot(id, GameSide.Player),
      c3Equipment: [{ role, sourceEquipmentId: role }],
    });
    const session = startGame(
      createGameSession(
        {
          mapRadius: 8,
          turnLimit: 10,
          victoryConditions: ['elimination'],
          optionalRules: [],
        },
        [unit(ACTOR, 'slave'), unit('m1', 'master'), unit('m2', 'master')],
      ),
      GameSide.Player,
    );
    const onSendIntent = jest.fn();
    render(
      <NetworkedActionBar
        session={session}
        ownership={deriveTurnOwnership(session, GameSide.Player)}
        selectedUnitId={ACTOR}
        selectedHex={null}
        targetUnitId={null}
        paused={false}
        onSendIntent={onSendIntent}
      />,
    );
    fireEvent.change(screen.getByLabelText('C3 Network'), {
      target: { value: '1' },
    });
    expect(onSendIntent.mock.calls[0][0]).toMatchObject({
      type: 'chooseC3Network',
      payload: { unitId: ACTOR, peerId: 'm2' },
    });
  });

  it('offers neither to a tank whose turret turns freely', () => {
    open(tankBattle());
    expect(screen.queryByTestId(JAM)).toBeNull();
    expect(screen.queryByTestId(STEALTH)).toBeNull();
  });

  it("offers neither for the other player's unit", () => {
    open(stealthBattle(), GameSide.Opponent);
    expect(screen.queryByTestId(STEALTH)).toBeNull();
  });
});
