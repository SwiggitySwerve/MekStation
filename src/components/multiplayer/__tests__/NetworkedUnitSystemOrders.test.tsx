// @spec openspec/specs/multiplayer-game-surface/spec.md
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  ACTOR,
  jamTurret,
  stealthBattle,
  tankBattle,
} from '@/components/gameplay/__tests__/unitSystemOrders.test-helpers';
import { deriveTurnOwnership } from '@/lib/multiplayer/turnOwnership';
import { GameSide } from '@/types/gameplay';

import { NetworkedActionBar } from '../NetworkedGameSurface.actionbar';
import { useNativeDialogStub } from './nativeDialog.test-support';

const JAM = 'clear-turret-jam-button';
const STEALTH = 'stealth-armor-button';

/** Both places a hosted battle shows them: the full bar and Match details. */
describe.each([
  ['the online bar', false],
  ['Match details', true],
])('unit system orders in %s', (_, detailsOnly) => {
  useNativeDialogStub();

  function open(battle: InteractiveSession, side = GameSide.Player) {
    const session = battle.getSession();
    const onSendIntent = jest.fn();
    render(
      <NetworkedActionBar
        detailsOnly={detailsOnly}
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
