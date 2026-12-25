import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { GameSide, type IGameUnit } from '@/types/gameplay';
import { chooseC3Network } from '@/utils/gameplay/c3Network/order';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';

import { C3NetworkOrder } from '../C3NetworkOrder';

const unit = (
  id: string,
  name: string,
  role: 'master' | 'slave',
): IGameUnit => ({
  id,
  name,
  side: GameSide.Player,
  unitRef: id,
  pilotRef: `${id}-pilot`,
  gunnery: 4,
  piloting: 5,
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
    [
      unit('m1', 'Atlas', 'master'),
      unit('m2', 'Cyclops', 'master'),
      unit('s1', 'Hermes', 'slave'),
    ],
  ),
  GameSide.Player,
);

describe('C3NetworkOrder', () => {
  it('offers each master and sends the one picked', () => {
    const onAction = jest.fn();
    render(
      <C3NetworkOrder
        session={session}
        unitId="s1"
        playerSide={GameSide.Player}
        disabled={false}
        onAction={onAction}
      />,
    );
    const select = screen.getByLabelText('C3 Network');
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['None', 'Link to Atlas', 'Link to Cyclops']);
    fireEvent.change(select, { target: { value: '1' } });
    expect(onAction).toHaveBeenCalledWith('choose-c3-network', {
      unitId: 's1',
      peerId: 'm2',
    });
  });

  const open = (from: typeof session, unitId: string) =>
    render(
      <C3NetworkOrder
        session={from}
        unitId={unitId}
        playerSide={GameSide.Player}
        disabled={false}
        onAction={jest.fn()}
      />,
    );
  const options = () =>
    screen.getAllByRole('option').map((option) => option.textContent);

  it('says which company a master would join, and who is in it', () => {
    open(chooseC3Network(session, 's1', 'm2'), 'm2');
    expect(options()).toEqual([
      'Linked to Hermes',
      'Company of Atlas: Hermes',
      'None',
    ]);
  });

  it('says which company a unit is in, and in whose lance', () => {
    const company = chooseC3Network(
      chooseC3Network(session, 's1', 'm2'),
      'm2',
      'm1',
    );
    open(company, 's1');
    expect(options()[0]).toBe("Company of Atlas, in Cyclops's lance: Cyclops");
  });

  it('shows nothing for the other side', () => {
    const { container } = render(
      <C3NetworkOrder
        session={session}
        unitId="s1"
        playerSide={GameSide.Opponent}
        disabled={false}
        onAction={jest.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
